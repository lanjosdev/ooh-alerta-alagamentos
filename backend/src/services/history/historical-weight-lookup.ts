import type { HistoricalWeightRepository } from '../../repositories/historical-weight-repository.js'
import type {
  MonitoringRegion,
  RegionFilters,
  RegionRepository,
} from '../../repositories/region-repository.js'
import { getDistanceInMeters } from '../../utils/location.js'
import { POINT_WEIGHT_MATCH_METERS } from './provisional-history-thresholds.js'

/** Consulta dos pesos históricos calculados (B-17) pela API. */
export class HistoricalWeightLookup {
  constructor(private readonly repository: HistoricalWeightRepository) {}

  /** Peso do ponto preparado a até 30 m da coordenada, ou `null`. */
  async pointWeight(lat: number, lon: number): Promise<number | null> {
    return (await this.nearestPoint(lat, lon))?.weight ?? null
  }

  /**
   * Ponto preparado a até 30 m da coordenada (o mesmo casamento do peso), ou `null`. Usado pelo
   * `by-coordinates` para avaliar a coordenada com os trechos do ponto (B-45).
   */
  async nearestPreparedPointId(lat: number, lon: number): Promise<string | null> {
    return (await this.nearestPoint(lat, lon))?.subjectId ?? null
  }

  private async nearestPoint(
    lat: number,
    lon: number,
  ): Promise<{ distance: number; weight: number; subjectId: string } | null> {
    let best: { distance: number; weight: number; subjectId: string } | null = null
    for (const entry of await this.repository.listAll()) {
      if (entry.scope !== 'ponto') {
        continue
      }
      const distance = getDistanceInMeters(lat, lon, entry.latitude, entry.longitude)
      if (distance <= POINT_WEIGHT_MATCH_METERS && (!best || distance < best.distance)) {
        best = { distance, weight: entry.weight, subjectId: entry.subjectId }
      }
    }
    return best
  }

  async regionWeights(): Promise<Map<string, number>> {
    const weights = await this.repository.listAll()
    return new Map(weights.filter((entry) => entry.scope === 'regiao').map((entry) => [entry.subjectId, entry.weight]))
  }
}

/**
 * Catálogo de regiões com o peso histórico calculado (B-17) no lugar do valor da lista. Região
 * sem peso calculado fica com o valor da lista, que é a base (C11).
 */
export class HistoricalWeightRegionRepository implements RegionRepository {
  constructor(
    private readonly inner: RegionRepository,
    private readonly lookup: HistoricalWeightLookup,
  ) {}

  private async withWeight(region: MonitoringRegion | null): Promise<MonitoringRegion | null> {
    if (!region) {
      return null
    }
    const weight = (await this.lookup.regionWeights()).get(region.id)
    return weight === undefined ? region : { ...region, historicalRiskWeight: weight }
  }

  async listAll(filters?: RegionFilters): Promise<MonitoringRegion[]> {
    const [regions, weights] = await Promise.all([this.inner.listAll(filters), this.lookup.regionWeights()])
    return regions.map((region) => {
      const weight = weights.get(region.id)
      return weight === undefined ? region : { ...region, historicalRiskWeight: weight }
    })
  }

  async findById(id: string): Promise<MonitoringRegion | null> {
    return this.withWeight(await this.inner.findById(id))
  }

  async findNearest(lat: number, lon: number, maxDistanceMeters: number): Promise<MonitoringRegion | null> {
    return this.withWeight(await this.inner.findNearest(lat, lon, maxDistanceMeters))
  }
}
