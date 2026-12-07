import type { MemoryCache } from '../../lib/cache.js'
import { logger } from '../../lib/logger.js'
import { CGE_SP_STATIONS, type CgeStation } from '../../providers/cge-sp/cge-sp-stations.js'
import type {
  FloodingMonitorProvider,
  StationRainfall,
} from '../../providers/flooding-monitor-provider.js'
import { getDistanceInMeters } from '../../utils/location.js'
import { formatNowInSaoPauloIso } from '../../utils/temporal.js'
import type { StationObservation } from '../alerts/alert-types.js'
import type { EvidenceStabilityTracker } from './evidence-stability-tracker.js'
import {
  PROVISIONAL_EVIDENCE_THRESHOLDS,
  PROVISIONAL_STABILITY_POLICIES,
  PROVISIONAL_VALIDITY_THRESHOLDS,
} from './provisional-evidence-thresholds.js'
import {
  applyIntensityDecay,
  computeRecentIntensity,
  rainBetweenSamples,
  type StationSample,
} from './rain-intensity.js'

/** Leitura da observação local por quem avalia um local (GetLocationAlertService). */
export interface CityEvidenceReader {
  /** Observação da estação mais próxima dentro do raio máximo; null sem estação ou sem leitura recente. */
  getLocalObservation(lat: number, lon: number, now: Date): StationObservation | null
  /**
   * Há quanto tempo a estação do local está sem chuva (rebaixamento do confirmado, B-44): a do raio
   * máximo ou, sem nenhuma, a mais próxima. null sem dado suficiente (reinício recente ou estação
   * fora do ar), e aí nada é rebaixado.
   */
  getDryMinutes?(lat: number, lon: number, now: Date): number | null
}

interface StationEvidenceState {
  samples: StationSample[]
  effectiveMmPerHour: number | null
  effectiveAtMs: number | null
  intensityMmPerHour: number | null
  /** Ciclo anterior já tinha chuva forte (base da quarentena: só o primeiro ciclo forte é suspeito). */
  strongLastCycle: boolean
  quarantined: boolean
  stableLevel: 0 | 1
  lastReadAtMs: number | null
  /** Primeira leitura desde o início da rotina (sem ela, não dá para afirmar "sem chuva há X min"). */
  firstReadAtMs: number | null
  /** Última leitura com intensidade efetiva a partir de 1 mm/h (B-44). */
  lastRainAtMs: number | null
}

export interface CityEvidenceRoutineOptions {
  floodingMonitorProvider: FloodingMonitorProvider
  cache: MemoryCache
  tracker: EvidenceStabilityTracker
  cacheTtlSeconds: number
  intervalSeconds?: number
  stations?: readonly CgeStation[]
  /** Pausa entre estações; os testes passam 0. */
  stationRequestSpacingMs?: number
  /**
   * Avaliação dos pontos conhecidos ao fim de cada ciclo (pontos curados e regiões): aquece o cache
   * e mantém estável a previsão e os avisos INMET desses pontos mesmo sem requisição.
   */
  warmKnownLocations?: () => Promise<void>
  nowFn?: () => Date
}

export interface CityEvidenceCycleSummary {
  readAt: string
  stationsRead: number
  stationsFailed: number
  strongRainStations: string[]
  quarantinedStations: string[]
}

const THRESHOLDS = PROVISIONAL_EVIDENCE_THRESHOLDS

function sleep(ms: number): Promise<void> {
  return ms <= 0 ? Promise.resolve() : new Promise((resolve) => setTimeout(resolve, ms))
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Rotina de evidências da cidade, primeira versão em memória (B-47 v1, docs/11 §6).
 *
 * A cada ciclo lê as estações do CGE, calcula a **intensidade recente com decaimento** (B-46),
 * aplica a **quarentena de leituras implausíveis** e guarda o **nível estável por estação** (B-06).
 * Depois avalia os pontos conhecidos para manter a previsão e o INMET estáveis.
 *
 * Fora desta versão: ocorrências do CGE (não passam pela estabilidade na v1 e já são buscadas com
 * cache pela requisição) e persistência do estado (perde-se no reinício; completa na etapa 4).
 */
export class CityEvidenceRoutine implements CityEvidenceReader {
  private readonly stations: readonly CgeStation[]
  private readonly intervalMs: number
  private readonly spacingMs: number
  private readonly nowFn: () => Date
  private readonly states = new Map<string, StationEvidenceState>()
  private timer: NodeJS.Timeout | null = null
  private running = false
  private stopped = true

  constructor(private readonly options: CityEvidenceRoutineOptions) {
    this.stations = options.stations ?? CGE_SP_STATIONS
    this.intervalMs = (options.intervalSeconds ?? THRESHOLDS.routineIntervalSeconds) * 1000
    this.spacingMs = options.stationRequestSpacingMs ?? THRESHOLDS.stationRequestSpacingMs
    this.nowFn = options.nowFn ?? (() => new Date())
  }

  /** Inicia o ciclo periódico (o primeiro roda já, sem bloquear quem chamou). */
  start(): void {
    if (!this.stopped) {
      return
    }
    this.stopped = false
    logger.info({ intervalSeconds: this.intervalMs / 1000 }, 'Rotina de evidências iniciada')
    void this.tick()
  }

  stop(): void {
    this.stopped = true
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }

  private async tick(): Promise<void> {
    if (this.stopped) {
      return
    }
    try {
      await this.runCycle()
    } catch (error) {
      logger.error({ err: error }, 'Falha no ciclo da rotina de evidências')
    }
    if (!this.stopped) {
      this.timer = setTimeout(() => void this.tick(), this.intervalMs)
      this.timer.unref()
    }
  }

  /** Um ciclo completo. Público para testes e para uso manual. */
  async runCycle(): Promise<CityEvidenceCycleSummary> {
    if (this.running) {
      throw new Error('Ciclo da rotina de evidências já em execução')
    }
    this.running = true
    try {
      return await this.executeCycle()
    } finally {
      this.running = false
    }
  }

  private async executeCycle(): Promise<CityEvidenceCycleSummary> {
    const cycleStart = this.nowFn()
    let stationsRead = 0
    let stationsFailed = 0

    for (const [index, station] of this.stations.entries()) {
      if (index > 0) {
        await sleep(this.spacingMs)
      }
      try {
        const lookup = await this.options.cache.getOrFetch<StationRainfall | null>({
          provider: this.options.floodingMonitorProvider.providerName,
          key: `cge-sp:station:${station.id}`,
          ttlSeconds: this.options.cacheTtlSeconds,
          fetcher: () => this.options.floodingMonitorProvider.getStationRainfall(station.id),
        })
        const readAtMs = Date.parse(lookup.fetchedAt)
        this.recordSample(station.id, lookup.value?.currentPeriodMm ?? null, readAtMs)
        stationsRead += 1
      } catch (error) {
        stationsFailed += 1
        logger.warn({ stationId: station.id, err: toErrorMessage(error) }, 'Estação CGE não lida')
      }
    }

    const nowMs = this.nowFn().getTime()
    this.updateQuarantineAndStability(nowMs)

    if (this.options.warmKnownLocations) {
      try {
        await this.options.warmKnownLocations()
      } catch (error) {
        logger.warn({ err: toErrorMessage(error) }, 'Falha ao avaliar os pontos conhecidos')
      }
    }

    const summary: CityEvidenceCycleSummary = {
      readAt: formatNowInSaoPauloIso(cycleStart),
      stationsRead,
      stationsFailed,
      strongRainStations: [...this.states.entries()]
        .filter(([, state]) => state.stableLevel >= 1)
        .map(([id]) => id),
      quarantinedStations: [...this.states.entries()]
        .filter(([, state]) => state.quarantined)
        .map(([id]) => id),
    }
    logger.info(summary, 'Ciclo da rotina de evidências concluído')
    return summary
  }

  private getState(stationId: string): StationEvidenceState {
    let state = this.states.get(stationId)
    if (!state) {
      state = {
        samples: [],
        effectiveMmPerHour: null,
        effectiveAtMs: null,
        intensityMmPerHour: null,
        strongLastCycle: false,
        quarantined: false,
        stableLevel: 0,
        lastReadAtMs: null,
        firstReadAtMs: null,
        lastRainAtMs: null,
      }
      this.states.set(stationId, state)
    }
    return state
  }

  /** Guarda a leitura (sem repetir a mesma leitura em cache) e recalcula a intensidade (B-46). */
  private recordSample(stationId: string, currentPeriodMm: number | null, readAtMs: number): void {
    const state = this.getState(stationId)
    if (currentPeriodMm === null || Number.isNaN(readAtMs)) {
      return
    }
    const last = state.samples[state.samples.length - 1]
    if (last && readAtMs <= last.atMs) {
      return
    }

    state.samples.push({ atMs: readAtMs, currentPeriodMm })
    const oldestKeptMs = readAtMs - THRESHOLDS.stationHistoryMinutes * 60_000
    state.samples = state.samples.filter((sample) => sample.atMs >= oldestKeptMs)

    const toleranceMinutes = this.intervalMs / 120_000
    state.intensityMmPerHour = computeRecentIntensity(
      state.samples,
      THRESHOLDS.intensityWindowMinutes,
      toleranceMinutes,
    )
    state.effectiveMmPerHour = applyIntensityDecay({
      instantMmPerHour: state.intensityMmPerHour,
      previousEffectiveMmPerHour: state.effectiveMmPerHour,
      elapsedMs: state.effectiveAtMs === null ? 0 : readAtMs - state.effectiveAtMs,
      halfLifeMinutes: THRESHOLDS.decayHalfLifeMinutes,
    })
    state.effectiveAtMs = readAtMs
    state.lastReadAtMs = readAtMs
    state.firstReadAtMs ??= readAtMs
    if ((state.effectiveMmPerHour ?? 0) >= PROVISIONAL_VALIDITY_THRESHOLDS.dryMmPerHour) {
      state.lastRainAtMs = readAtMs
    }
  }

  private isFresh(state: StationEvidenceState, nowMs: number): boolean {
    return (
      state.lastReadAtMs !== null &&
      nowMs - state.lastReadAtMs <= THRESHOLDS.maxReadingAgeCycles * this.intervalMs
    )
  }

  /**
   * Quarentena (docs/11 §1): no primeiro ciclo em que uma estação chega a "chuva forte", a leitura
   * fica de fora se o salto num único ciclo for implausível ou se todas as vizinhas com leitura
   * estiverem muito abaixo dela. Ela é liberada quando o ciclo seguinte ou uma vizinha confirma.
   */
  private updateQuarantineAndStability(nowMs: number): void {
    const strongById = new Map<string, boolean>()
    for (const station of this.stations) {
      const state = this.states.get(station.id)
      strongById.set(
        station.id,
        state !== undefined &&
          this.isFresh(state, nowMs) &&
          (state.effectiveMmPerHour ?? 0) >= THRESHOLDS.strongRainMmPerHour,
      )
    }

    for (const station of this.stations) {
      const state = this.states.get(station.id)
      if (!state) {
        continue
      }
      const strong = strongById.get(station.id) ?? false

      let quarantined = false
      if (strong && !state.strongLastCycle) {
        quarantined = this.hasImplausibleJump(state) || this.neighborsAllMuchLower(station, state, nowMs)
      } else if (strong && state.quarantined) {
        // Continua em quarentena até o ciclo seguinte trazer chuva própria (não só o eco do salto
        // na janela de 15 min) ou uma vizinha confirmar.
        const confirmedByNextCycle = this.lastCycleRateIsStrong(state)
        const confirmedByNeighbor = !this.neighborsAllMuchLower(station, state, nowMs)
        quarantined = !(confirmedByNextCycle || confirmedByNeighbor)
      }

      state.quarantined = quarantined
      state.strongLastCycle = strong
      const rawLevel = strong && !quarantined ? 1 : 0
      state.stableLevel =
        this.options.tracker.observe(
          `station:${station.id}`,
          rawLevel,
          nowMs,
          PROVISIONAL_STABILITY_POLICIES.station,
        ) >= 1
          ? 1
          : 0
    }
  }

  /** A chuva do último ciclo, sozinha, já é forte (mm/h ≥ fração do limiar de chuva forte). */
  private lastCycleRateIsStrong(state: StationEvidenceState): boolean {
    const length = state.samples.length
    if (length < 2) {
      return false
    }
    const previous = state.samples[length - 2]
    const current = state.samples[length - 1]
    const elapsedHours = (current.atMs - previous.atMs) / 3_600_000
    if (elapsedHours <= 0) {
      return false
    }
    const rate = rainBetweenSamples(previous, current) / elapsedHours
    return rate >= THRESHOLDS.strongRainMmPerHour * THRESHOLDS.quarantineConfirmRatio
  }

  private hasImplausibleJump(state: StationEvidenceState): boolean {
    const length = state.samples.length
    if (length < 2) {
      return false
    }
    return (
      rainBetweenSamples(state.samples[length - 2], state.samples[length - 1]) >
      THRESHOLDS.quarantineMaxJumpMm
    )
  }

  private neighborsAllMuchLower(
    station: CgeStation,
    state: StationEvidenceState,
    nowMs: number,
  ): boolean {
    const value = state.effectiveMmPerHour ?? 0
    const neighborValues: number[] = []
    for (const other of this.stations) {
      if (other.id === station.id) {
        continue
      }
      const distance = getDistanceInMeters(
        station.latitude,
        station.longitude,
        other.latitude,
        other.longitude,
      )
      const otherState = this.states.get(other.id)
      if (
        distance <= THRESHOLDS.quarantineNeighborRadiusMeters &&
        otherState &&
        this.isFresh(otherState, nowMs) &&
        otherState.effectiveMmPerHour !== null
      ) {
        neighborValues.push(otherState.effectiveMmPerHour)
      }
    }
    if (neighborValues.length === 0) {
      return false
    }
    return neighborValues.every((neighbor) => neighbor < value * THRESHOLDS.quarantineNeighborRatio)
  }

  getLocalObservation(lat: number, lon: number, now: Date): StationObservation | null {
    let nearest: { station: CgeStation; distanceMeters: number } | null = null
    for (const station of this.stations) {
      const distanceMeters = getDistanceInMeters(lat, lon, station.latitude, station.longitude)
      if (
        distanceMeters <= THRESHOLDS.stationMaxRadiusMeters &&
        (!nearest || distanceMeters < nearest.distanceMeters)
      ) {
        nearest = { station, distanceMeters }
      }
    }
    if (!nearest) {
      return null
    }

    const state = this.states.get(nearest.station.id)
    if (!state || !this.isFresh(state, now.getTime())) {
      return null
    }

    return {
      stationId: nearest.station.id,
      stationName: nearest.station.name,
      distanceMeters: Math.round(nearest.distanceMeters),
      intensityMmPerHour: state.intensityMmPerHour,
      effectiveMmPerHour: state.effectiveMmPerHour,
      quarantined: state.quarantined,
      stableLevel: state.stableLevel,
      readAt: state.lastReadAtMs === null ? null : formatNowInSaoPauloIso(new Date(state.lastReadAtMs)),
    }
  }

  getDryMinutes(lat: number, lon: number, now: Date): number | null {
    let inRadius: { station: CgeStation; distanceMeters: number } | null = null
    let nearest: { station: CgeStation; distanceMeters: number } | null = null
    for (const station of this.stations) {
      const distanceMeters = getDistanceInMeters(lat, lon, station.latitude, station.longitude)
      const withData = this.states.get(station.id)
      if (!withData || !this.isFresh(withData, now.getTime())) {
        continue
      }
      if (!nearest || distanceMeters < nearest.distanceMeters) {
        nearest = { station, distanceMeters }
      }
      if (
        distanceMeters <= THRESHOLDS.stationMaxRadiusMeters &&
        (!inRadius || distanceMeters < inRadius.distanceMeters)
      ) {
        inRadius = { station, distanceMeters }
      }
    }
    const chosen = inRadius ?? nearest
    const state = chosen ? this.states.get(chosen.station.id) : undefined
    if (!state || state.firstReadAtMs === null) {
      return null
    }
    // Sem chuva desde a última leitura chuvosa ou, sem nenhuma, desde que a rotina começou a ler.
    const since = state.lastRainAtMs ?? state.firstReadAtMs
    return Math.max(0, Math.floor((now.getTime() - since) / 60_000))
  }
}
