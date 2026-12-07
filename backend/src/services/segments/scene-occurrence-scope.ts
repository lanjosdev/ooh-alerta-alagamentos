import {
  DEFAULT_CGE_STATION_MAX_DISTANCE_METERS,
  findNearestCgeStation,
} from '../../providers/cge-sp/cge-sp-stations.js'
import type { OohAsset } from '../../repositories/ooh-asset-repository.js'
import { PilotRoadIndex } from '../history/locate-cge-occurrence.js'
import { collectProximityStreetNames } from '../points/proximity-street-names.js'
import type { SceneOccurrenceScope } from './locate-live-occurrences.js'

/** Bairros limítrofes do ponto no vocabulário do CGE (DEC-11); vazio sem histórico. */
export type PointNeighborhoodLookup = (pointId: string) => Promise<readonly string[]>

export interface SceneOccurrenceScopeBuilderOptions {
  pointNeighborhoods?: PointNeighborhoodLookup
  /** Raio de proximidade (padrão: o provisório); só a calibração no replay o troca. */
  proximityRadiusMeters?: number
  /** Quantos índices de cena ficam em memória (padrão 200). */
  maxCachedIndexes?: number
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

  async build(asset: OohAsset): Promise<SceneOccurrenceScope> {
    const roadIndex = this.roadIndexFor(asset)
    const ownNeighborhood = findNearestCgeStation(
      asset.latitude,
      asset.longitude,
      DEFAULT_CGE_STATION_MAX_DISTANCE_METERS,
    )?.name
    const bordering = (await this.options.pointNeighborhoods?.(asset.id)) ?? []
    return {
      latitude: asset.latitude,
      longitude: asset.longitude,
      roadIndex,
      neighborhoods: [...new Set([...(ownNeighborhood ? [ownNeighborhood] : []), ...bordering])],
      visibleSegmentIds: new Set(
        asset.roads
          .filter((road) => road.segmentId && (road.inFrame !== false || road.role === 'alvo'))
          .map((road) => road.segmentId ?? ''),
      ),
      fallbackStreetNames:
        roadIndex.allPoints().length > 0
          ? []
          : collectProximityStreetNames(asset, this.options.proximityRadiusMeters),
      radiusMeters: this.options.proximityRadiusMeters,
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
