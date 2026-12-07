import type { MemoryCache } from '../../lib/cache.js'
import { logger } from '../../lib/logger.js'
import { CEMADEN_SP_STATIONS, type CemadenStation } from '../../providers/cemaden/cemaden-stations.js'
import { CGE_SP_STATIONS, type CgeStation } from '../../providers/cge-sp/cge-sp-stations.js'
import type {
  FloodingMonitorProvider,
  StationRainfall,
} from '../../providers/flooding-monitor-provider.js'
import type { CemadenReadingRepository } from '../../repositories/cemaden-reading-repository.js'
import type {
  EvidenceRoutineStartKind,
  EvidenceSampleRecord,
  EvidenceStateRepository,
  EvidenceStationNetwork,
  StationStateRecord,
} from '../../repositories/evidence-state-repository.js'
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
  /**
   * Observação da estação mais próxima (CGE ou CEMADEN) dentro do raio máximo e com leitura
   * recente; null sem nenhuma.
   */
  getLocalObservation(lat: number, lon: number, now: Date): StationObservation | null
  /**
   * Há quanto tempo a estação do local está sem chuva (rebaixamento do confirmado, B-44): a do raio
   * máximo ou, sem nenhuma, a mais próxima. null sem dado suficiente (reinício recente ou estação
   * fora do ar), e aí nada é rebaixado.
   */
  getDryMinutes?(lat: number, lon: number, now: Date): number | null
  /** Há posto do CEMADEN com leitura recente a até o raio máximo (cobertura, PR 4E). */
  hasActiveCemadenWithin?(lat: number, lon: number, now: Date): boolean
}

/** Estação de chuva da rotina, de qualquer rede. */
interface EvidenceStation {
  /** Id da estação do CGE ou `cemaden:<idestacao>` (também a chave da estabilidade). */
  key: string
  network: EvidenceStationNetwork
  sourceId: string
  name: string
  latitude: number
  longitude: number
}

type StationEvidenceState = Omit<StationStateRecord, 'key'>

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
   * Leituras do CEMADEN gravadas pelo coletor da temporada (B-48). Sem valor (ou sem o coletor
   * rodando), o CEMADEN fica ausente: a rotina não chama o CEMADEN.
   */
  cemadenReadings?: Pick<CemadenReadingRepository, 'listReadings'>
  cemadenStations?: readonly CemadenStation[]
  /** Estado gravado (B-47 e B-06 completos). Sem valor, a rotina fica só em memória. */
  stateRepository?: EvidenceStateRepository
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
  /** Postos do CEMADEN com leitura recente depois do ciclo. */
  cemadenPostsRead: number
  startKind: EvidenceRoutineStartKind
  strongRainStations: string[]
  quarantinedStations: string[]
}

const THRESHOLDS = PROVISIONAL_EVIDENCE_THRESHOLDS
const CEMADEN_KEY_PREFIX = 'cemaden:'
const CEMADEN_MEASUREMENT_MINUTES = 10

function sleep(ms: number): Promise<void> {
  return ms <= 0 ? Promise.resolve() : new Promise((resolve) => setTimeout(resolve, ms))
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function toStationSamples(samples: readonly EvidenceSampleRecord[]): StationSample[] {
  return samples.map((sample) => ({ atMs: sample.atMs, currentPeriodMm: sample.valueMm }))
}

function emptyState(network: EvidenceStationNetwork): StationEvidenceState {
  return {
    network,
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
}

/**
 * Rotina de evidências da cidade (B-47, docs/11 §6).
 *
 * A cada ciclo lê as estações do CGE e as leituras do CEMADEN gravadas pelo coletor, calcula a
 * **intensidade recente com decaimento** (B-46), aplica a **quarentena de leituras implausíveis**
 * e guarda o **nível estável por estação** (B-06). Depois avalia os pontos conhecidos para manter a
 * previsão e o INMET estáveis.
 *
 * **Estado gravado (PR 4E):** ao fim de cada ciclo, o estado das estações e da estabilidade vai
 * para o armazenamento numa transação só, e o ciclo fica registrado. No início, o estado volta só
 * se tiver até 1 ciclo (retomada conservadora); mais velho, é descartado, as evidências precisam
 * ser confirmadas de novo, e a lacuna fica no registro do ciclo.
 *
 * Fora da rotina: as ocorrências do CGE (não passam pela estabilidade e já são buscadas com cache
 * pela requisição).
 */
export class CityEvidenceRoutine implements CityEvidenceReader {
  private readonly stations: readonly EvidenceStation[]
  private readonly intervalMs: number
  private readonly spacingMs: number
  private readonly nowFn: () => Date
  private readonly states = new Map<string, StationEvidenceState>()
  private timer: NodeJS.Timeout | null = null
  private running = false
  private stopped = true
  /** Como o próximo ciclo começa; definido na primeira execução (restauração). */
  private nextStart: { kind: EvidenceRoutineStartKind; gapMinutes: number | null } | null = null

  constructor(private readonly options: CityEvidenceRoutineOptions) {
    const cge: EvidenceStation[] = (options.stations ?? CGE_SP_STATIONS).map((station) => ({
      key: station.id,
      network: 'cge',
      sourceId: station.id,
      name: station.name,
      latitude: station.latitude,
      longitude: station.longitude,
    }))
    const cemaden: EvidenceStation[] = options.cemadenReadings
      ? (options.cemadenStations ?? CEMADEN_SP_STATIONS).map((station) => ({
          key: `${CEMADEN_KEY_PREFIX}${station.id}`,
          network: 'cemaden',
          sourceId: station.id,
          name: station.name,
          latitude: station.latitude,
          longitude: station.longitude,
        }))
      : []
    this.stations = [...cge, ...cemaden]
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
      const start = this.nextStart ?? (await this.restore())
      this.nextStart = { kind: 'continuo', gapMinutes: null }
      const cycleStart = this.nowFn()
      const runId = await this.startRun(cycleStart, start)
      try {
        const summary = await this.executeCycle(cycleStart, start.kind)
        await this.completeRun(runId, summary)
        return summary
      } catch (error) {
        await this.failRun(runId, error)
        throw error
      }
    } finally {
      this.running = false
    }
  }

  /**
   * Retomada conservadora: restaura o estado gravado se ele tiver até `resumeMaxAgeCycles` ciclos.
   * A lacuna é o tempo desde o fim do último ciclo registrado.
   */
  private async restore(): Promise<{ kind: EvidenceRoutineStartKind; gapMinutes: number | null }> {
    const repository = this.options.stateRepository
    if (!repository) {
      return { kind: 'inicio_limpo', gapMinutes: null }
    }
    const nowMs = this.nowFn().getTime()
    try {
      const [snapshot, lastRun] = await Promise.all([repository.loadSnapshot(), repository.lastRun()])
      const lastEnd = lastRun ? Date.parse(lastRun.finishedAt ?? lastRun.startedAt) : Number.NaN
      const gapMinutes = Number.isNaN(lastEnd)
        ? null
        : Math.max(0, Math.round((nowMs - lastEnd) / 60_000))
      const maxAgeMs = THRESHOLDS.resumeMaxAgeCycles * this.intervalMs
      if (!snapshot || nowMs - snapshot.savedAtMs > maxAgeMs) {
        if (snapshot) {
          logger.warn(
            { gapMinutes, savedAt: new Date(snapshot.savedAtMs).toISOString() },
            'Estado das evidências velho demais: descartado, as evidências serão confirmadas de novo',
          )
        }
        return { kind: 'inicio_limpo', gapMinutes }
      }

      const known = new Set(this.stations.map((station) => station.key))
      for (const { key, ...state } of snapshot.stations) {
        if (known.has(key)) {
          this.states.set(key, state)
        }
      }
      this.options.tracker.importStates(snapshot.stability)
      logger.info(
        { gapMinutes, stations: snapshot.stations.length, stability: snapshot.stability.length },
        'Estado das evidências restaurado',
      )
      return { kind: 'retomada', gapMinutes }
    } catch (error) {
      logger.warn({ err: toErrorMessage(error) }, 'Estado das evidências indisponível; início limpo')
      return { kind: 'inicio_limpo', gapMinutes: null }
    }
  }

  private async startRun(
    cycleStart: Date,
    start: { kind: EvidenceRoutineStartKind; gapMinutes: number | null },
  ): Promise<number | null> {
    if (!this.options.stateRepository) {
      return null
    }
    try {
      return await this.options.stateRepository.startRun({
        startedAt: cycleStart.toISOString(),
        startKind: start.kind,
        gapMinutes: start.gapMinutes,
      })
    } catch (error) {
      logger.warn({ err: toErrorMessage(error) }, 'Ciclo da rotina de evidências não registrado')
      return null
    }
  }

  private async completeRun(runId: number | null, summary: CityEvidenceCycleSummary): Promise<void> {
    if (!this.options.stateRepository || runId === null) {
      return
    }
    const nowMs = this.nowFn().getTime()
    try {
      await this.options.stateRepository.completeRun(
        runId,
        {
          finishedAt: new Date(nowMs).toISOString(),
          stationsRead: summary.stationsRead,
          stationsFailed: summary.stationsFailed,
          cemadenPostsRead: summary.cemadenPostsRead,
        },
        {
          savedAtMs: nowMs,
          stability: this.options.tracker.exportStates(
            nowMs - THRESHOLDS.stabilityPersistMaxAgeMinutes * 60_000,
          ),
          stations: [...this.states.entries()].map(([key, state]) => ({ key, ...state })),
        },
      )
    } catch (error) {
      logger.warn({ err: toErrorMessage(error) }, 'Estado das evidências não gravado neste ciclo')
    }
  }

  private async failRun(runId: number | null, error: unknown): Promise<void> {
    if (!this.options.stateRepository || runId === null) {
      return
    }
    try {
      await this.options.stateRepository.failRun(runId, {
        finishedAt: this.nowFn().toISOString(),
        error: toErrorMessage(error),
      })
    } catch (persistError) {
      logger.warn({ err: toErrorMessage(persistError) }, 'Falha do ciclo não registrada')
    }
  }

  private async executeCycle(
    cycleStart: Date,
    startKind: EvidenceRoutineStartKind,
  ): Promise<CityEvidenceCycleSummary> {
    let stationsRead = 0
    let stationsFailed = 0

    const cgeStations = this.stations.filter((station) => station.network === 'cge')
    for (const [index, station] of cgeStations.entries()) {
      if (index > 0) {
        await sleep(this.spacingMs)
      }
      try {
        const lookup = await this.options.cache.getOrFetch<StationRainfall | null>({
          provider: this.options.floodingMonitorProvider.providerName,
          key: `cge-sp:station:${station.sourceId}`,
          ttlSeconds: this.options.cacheTtlSeconds,
          fetcher: () => this.options.floodingMonitorProvider.getStationRainfall(station.sourceId),
        })
        const readAtMs = Date.parse(lookup.fetchedAt)
        this.recordCgeSample(station.key, lookup.value?.currentPeriodMm ?? null, readAtMs)
        stationsRead += 1
      } catch (error) {
        stationsFailed += 1
        logger.warn({ stationId: station.sourceId, err: toErrorMessage(error) }, 'Estação CGE não lida')
      }
    }

    const nowMs = this.nowFn().getTime()
    await this.readCemaden(nowMs)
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
      cemadenPostsRead: this.stations.filter(
        (station) => station.network === 'cemaden' && this.isFreshKey(station.key, nowMs),
      ).length,
      startKind,
      strongRainStations: [...this.states.entries()]
        .filter(([, state]) => state.stableLevel >= 1)
        .map(([key]) => key),
      quarantinedStations: [...this.states.entries()]
        .filter(([, state]) => state.quarantined)
        .map(([key]) => key),
    }
    logger.info(summary, 'Ciclo da rotina de evidências concluído')
    return summary
  }

  private getState(station: Pick<EvidenceStation, 'key' | 'network'>): StationEvidenceState {
    let state = this.states.get(station.key)
    if (!state) {
      state = emptyState(station.network)
      this.states.set(station.key, state)
    }
    return state
  }

  private applyEffective(state: StationEvidenceState, atMs: number): void {
    state.effectiveMmPerHour = applyIntensityDecay({
      instantMmPerHour: state.intensityMmPerHour,
      previousEffectiveMmPerHour: state.effectiveMmPerHour,
      elapsedMs: state.effectiveAtMs === null ? 0 : atMs - state.effectiveAtMs,
      halfLifeMinutes: THRESHOLDS.decayHalfLifeMinutes,
    })
    state.effectiveAtMs = atMs
    if ((state.effectiveMmPerHour ?? 0) >= PROVISIONAL_VALIDITY_THRESHOLDS.dryMmPerHour) {
      state.lastRainAtMs = atMs
    }
  }

  /** CGE: guarda a leitura do acumulado (sem repetir a leitura em cache) e recalcula (B-46). */
  private recordCgeSample(stationKey: string, currentPeriodMm: number | null, readAtMs: number): void {
    const state = this.getState({ key: stationKey, network: 'cge' })
    if (currentPeriodMm === null || Number.isNaN(readAtMs)) {
      return
    }
    const last = state.samples[state.samples.length - 1]
    if (last && readAtMs <= last.atMs) {
      return
    }

    state.samples.push({ atMs: readAtMs, valueMm: currentPeriodMm })
    const oldestKeptMs = readAtMs - THRESHOLDS.stationHistoryMinutes * 60_000
    state.samples = state.samples.filter((sample) => sample.atMs >= oldestKeptMs)

    const toleranceMinutes = this.intervalMs / 120_000
    state.intensityMmPerHour = computeRecentIntensity(
      toStationSamples(state.samples),
      THRESHOLDS.intensityWindowMinutes,
      toleranceMinutes,
    )
    this.applyEffective(state, readAtMs)
    state.lastReadAtMs = readAtMs
    state.firstReadAtMs ??= readAtMs
  }

  /**
   * CEMADEN (B-48): lê as medições gravadas pelo coletor, sem chamar o CEMADEN. A intensidade é a
   * soma das medições de 10 min numa janela fixa (`cemadenWindowMinutes`) terminada no ciclo menos
   * o atraso de publicação; medição ausente na janela vale como "sem chuva", porque o posto só
   * manda a cada 10 min quando chove. Recalculada a cada ciclo, mesmo sem medição nova.
   */
  private async readCemaden(nowMs: number): Promise<void> {
    const repository = this.options.cemadenReadings
    const posts = this.stations.filter((station) => station.network === 'cemaden')
    if (!repository || posts.length === 0) {
      return
    }

    try {
      const since = new Date(nowMs - THRESHOLDS.cemadenHistoryMinutes * 60_000).toISOString()
      const readings = await repository.listReadings({ since })
      const byPost = new Map<string, EvidenceSampleRecord[]>()
      for (const reading of readings) {
        const atMs = Date.parse(reading.measuredAt)
        if (Number.isNaN(atMs)) {
          continue
        }
        const list = byPost.get(reading.stationId) ?? []
        list.push({ atMs, valueMm: reading.lastValueMm ?? 0 })
        byPost.set(reading.stationId, list)
      }
      for (const post of posts) {
        const measurements = byPost.get(post.sourceId)
        if (!measurements && !this.states.has(post.key)) {
          continue
        }
        const state = this.getState(post)
        const merged = new Map(state.samples.map((sample) => [sample.atMs, sample]))
        for (const measurement of measurements ?? []) {
          merged.set(measurement.atMs, measurement)
        }
        const oldestKeptMs = nowMs - THRESHOLDS.cemadenHistoryMinutes * 60_000
        state.samples = [...merged.values()]
          .filter((sample) => sample.atMs >= oldestKeptMs)
          .sort((a, b) => a.atMs - b.atMs)
        const latest = state.samples[state.samples.length - 1]
        if (latest) {
          state.lastReadAtMs = Math.max(state.lastReadAtMs ?? latest.atMs, latest.atMs)
          state.firstReadAtMs ??= state.samples[0].atMs
        }

        const windowEndMs = nowMs - THRESHOLDS.cemadenPublicationLagMinutes * 60_000
        const windowStartMs = windowEndMs - THRESHOLDS.cemadenWindowMinutes * 60_000
        const rainMm = state.samples
          .filter((sample) => sample.atMs > windowStartMs && sample.atMs <= windowEndMs)
          .reduce((sum, sample) => sum + sample.valueMm, 0)
        state.intensityMmPerHour =
          Math.round((rainMm / (THRESHOLDS.cemadenWindowMinutes / 60)) * 10) / 10
        this.applyEffective(state, nowMs)
      }
    } catch (error) {
      logger.warn({ err: toErrorMessage(error) }, 'Leituras do CEMADEN indisponíveis neste ciclo')
    }
  }

  private maxReadingAgeMs(network: EvidenceStationNetwork): number {
    return network === 'cemaden'
      ? THRESHOLDS.cemadenMaxReadingAgeMinutes * 60_000
      : THRESHOLDS.maxReadingAgeCycles * this.intervalMs
  }

  private isFresh(state: StationEvidenceState, nowMs: number): boolean {
    return state.lastReadAtMs !== null && nowMs - state.lastReadAtMs <= this.maxReadingAgeMs(state.network)
  }

  private isFreshKey(key: string, nowMs: number): boolean {
    const state = this.states.get(key)
    return state !== undefined && this.isFresh(state, nowMs)
  }

  /**
   * Quarentena (docs/11 §1): no primeiro ciclo em que uma estação chega a "chuva forte", a leitura
   * fica de fora se o salto num único ciclo for implausível ou se todas as vizinhas com leitura
   * (das duas redes) estiverem muito abaixo dela. Ela é liberada quando o ciclo seguinte ou uma
   * vizinha confirma.
   */
  private updateQuarantineAndStability(nowMs: number): void {
    const strongByKey = new Map<string, boolean>()
    for (const station of this.stations) {
      const state = this.states.get(station.key)
      strongByKey.set(
        station.key,
        state !== undefined &&
          this.isFresh(state, nowMs) &&
          (state.effectiveMmPerHour ?? 0) >= THRESHOLDS.strongRainMmPerHour,
      )
    }

    for (const station of this.stations) {
      const state = this.states.get(station.key)
      if (!state) {
        continue
      }
      const strong = strongByKey.get(station.key) ?? false

      let quarantined = false
      if (strong && !state.strongLastCycle) {
        quarantined = this.hasImplausibleJump(state) || this.neighborsAllMuchLower(station, state, nowMs)
      } else if (strong && state.quarantined) {
        // Continua em quarentena até o ciclo seguinte trazer chuva própria (não só o eco do salto
        // na janela) ou uma vizinha confirmar.
        const confirmedByNextCycle = this.lastCycleRateIsStrong(state)
        const confirmedByNeighbor = !this.neighborsAllMuchLower(station, state, nowMs)
        quarantined = !(confirmedByNextCycle || confirmedByNeighbor)
      }

      state.quarantined = quarantined
      state.strongLastCycle = strong
      const rawLevel = strong && !quarantined ? 1 : 0
      state.stableLevel =
        this.options.tracker.observe(
          `station:${station.key}`,
          rawLevel,
          nowMs,
          PROVISIONAL_STABILITY_POLICIES.station,
        ) >= 1
          ? 1
          : 0
    }
  }

  /**
   * A chuva do último intervalo, sozinha, já é forte (mm/h ≥ fração do limiar de chuva forte).
   * CGE: entre as duas últimas leituras do acumulado; CEMADEN: a última medição de 10 min.
   */
  private lastCycleRateIsStrong(state: StationEvidenceState): boolean {
    const length = state.samples.length
    const minimum = THRESHOLDS.strongRainMmPerHour * THRESHOLDS.quarantineConfirmRatio
    if (state.network === 'cemaden') {
      const latest = state.samples[length - 1]
      return latest !== undefined && latest.valueMm * (60 / CEMADEN_MEASUREMENT_MINUTES) >= minimum
    }
    if (length < 2) {
      return false
    }
    const [previous, current] = toStationSamples(state.samples.slice(-2))
    const elapsedHours = (current.atMs - previous.atMs) / 3_600_000
    if (elapsedHours <= 0) {
      return false
    }
    return rainBetweenSamples(previous, current) / elapsedHours >= minimum
  }

  /** Chuva implausível num único intervalo (CGE: salto do acumulado; CEMADEN: uma medição). */
  private hasImplausibleJump(state: StationEvidenceState): boolean {
    const length = state.samples.length
    if (state.network === 'cemaden') {
      const latest = state.samples[length - 1]
      return latest !== undefined && latest.valueMm > THRESHOLDS.quarantineMaxJumpMm
    }
    if (length < 2) {
      return false
    }
    const [previous, current] = toStationSamples(state.samples.slice(-2))
    return rainBetweenSamples(previous, current) > THRESHOLDS.quarantineMaxJumpMm
  }

  private neighborsAllMuchLower(
    station: EvidenceStation,
    state: StationEvidenceState,
    nowMs: number,
  ): boolean {
    const value = state.effectiveMmPerHour ?? 0
    const neighborValues: number[] = []
    for (const other of this.stations) {
      if (other.key === station.key) {
        continue
      }
      const distance = getDistanceInMeters(
        station.latitude,
        station.longitude,
        other.latitude,
        other.longitude,
      )
      const otherState = this.states.get(other.key)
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

  /** Estação mais próxima com leitura recente a até o raio máximo (das duas redes, ou de uma). */
  private nearestFreshWithin(
    lat: number,
    lon: number,
    nowMs: number,
    network?: EvidenceStationNetwork,
  ): { station: EvidenceStation; distanceMeters: number; state: StationEvidenceState } | null {
    let nearest: { station: EvidenceStation; distanceMeters: number; state: StationEvidenceState } | null =
      null
    for (const station of this.stations) {
      if (network && station.network !== network) {
        continue
      }
      const state = this.states.get(station.key)
      if (!state || !this.isFresh(state, nowMs)) {
        continue
      }
      const distanceMeters = getDistanceInMeters(lat, lon, station.latitude, station.longitude)
      if (
        distanceMeters <= THRESHOLDS.stationMaxRadiusMeters &&
        (!nearest || distanceMeters < nearest.distanceMeters)
      ) {
        nearest = { station, distanceMeters, state }
      }
    }
    return nearest
  }

  getLocalObservation(lat: number, lon: number, now: Date): StationObservation | null {
    const nearest = this.nearestFreshWithin(lat, lon, now.getTime())
    if (!nearest) {
      return null
    }
    const { station, state } = nearest
    return {
      stationId: station.key,
      stationName: station.name,
      network: station.network,
      distanceMeters: Math.round(nearest.distanceMeters),
      intensityMmPerHour: state.intensityMmPerHour,
      effectiveMmPerHour: state.effectiveMmPerHour,
      quarantined: state.quarantined,
      stableLevel: state.stableLevel,
      readAt: state.lastReadAtMs === null ? null : formatNowInSaoPauloIso(new Date(state.lastReadAtMs)),
    }
  }

  hasActiveCemadenWithin(lat: number, lon: number, now: Date): boolean {
    return this.nearestFreshWithin(lat, lon, now.getTime(), 'cemaden') !== null
  }

  getDryMinutes(lat: number, lon: number, now: Date): number | null {
    const nowMs = now.getTime()
    let nearest: { state: StationEvidenceState; distanceMeters: number } | null = null
    for (const station of this.stations) {
      const state = this.states.get(station.key)
      if (!state || !this.isFresh(state, nowMs)) {
        continue
      }
      const distanceMeters = getDistanceInMeters(lat, lon, station.latitude, station.longitude)
      if (!nearest || distanceMeters < nearest.distanceMeters) {
        nearest = { state, distanceMeters }
      }
    }
    // A mais próxima com leitura recente: é a do raio máximo quando há uma, senão a mais próxima.
    const state = nearest?.state
    if (!state || state.firstReadAtMs === null) {
      return null
    }
    // Sem chuva desde a última leitura chuvosa ou, sem nenhuma, desde que a rotina começou a ler.
    const since = state.lastRainAtMs ?? state.firstReadAtMs
    return Math.max(0, Math.floor((nowMs - since) / 60_000))
  }
}
