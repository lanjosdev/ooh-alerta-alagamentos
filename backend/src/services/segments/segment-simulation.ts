import type { FloodingPoint } from '../../providers/flooding-monitor-provider.js'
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
]

export function isSegmentSimulation(mode: string | undefined): mode is SegmentSimulationMode {
  return SEGMENT_SIMULATION_MODES.some((candidate) => candidate === mode)
}

export interface SegmentSimulation {
  segment: SceneSegment
  locatedPoints: LocatedFloodingPoint[]
  probableSegments: ProbableSegment[]
}

const isChronic = (segment: SceneSegment) => segment.floodDays5y >= CHRONIC_MIN_FLOOD_DAYS

/** Crônico primeiro, depois o mais próximo. */
function byChronicThenDistance(a: SceneSegment, b: SceneSegment): number {
  return Number(isChronic(b)) - Number(isChronic(a)) || a.distanceMeters - b.distanceMeters
}

function pickSegment(
  mode: SegmentSimulationMode,
  segments: readonly SceneSegment[],
  radius: number,
): SceneSegment | null {
  const within = segments.filter((segment) => segment.distanceMeters <= radius)
  // O provável real só nasce em trecho crônico (B-23): a simulação segue a mesma regra.
  const candidates =
    mode === 'probable-target'
      ? within.filter((segment) => segment.onTarget && isChronic(segment))
      : mode === 'probable-neighbor'
        ? within.filter((segment) => !segment.onTarget && isChronic(segment))
        : mode === 'confirmed-impassable-target'
          ? within.filter((segment) => segment.onTarget)
          : segments.filter(
              (segment) => !segment.onTarget && segment.visible && segment.distanceMeters > radius,
            )
  return [...candidates].sort(byChronicThenDistance)[0] ?? null
}

/**
 * Simulação por trecho (B-45, atrás de `ENABLE_SIMULATION_PARAMS`): injeta um estado num trecho
 * real da cena, que passa pelo mesmo `decideSceneLevel`, pela mesma mancha e pelos mesmos textos.
 * - `probable-target` / `probable-neighbor`: provável num trecho crônico da via alvo ou de uma
 *   vizinha a até o raio (sem base histórica, nenhum trecho serve);
 * - `confirmed-impassable-target`: intransitável no trecho da via alvo a até o raio (CRÍTICO);
 * - `confirmed-neighbor-outside-radius`: intransitável numa vizinha visível fora do raio
 *   (ATENÇÃO, "ALAGAMENTO A X KM").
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
  const segment = pickSegment(params.mode, params.scope.sceneSegments ?? [], radius)
  if (!segment) {
    return null
  }
  const distanceMeters = Math.round(segment.distanceMeters)

  if (params.mode === 'probable-target' || params.mode === 'probable-neighbor') {
    return {
      segment,
      locatedPoints: [],
      probableSegments: [
        {
          segmentId: segment.segmentId,
          streetName: segment.streetName,
          distanceMeters,
          withinRadius: true,
          onTarget: segment.onTarget,
          floodDays5y: segment.floodDays5y,
          stationId: 'simulacao',
        },
      ],
    }
  }

  const withinRadius = params.mode === 'confirmed-impassable-target'
  const point: FloodingPoint = {
    zone: params.zone ?? '',
    neighborhood: '',
    street: segment.streetName,
    direction: null,
    reference: null,
    timeWindow: `Desde ${params.startedAt}`,
    status: 'ativo-intransitavel',
    active: true,
    passable: false,
  }
  return {
    segment,
    probableSegments: [],
    locatedPoints: [
      {
        ...point,
        location: {
          quality: 'trecho',
          distanceMeters,
          segmentIds: [segment.segmentId],
          ceiling: withinRadius ? 3 : 1,
          effect: withinRadius ? 'eleva' : 'atencao',
          validity: 'vigente',
        },
      },
    ],
  }
}
