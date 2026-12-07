import type {
  PointMonitoringState,
  PointSegmentSummary,
} from '../../repositories/point-monitoring-repository.js'
import type { PlayerSceneData, SegmentState } from '../player/player-types.js'

/** Estados de trecho que elevam a cena (provável e confirmado). */
const ELEVATING_STATES: ReadonlySet<SegmentState> = new Set([
  'provavel',
  'confirmado_transitavel',
  'confirmado_intransitavel',
])

/** Estado do ponto para o monitoramento (B-39): nível, origem, motivo e resumo dos trechos da cena. */
export function summarizePointScene(scene: PlayerSceneData): PointMonitoringState {
  const counts: PointSegmentSummary['counts'] = {}
  const seenSegments = new Set<string>()
  const elevatingStreets = new Set<string>()

  for (const road of scene.roads.features) {
    const { segmentId, segmentState, streetName } = road.properties
    if (segmentState === undefined) {
      continue
    }
    const key = segmentId ?? road.properties.osmId
    if (seenSegments.has(key)) {
      continue
    }
    seenSegments.add(key)
    counts[segmentState] = (counts[segmentState] ?? 0) + 1
    if (ELEVATING_STATES.has(segmentState) && streetName) {
      elevatingStreets.add(streetName)
    }
  }

  return {
    severityLevel: scene.decision.severityLevel,
    evidenceOrigin: scene.decision.evidenceOrigin,
    sceneDriverKind: scene.decision.sceneDriver.kind,
    segmentSummary: {
      counts,
      elevatingStreets: [...elevatingStreets].sort((a, b) => a.localeCompare(b, 'pt-BR')),
      driverStreet: scene.decision.sceneDriver.streetName,
    },
  }
}
