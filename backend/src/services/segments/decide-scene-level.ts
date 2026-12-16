import type { FloodingPoint } from '../../providers/flooding-monitor-provider.js'
import { formatMinutesAsHm, parseCgeTimeWindow } from '../../providers/cge-sp/cge-sp-time-window.js'
import { anyVariantMatches, streetNameVariants } from '../../utils/street-match.js'
import { normalizeStreetName } from '../../utils/street-name.js'
import type {
  EvidenceOrigin,
  LiveOccurrenceEffect,
  ProbableSegment,
  SceneDriver,
  SceneDriverKind,
  SceneSignals,
  SeverityLevel,
  VisibleOccurrence,
} from '../alerts/alert-types.js'

/** Ocorrência como entra na decisão: grau, efeito e teto por localização (DEC-11). */
export interface SceneOccurrence {
  point: FloodingPoint
  effect: LiveOccurrenceEffect
  ceiling: SeverityLevel
  quality: 'trecho' | 'aproximada' | null
  distanceMeters: number | null
  segmentIds: readonly string[]
  /** A posição está a até o raio (antes da validade); null sem posição. */
  withinRadius: boolean | null
}

/** Contexto da cena para escolher a via citada (DEC-14); ausente nas regiões. */
export interface SceneDriverContext {
  targetSegmentIds?: ReadonlySet<string>
  targetStreetNames?: readonly string[]
  segmentFloodDays?: ReadonlyMap<string, number>
}

export interface DecideSceneLevelInput {
  signals: SceneSignals
  occurrences: readonly SceneOccurrence[]
  /** Trechos prováveis (B-23); só os a até o raio elevam a cena. */
  probableSegments?: readonly ProbableSegment[]
  context?: SceneDriverContext
}

export interface SceneLevelDecision {
  level: SeverityLevel
  origin: EvidenceOrigin | null
  driver: SceneDriver
  /** Ocorrências ativas que elevam (com o grau), para o score e os motivos. */
  elevating: readonly SceneOccurrence[]
  /** Ocorrências ativas que só garantem ATENÇÃO. */
  attentionOnly: readonly SceneOccurrence[]
  /**
   * Ocorrência no trecho, visível, que só garante ATENÇÃO, mesmo quando a chuva decide o nível
   * (B-25); null sem nenhuma.
   */
  visibleOccurrence: VisibleOccurrence | null
}

const NO_DRIVER_DETAILS = {
  streetName: null,
  otherStreetsCount: 0,
  locationQuality: null,
  distanceMeters: null,
  neighborhood: null,
  startedAt: null,
  passable: null,
  onTarget: false,
  withinRadius: null,
} as const

/** Motivo sem ocorrência citada (sinais de chuva, NORMAL ou simulação). */
export function signalSceneDriver(kind: SceneDriverKind): SceneDriver {
  return { kind, ...NO_DRIVER_DETAILS }
}

function startedAt(point: FloodingPoint): string | null {
  const window = parseCgeTimeWindow(point.timeWindow)
  return window ? formatMinutesAsHm(window.startMinutes) : null
}

function isOnTarget(entry: SceneOccurrence, context: SceneDriverContext | undefined): boolean {
  if (entry.segmentIds.some((segmentId) => context?.targetSegmentIds?.has(segmentId))) {
    return true
  }
  const targetNames = context?.targetStreetNames ?? []
  if (entry.quality === 'trecho' || targetNames.length === 0) {
    return false
  }
  const occurrenceVariants = streetNameVariants(entry.point.street)
  return targetNames.some((name) => anyVariantMatches(occurrenceVariants, streetNameVariants(name)))
}

function floodDays(entry: SceneOccurrence, context: SceneDriverContext | undefined): number {
  return entry.segmentIds.reduce(
    (max, segmentId) => Math.max(max, context?.segmentFloodDays?.get(segmentId) ?? 0),
    0,
  )
}

/**
 * Escolhe a ocorrência citada entre as do tipo que decide a cena (DEC-14): corredor alvo → mais
 * próxima → mais dias com alagamento em 5 anos. Conta as outras vias distintas.
 */
function occurrenceDriver(
  kind: SceneDriverKind,
  entries: readonly SceneOccurrence[],
  context: SceneDriverContext | undefined,
): SceneDriver {
  const ranked = [...entries].sort((a, b) => {
    const target = Number(isOnTarget(b, context)) - Number(isOnTarget(a, context))
    if (target !== 0) {
      return target
    }
    const distance = (a.distanceMeters ?? Number.POSITIVE_INFINITY) - (b.distanceMeters ?? Number.POSITIVE_INFINITY)
    if (distance !== 0 && !Number.isNaN(distance)) {
      return distance
    }
    const days = floodDays(b, context) - floodDays(a, context)
    if (days !== 0) {
      return days
    }
    return a.point.street.localeCompare(b.point.street)
  })
  const chosen = ranked[0]
  if (!chosen) {
    return signalSceneDriver(kind)
  }
  const streets = new Set(entries.map((entry) => normalizeStreetName(entry.point.street)))
  return {
    kind,
    streetName: chosen.point.street,
    otherStreetsCount: Math.max(0, streets.size - 1),
    locationQuality: chosen.quality,
    distanceMeters: chosen.distanceMeters === null ? null : Math.round(chosen.distanceMeters),
    neighborhood: chosen.point.neighborhood || null,
    startedAt: startedAt(chosen.point),
    passable: chosen.point.passable,
    onTarget: isOnTarget(chosen, context),
    withinRadius: chosen.withinRadius,
  }
}

/**
 * Ocorrência visível que só garante ATENÇÃO (no trecho fora do raio, ou no raio com validade
 * reduzida), pelo critério da via citada. Independe do que decidiu o nível.
 */
function visibleOccurrenceOf(
  attentionOnly: readonly SceneOccurrence[],
  context: SceneDriverContext | undefined,
): VisibleOccurrence | null {
  const onSegment = attentionOnly.filter((entry) => entry.quality === 'trecho')
  const driver = occurrenceDriver('ocorrencia_fora_do_raio', onSegment, context)
  if (driver.streetName === null || driver.passable === null) {
    return null
  }
  return {
    streetName: driver.streetName,
    otherStreetsCount: driver.otherStreetsCount,
    distanceMeters: driver.distanceMeters,
    startedAt: driver.startedAt,
    passable: driver.passable,
    onTarget: driver.onTarget,
    withinRadius: driver.withinRadius,
  }
}

/**
 * Escolhe o trecho provável citado (DEC-14): via alvo → mais próximo → mais dias com alagamento em
 * 5 anos. Conta as outras vias distintas entre os prováveis a até o raio.
 */
function probableDriver(segments: readonly ProbableSegment[]): SceneDriver {
  const ranked = [...segments].sort(
    (a, b) =>
      Number(b.onTarget) - Number(a.onTarget) ||
      a.distanceMeters - b.distanceMeters ||
      b.floodDays5y - a.floodDays5y ||
      a.streetName.localeCompare(b.streetName),
  )
  const chosen = ranked[0]
  if (!chosen) {
    return signalSceneDriver('provavel')
  }
  const streets = new Set(segments.map((segment) => normalizeStreetName(segment.streetName)))
  return {
    ...NO_DRIVER_DETAILS,
    kind: 'provavel',
    streetName: chosen.streetName,
    otherStreetsCount: Math.max(0, streets.size - 1),
    locationQuality: 'trecho',
    distanceMeters: Math.round(chosen.distanceMeters),
    onTarget: chosen.onTarget,
    withinRadius: chosen.withinRadius,
  }
}

/** Nível que uma ocorrência que eleva alcança: o grau define o alvo e a localização, o teto. */
function raiseTo(entry: SceneOccurrence): SeverityLevel {
  return Math.min(entry.point.passable ? 2 : 3, entry.ceiling) as SeverityLevel
}

/**
 * Nível da cena pela matriz do docs/11 §3 (DEC-11), como função pura:
 * - só modelo ou só observação local: ATENÇÃO; modelo + observação local: ALERTA;
 * - ocorrência no trecho fora do raio (visível) ou aproximada no bairro: no mínimo e no máximo
 *   ATENÇÃO;
 * - trecho provável a até o raio (crônico + chuva forte medida agora): ALERTA (B-23); fora do raio
 *   não soma nada, porque a observação local já dá ATENÇÃO;
 * - ocorrência que eleva: transitável ALERTA, intransitável CRÍTICO, respeitando o teto; com nível
 *   igual ao do provável, o confirmado manda no motivo (título e via citada);
 * - trechos só em risco nunca passam de ATENÇÃO, o que o modelo sozinho já garante.
 * Devolve também o motivo da cena (`sceneDriver`), que os textos leem.
 */
export function decideSceneLevel(input: DecideSceneLevelInput): SceneLevelDecision {
  const { signals, context } = input
  const active = input.occurrences.filter((entry) => entry.point.active)
  const elevating = active.filter((entry) => entry.effect === 'eleva')
  const attentionOnly = active.filter((entry) => entry.effect === 'atencao')

  let level: SeverityLevel = 0
  let origin: EvidenceOrigin | null = null
  let driver = signalSceneDriver('sem_risco')

  if (signals.model || signals.localObservation) {
    level = 1
    origin = signals.localObservation ? 'observacao' : 'previsao'
    driver = signalSceneDriver(signals.localObservation ? 'chuva_agora' : 'previsao')
  }
  if (signals.model && signals.localObservation) {
    level = 2
    origin = 'observacao'
    driver = signalSceneDriver('chuva_intensa')
  }

  if (attentionOnly.length > 0 && level <= 1) {
    level = 1
    origin = 'confirmado'
    const onSegment = attentionOnly.filter((entry) => entry.quality === 'trecho')
    driver =
      onSegment.length > 0
        ? occurrenceDriver('ocorrencia_fora_do_raio', onSegment, context)
        : occurrenceDriver('ocorrencia_aproximada', attentionOnly, context)
  }

  const probableInRadius = (input.probableSegments ?? []).filter((segment) => segment.withinRadius)
  if (probableInRadius.length > 0 && level <= 2) {
    level = 2
    origin = 'provavel'
    driver = probableDriver(probableInRadius)
  }

  const occurrenceLevel = elevating.reduce<SeverityLevel>(
    (max, entry) => Math.max(max, raiseTo(entry)) as SeverityLevel,
    0,
  )
  if (occurrenceLevel >= 1 && occurrenceLevel >= level) {
    level = occurrenceLevel
    origin = 'confirmado'
    driver = occurrenceDriver(
      'ocorrencia',
      elevating.filter((entry) => raiseTo(entry) === occurrenceLevel),
      context,
    )
  }

  return {
    level,
    origin,
    driver,
    elevating,
    attentionOnly,
    visibleOccurrence: visibleOccurrenceOf(attentionOnly, context),
  }
}
