import { CemadenClient } from '../providers/cemaden/cemaden-client.js'
import { CgeSpPagesClient } from '../providers/cge-sp/cge-sp-pages.js'
import { GeoSampaOccurrenceProvider } from '../providers/geosampa/geosampa-occurrence-provider.js'
import { InmetAlertsProvider } from '../providers/inmet/inmet-alerts-provider.js'
import { OpenMeteoForecastProvider } from '../providers/open-meteo/open-meteo-forecast-provider.js'
import type { ForecastProvider } from '../providers/forecast-provider.js'
import type { CollectorSource } from '../repositories/collector-run-repository.js'
import type { StorageRepositories } from '../repositories/sqlite/sqlite-repositories.js'
import { AggregateFloodHistoryService } from '../services/history/aggregate-flood-history-service.js'
import { LocateHistoricalOccurrencesService } from '../services/history/locate-historical-occurrences-service.js'
import { CollectCemadenStationsService } from './collect-cemaden-stations.js'
import { CollectCgeFloodingsService } from './collect-cge-floodings.js'
import { CollectCgeHistoryTask } from './collect-cge-history.js'
import { CollectCgeStationsService } from './collect-cge-stations.js'
import { CollectInmetAlertsService } from './collect-inmet-alerts.js'
import { CollectIssuedForecastsService } from './collect-issued-forecasts.js'
import { CollectSigrcOccurrencesService } from './collect-sigrc-occurrences.js'
import type { CollectorTask } from './collector-task.js'

export interface SeasonCollectorOverrides {
  /** Só para testes: substitui o Open-Meteo da previsão emitida. */
  forecastProvider?: Pick<ForecastProvider, 'getHourlyForecast'>
}

/** Monta as tarefas do coletor da temporada com os provedores reais. */
export function createSeasonCollectorTasks(
  repositories: StorageRepositories,
  overrides: SeasonCollectorOverrides = {},
): Record<CollectorSource, CollectorTask> {
  const cgePages = new CgeSpPagesClient()
  // Localiza as ocorrências dos dias recém-coletados nas áreas dos pontos salvos (B-14).
  const locator = new LocateHistoricalOccurrencesService({
    historyRepository: repositories.cgeHistory,
    locationRepository: repositories.cgeOccurrenceLocations,
    oohAssetRepository: repositories.oohAssets,
  })
  // E refaz os agregados por trecho (B-15).
  const aggregator = new AggregateFloodHistoryService({
    historyRepository: repositories.cgeHistory,
    locationRepository: repositories.cgeOccurrenceLocations,
    sigrcRepository: repositories.sigrcOccurrences,
    floodHistoryRepository: repositories.floodHistory,
    oohAssetRepository: repositories.oohAssets,
    historicalWeightRepository: repositories.historicalWeights,
  })

  return {
    'cge-floodings': new CollectCgeFloodingsService({
      pages: cgePages,
      repository: repositories.cgeFloodingSnapshots,
    }),
    'cge-stations': new CollectCgeStationsService({
      pages: cgePages,
      repository: repositories.stationReadings,
    }),
    'sigrc-occurrences': new CollectSigrcOccurrencesService({
      provider: new GeoSampaOccurrenceProvider(),
      repository: repositories.sigrcOccurrences,
    }),
    'inmet-alerts': new CollectInmetAlertsService({
      provider: new InmetAlertsProvider(),
      repository: repositories.inmetAlerts,
    }),
    // B-53: todos os pontos salvos não arquivados (curados e da tela), não só o catálogo curado.
    'issued-forecasts': new CollectIssuedForecastsService({
      forecastProvider: overrides.forecastProvider ?? new OpenMeteoForecastProvider(),
      assetRepository: repositories.oohAssets,
      repository: repositories.issuedForecasts,
    }),
    'cemaden-stations': new CollectCemadenStationsService({
      client: new CemadenClient(),
      repository: repositories.cemadenReadings,
    }),
    'cge-history': new CollectCgeHistoryTask({
      pages: cgePages,
      repository: repositories.cgeHistory,
      afterCollect: async (range) => {
        const located = await locator.execute(range)
        const aggregated = await aggregator.execute()
        return `localização: ${located.byQuality.trecho} no trecho, ${located.byQuality.aproximada} aproximadas; agregação até ${aggregated.aggregation.referenceDate}`
      },
    }),
  }
}
