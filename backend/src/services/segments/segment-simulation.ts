import type { FloodingPoint } from '../../providers/flooding-monitor-provider.js'
import { getBearingDegrees } from '../../utils/location.js'
import type {
  LocatedFloodingPoint,
  ProbableSegment,
  SegmentSimulationMode,
} from '../alerts/alert-types.js'
import { PROVISIONAL_PROXIMITY_RADIUS_METERS } from '../evidence/provisional-evidence-thresholds.js'
import { CHRONIC_MIN_FLOOD_DAYS } from '../history/provisional-history-thresholds.js'
import type { SceneOccurrenceScope } from './locate-live-occurrences.js'
import type { SceneSegment } from './probable-segments.js'

export const SEGMENT_SIMULATION_MODES: readonly SegmentSimulationMode[] = [
  'probable-target',
  'probable-neighbor',
  'confirmed-impassable-target',
  'confirmed-neighbor-outside-radius',
  'confirmed-passable-target',
  'confirmed-impassable-neighbor',
  'probable-target-with-outside-occurrence',
]

export function isSegmentSimulation(mode: string | undefined): mode is SegmentSimulationMode {
  return SEGMENT_SIMULATION_MODES.some((candidate) => candidate === mode)
}

export interface SegmentSimulation {
  /** Trecho principal da simulação (o citado nos motivos). */
  segment: SceneSegment
  locatedPoints: LocatedFloodingPoint[]
  probableSegments: ProbableSegment[]
}

type SegmentPick =
  | 'probable-target'
  | 'probable-neighbor'
  | 'confirmed-target'
  | 'confirmed-neighbor'
  | 'confirmed-neighbor-outside'

const isChronic = (segment: SceneSegment) => segment.floodDays5y >= CHRONIC_MIN_FLOOD_DAYS

/** Crônico primeiro, depois o mais próximo. */
function byChronicThenDistance(a: SceneSegment, b: SceneSegment): number {
  return Number(isChronic(b)) - Number(isChronic(a)) || a.distanceMeters - b.distanceMeters
}

function pickSegment(
  pick: SegmentPick,
  segments: readonly SceneSegment[],
  radius: number,
): SceneSegment | null {
  const within = segments.filter((segment) => segment.distanceMeters <= radius)
  // O provável real só nasce em trecho crônico (B-23): a simulação segue a mesma regra.
  const candidates: Record<SegmentPick, () => SceneSegment[]> = {
    'probable-target': () => within.filter((segment) => segment.onTarget && isChronic(segment)),
    'probable-neighbor': () => within.filter((segment) => !segment.onTarget && isChronic(segment)),
    'confirmed-target': () => within.filter((segment) => segment.onTarget),
    'confirmed-neighbor': () => within.filter((segment) => !segment.onTarget),
    'confirmed-neighbor-outside': () =>
      segments.filter(
        (segment) => !segment.onTarget && segment.visible && segment.distanceMeters > radius,
      ),
  }
  return [...candidates[pick]()].sort(byChronicThenDistance)[0] ?? null
}

function probableOf(segment: SceneSegment): ProbableSegment {
  return {
    segmentId: segment.segmentId,
    streetName: segment.streetName,
    distanceMeters: Math.round(segment.distanceMeters),
    withinRadius: true,
    onTarget: segment.onTarget,
    floodDays5y: segment.floodDays5y,
    stationId: 'simulacao',
  }
}

function occurrenceOf(params: {
  segment: SceneSegment
  passable: boolean
  withinRadius: boolean
  scope: SceneOccurrenceScope
  startedAt: string
  zone: string | null
}): LocatedFloodingPoint {
  const { segment, passable, withinRadius } = params
  const point: FloodingPoint = {
    zone: params.zone ?? '',
    neighborhood: '',
    street: segment.streetName,
    direction: null,
    reference: null,
    timeWindow: `Desde ${params.startedAt}`,
    status: passable ? 'ativo-transitavel' : 'ativo-intransitavel',
    active: true,
    passable,
  }
  return {
    ...point,
    location: {
      quality: 'trecho',
      distanceMeters: Math.round(segment.distanceMeters),
      segmentIds: [segment.segmentId],
      ceiling: withinRadius ? (passable ? 2 : 3) : 1,
      effect: withinRadius ? 'eleva' : 'atencao',
      validity: 'vigente',
      withinRadius,
      visible: segment.visible,
      position: [segment.longitude, segment.latitude],
      bearingDegrees: Math.round(
        getBearingDegrees(
          params.scope.latitude,
          params.scope.longitude,
          segment.latitude,
          segment.longitude,
        ),
      ),
    },
  }
}

/**
 * Simulação por trecho (B-45, atrás de `ENABLE_SIMULATION_PARAMS`): injeta um estado num trecho
 * real da cena, que passa pelo mesmo `decideSceneLevel`, pela mesma mancha e pelos mesmos textos.
 * - `probable-target` / `probable-neighbor`: provável num trecho crônico da via alvo ou de uma
 *   vizinha a até o raio (sem base histórica, nenhum trecho serve);
 * - `confirmed-impassable-target`: intransitável no trecho da via alvo a até o raio (CRÍTICO);
 * - `confirmed-passable-target` (B-25): transitável no trecho da via alvo a até o raio (ALERTA);
 * - `confirmed-impassable-neighbor` (B-25): intransitável numa vizinha a até o raio (CRÍTICO);
 * - `confirmed-neighbor-outside-radius`: intransitável numa vizinha visível fora do raio
 *   (ATENÇÃO, "ALAGAMENTO A X KM");
 * - `probable-target-with-outside-occurrence` (B-25): provável na via alvo + intransitável numa
 *   vizinha visível fora do raio (ALERTA pela chuva, com a ocorrência em `visibleOccurrence`).
 * As ocorrências e os prováveis reais do momento ficam de fora. Devolve null sem trecho que sirva.
 */
export function buildSegmentSimulation(params: {
  mode: SegmentSimulationMode
  scope: SceneOccurrenceScope
  /** Hora local da cena (HH:MM), início da ocorrência simulada. */
  startedAt: string
  zone: string | null
}): SegmentSimulation | null {
  const radius = params.scope.radiusMeters ?? PROVISIONAL_PROXIMITY_RADIUS_METERS
  const segments = params.scope.sceneSegments ?? []
  const pick = (which: SegmentPick) => pickSegment(which, segments, radius)
  const occurrence = (segment: SceneSegment, passable: boolean, withinRadius: boolean) =>
    occurrenceOf({
      segment,
      passable,
      withinRadius,
      scope: params.scope,
      startedAt: params.startedAt,
      zone: params.zone,
    })

  switch (params.mode) {
    case 'probable-target':
    case 'probable-neighbor': {
      const segment = pick(params.mode)
      return segment ? { segment, locatedPoints: [], probableSegments: [probableOf(segment)] } : null
    }
    case 'confirmed-impassable-target':
    case 'confirmed-passable-target': {
      const segment = pick('confirmed-target')
      const passable = params.mode === 'confirmed-passable-target'
      return segment
        ? { segment, probableSegments: [], locatedPoints: [occurrence(segment, passable, true)] }
        : null
    }
    case 'confirmed-impassable-neighbor': {
      const segment = pick('confirmed-neighbor')
      return segment
        ? { segment, probableSegments: [], locatedPoints: [occurrence(segment, false, true)] }
        : null
    }
    case 'confirmed-neighbor-outside-radius': {
      const segment = pick('confirmed-neighbor-outside')
      return segment
        ? { segment, probableSegments: [], locatedPoints: [occurrence(segment, false, false)] }
        : null
    }
    case 'probable-target-with-outside-occurrence': {
      const segment = pick('probable-target')
      const outside = pick('confirmed-neighbor-outside')
      return segment && outside
        ? {
            segment,
            probableSegments: [probableOf(segment)],
            locatedPoints: [occurrence(outside, false, false)],
          }
        : null
    }
  }
}
