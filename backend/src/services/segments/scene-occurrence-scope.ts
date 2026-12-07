import {
  DEFAULT_CGE_STATION_MAX_DISTANCE_METERS,
  findNearestCgeStation,
} from '../../providers/cge-sp/cge-sp-stations.js'
import type { OohAsset } from '../../repositories/ooh-asset-repository.js'
import { PilotRoadIndex } from '../history/locate-cge-occurrence.js'
import { collectProximityStreetNames } from '../points/proximity-street-names.js'
import { addDaysIso, getSaoPauloTodayIso } from '../../utils/temporal.js'
import type { SceneOccurrenceScope } from './locate-live-occurrences.js'
import { CHRONIC_MIN_FLOOD_DAYS } from '../history/provisional-history-thresholds.js'
import { collectSceneSegments } from './probable-segments.js'
import type { SegmentFloodDaysProvider } from './segment-propensity.js'

/** Bairros limítrofes do ponto no vocabulário do CGE (DEC-11); vazio sem histórico. */
export type PointNeighborhoodLookup = (pointId: string) => Promise<readonly string[]>

export interface SceneOccurrenceScopeBuilderOptions {
  pointNeighborhoods?: PointNeighborhoodLookup
  /** Raio de proximidade (padrão: o provisório); só a calibração no replay o troca. */
  proximityRadiusMeters?: number
  /** Quantos índices de cena ficam em memória (padrão 200). */
  maxCachedIndexes?: number
  /** Dias com alagamento por trecho (B-20); sem ele, a cena fica sem registro histórico. */
  segmentFloodDays?: SegmentFloodDaysProvider
}

const DEFAULT_MAX_CACHED_INDEXES = 200

/**
 * Monta a área de uma cena (B-18/B-19) a partir de um ponto (salvo ou clique preparado): índice das
 * vias da preparação (um `PilotRoadIndex` só com o ponto, em cache por ponto e preparação) e os
 * bairros do ponto (o da estação CGE mais próxima e os limítrofes do histórico).
 */
export class SceneOccurrenceScopeBuilder {
  private readonly indexes = new Map<string, PilotRoadIndex>()
  private readonly maxCachedIndexes: number

  constructor(private readonly options: SceneOccurrenceScopeBuilderOptions = {}) {
    this.maxCachedIndexes = options.maxCachedIndexes ?? DEFAULT_MAX_CACHED_INDEXES
  }

  get proximityRadiusMeters(): number | undefined {
    return this.options.proximityRadiusMeters
  }

  /**
   * `date` é o dia da cena (replay) ou `undefined` (tempo real); o histórico do trecho vai até a
   * véspera, para o próprio dia não entrar na propensão.
   */
  async build(asset: OohAsset, date?: string): Promise<SceneOccurrenceScope> {
    const roadIndex = this.roadIndexFor(asset)
    const historyReferenceDate = addDaysIso(date ?? getSaoPauloTodayIso(), -1)
    const segmentFloodDaysPromise =
      this.options.segmentFloodDays?.forScene(asset, roadIndex, historyReferenceDate) ??
      Promise.resolve(new Map<string, number>())
    const ownNeighborhood = findNearestCgeStation(
      asset.latitude,
      asset.longitude,
      DEFAULT_CGE_STATION_MAX_DISTANCE_METERS,
    )?.name
    const [borderingResult, segmentFloodDays] = await Promise.all([
      this.options.pointNeighborhoods?.(asset.id),
      segmentFloodDaysPromise,
    ])
    const bordering = borderingResult ?? []
    const targetRoads = asset.roads.filter((road) =>
      road.role !== undefined ? road.role === 'alvo' : road.isPrimaryCorridor,
    )
    const targetSegmentIds = new Set(
      targetRoads.flatMap((road) => (road.segmentId ? [road.segmentId] : [])),
    )
    const visibleSegmentIds = new Set(
      asset.roads
        .filter((road) => road.segmentId && (road.inFrame !== false || road.role === 'alvo'))
        .map((road) => road.segmentId ?? ''),
    )
    const sceneSegments = collectSceneSegments({
      asset,
      segmentFloodDays,
      targetSegmentIds,
      visibleSegmentIds,
    })
    return {
      latitude: asset.latitude,
      longitude: asset.longitude,
      roadIndex,
      neighborhoods: [...new Set([...(ownNeighborhood ? [ownNeighborhood] : []), ...bordering])],
      visibleSegmentIds,
      fallbackStreetNames:
        roadIndex.allPoints().length > 0
          ? []
          : collectProximityStreetNames(asset, this.options.proximityRadiusMeters),
      radiusMeters: this.options.proximityRadiusMeters,
      targetSegmentIds,
      targetStreetNames: [
        ...new Set([
          ...targetRoads.map((road) => road.streetName),
          ...asset.aliases,
        ]),
      ],
      segmentFloodDays,
      sceneSegments,
      chronicSegments: sceneSegments.filter((segment) => segment.floodDays5y >= CHRONIC_MIN_FLOOD_DAYS),
    }
  }

  private roadIndexFor(asset: OohAsset): PilotRoadIndex {
    const key = `${asset.id}:${asset.preparation?.preparedAt ?? 'sem-preparacao'}:${asset.roads.length}`
    const cached = this.indexes.get(key)
    if (cached) {
      return cached
    }
    const index = new PilotRoadIndex([asset])
    if (this.indexes.size >= this.maxCachedIndexes) {
      const oldest = this.indexes.keys().next().value
      if (oldest !== undefined) {
        this.indexes.delete(oldest)
      }
    }
    this.indexes.set(key, index)
    return index
  }
}
