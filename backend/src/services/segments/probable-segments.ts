import type { OohAsset } from '../../repositories/ooh-asset-repository.js'
import { pointToLineDistanceMeters } from '../../utils/geometry.js'
import type { ProbableSegment } from '../alerts/alert-types.js'
import { isLocalObservationActive } from '../alerts/evaluate-risk-service.js'
import type { CityEvidenceReader } from '../evidence/city-evidence-routine.js'
import { PROVISIONAL_PROXIMITY_RADIUS_METERS } from '../evidence/provisional-evidence-thresholds.js'
import { CHRONIC_MIN_FLOOD_DAYS } from '../history/provisional-history-thresholds.js'

/** Trecho crônico da cena, candidato a provável (B-23). */
export interface ChronicSegment {
  segmentId: string
  streetName: string
  /** Ponto médio do trecho (vértice do meio), onde se busca a estação. */
  latitude: number
  longitude: number
  /** Distância do local ao trecho (m). */
  distanceMeters: number
  onTarget: boolean
  floodDays5y: number
}

/** Trecho da cena com a distância ao local (provável e simulação por trecho, B-23/B-45). */
export interface SceneSegment extends ChronicSegment {
  /** No quadro fixo ou no corredor alvo. */
  visible: boolean
}

export interface CollectSceneSegmentsParams {
  asset: OohAsset
  segmentFloodDays: ReadonlyMap<string, number>
  targetSegmentIds: ReadonlySet<string>
  visibleSegmentIds?: ReadonlySet<string>
}

/**
 * Trechos crônicos (≥ 3 dias com alagamento em 5 anos) das vias da cena, com a distância ao local.
 * Só eles formam o provável; trecho só suscetível fica em risco (B-23).
 */
export function collectChronicSegments(params: CollectSceneSegmentsParams): SceneSegment[] {
  return collectSceneSegments(params).filter((segment) => segment.floodDays5y >= CHRONIC_MIN_FLOOD_DAYS)
}

/** Todos os trechos preparados da cena (um por `segmentId`, o mais próximo do local). */
export function collectSceneSegments(params: CollectSceneSegmentsParams): SceneSegment[] {
  const bySegment = new Map<string, SceneSegment>()
  for (const road of params.asset.roads) {
    const segmentId = road.segmentId
    const floodDays5y = segmentId ? (params.segmentFloodDays.get(segmentId) ?? 0) : 0
    if (!segmentId || road.coordinates.length === 0) {
      continue
    }
    const middle = road.coordinates[Math.floor(road.coordinates.length / 2)]
    const distanceMeters = pointToLineDistanceMeters(
      params.asset.latitude,
      params.asset.longitude,
      road.coordinates,
    )
    const current = bySegment.get(segmentId)
    if (!current || distanceMeters < current.distanceMeters) {
      bySegment.set(segmentId, {
        segmentId,
        streetName: road.streetName,
        latitude: middle[1],
        longitude: middle[0],
        distanceMeters,
        onTarget: params.targetSegmentIds.has(segmentId),
        floodDays5y,
        visible: params.visibleSegmentIds?.has(segmentId) ?? false,
      })
    }
  }
  return [...bySegment.values()]
}

/**
 * Prováveis do momento (B-23, docs/11 §2): trecho crônico com observação local ativa (estável,
 * fora de quarentena e com leitura recente) na estação CGE a até 4 km do ponto médio. A validade é
 * a permanência da estação (30 min depois que a intensidade cai abaixo do limiar): sem renovação,
 * o provável expira junto com a observação. Só em tempo real; o replay não tem estações.
 */
export function findProbableSegments(params: {
  chronicSegments: readonly ChronicSegment[]
  reader: CityEvidenceReader
  now: Date
  radiusMeters?: number
}): ProbableSegment[] {
  const radius = params.radiusMeters ?? PROVISIONAL_PROXIMITY_RADIUS_METERS
  const probable: ProbableSegment[] = []
  for (const segment of params.chronicSegments) {
    const observation = params.reader.getLocalObservation(segment.latitude, segment.longitude, params.now)
    if (!observation || !isLocalObservationActive(observation)) {
      continue
    }
    probable.push({
      segmentId: segment.segmentId,
      streetName: segment.streetName,
      distanceMeters: Math.round(segment.distanceMeters),
      withinRadius: segment.distanceMeters <= radius,
      onTarget: segment.onTarget,
      floodDays5y: segment.floodDays5y,
      stationId: observation.stationId,
    })
  }
  return probable
}
