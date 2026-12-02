import type { CgeHistoryRepository } from '../../repositories/cge-history-repository.js'
import type { CgeOccurrenceLocationRepository } from '../../repositories/cge-occurrence-location-repository.js'
import {
  HISTORY_PERIOD_DAYS,
  type FloodHistoryRepository,
  type HistoryAggregation,
} from '../../repositories/flood-history-repository.js'
import type { HistoricalWeightRepository } from '../../repositories/historical-weight-repository.js'
import { SAO_PAULO_INITIAL_REGIONS } from '../../repositories/in-memory/in-memory-region-repository.js'
import type { OohAssetRepository } from '../../repositories/ooh-asset-repository.js'
import type { MonitoringRegion } from '../../repositories/region-repository.js'
import type { SigrcOccurrenceRepository } from '../../repositories/sigrc-occurrence-repository.js'
import { addDaysIso, getSaoPauloTodayIso, listDatesIso } from '../../utils/temporal.js'
import { aggregateFloodHistory } from './aggregate-flood-history.js'
import { computePointWeights, computeRegionWeights, isChronicSegment } from './historical-weight.js'
import { LOCATOR_VERSION, PilotRoadIndex } from './locate-cge-occurrence.js'
import { buildPointsFingerprint } from './locate-historical-occurrences-service.js'

export interface AggregateFloodHistoryDependencies {
  historyRepository: CgeHistoryRepository
  locationRepository: CgeOccurrenceLocationRepository
  sigrcRepository: SigrcOccurrenceRepository
  floodHistoryRepository: FloodHistoryRepository
  oohAssetRepository: OohAssetRepository
  /** Pesos históricos calculados (B-17); sem valor, não recalcula os pesos. */
  historicalWeightRepository?: HistoricalWeightRepository
  /** Regiões monitoradas cujo peso é calculado pelo bairro do CGE (padrão: catálogo atual). */
  regions?: readonly MonitoringRegion[]
  nowFn?: () => Date
}

export interface AggregateFloodHistoryResult {
  aggregation: HistoryAggregation
  segments: number
  /** Trechos crônicos (≥ 3 dias em 5 anos, provisório). */
  chronicSegments: number
  streets: number
}

/**
 * Recalcula os agregados por trecho (B-15) para os 5 períodos, terminando ontem (o dia de hoje
 * ainda está aberto no CGE). Os dias sem cópia do CGE ficam registrados como lacuna.
 */
export class AggregateFloodHistoryService {
  private readonly nowFn: () => Date

  constructor(private readonly deps: AggregateFloodHistoryDependencies) {
    this.nowFn = deps.nowFn ?? (() => new Date())
  }

  async execute(options: { referenceDate?: string } = {}): Promise<AggregateFloodHistoryResult> {
    const now = this.nowFn()
    const referenceDate = options.referenceDate ?? addDaysIso(getSaoPauloTodayIso(now), -1)
    const windowStart = addDaysIso(referenceDate, -(HISTORY_PERIOD_DAYS['5y'] - 1))

    const assets = await this.deps.oohAssetRepository.listAll()
    const [days, occurrences, locations, sigrc] = await Promise.all([
      this.deps.historyRepository.listDays({ from: windowStart, to: referenceDate }),
      this.deps.historyRepository.listOccurrences({ from: windowStart, to: referenceDate }),
      this.deps.locationRepository.listLocations(),
      this.deps.sigrcRepository.listOccurrences(),
    ])

    const okDays = days.filter((day) => day.status === 'ok').map((day) => day.referenceDate)
    const okSet = new Set(okDays)
    const aggregation: HistoryAggregation = {
      computedAt: now.toISOString(),
      referenceDate,
      coverageFrom: okDays[0] ?? null,
      coverageTo: okDays.at(-1) ?? null,
      missingDays: listDatesIso(windowStart, referenceDate).filter((date) => !okSet.has(date)).length,
      locatorVersion: LOCATOR_VERSION,
      pointsFingerprint: buildPointsFingerprint(assets),
    }

    const aggregated = aggregateFloodHistory({
      referenceDate,
      index: new PilotRoadIndex(assets),
      occurrences,
      locations,
      sigrc,
    })
    await this.deps.floodHistoryRepository.replaceAll({ aggregation, ...aggregated })

    const segments5y = aggregated.segments.filter((row) => row.period === '5y')
    if (this.deps.historicalWeightRepository) {
      const computedAt = aggregation.computedAt
      await this.deps.historicalWeightRepository.replaceAll([
        ...computePointWeights(assets, segments5y, computedAt),
        ...computeRegionWeights(this.deps.regions ?? SAO_PAULO_INITIAL_REGIONS, occurrences, computedAt),
      ])
    }

    return {
      aggregation,
      segments: segments5y.length,
      chronicSegments: segments5y.filter((row) => isChronicSegment(row.floodDays)).length,
      streets: aggregated.streets.filter((row) => row.period === '5y').length,
    }
  }
}
