import cors from '@fastify/cors'
import rateLimit from '@fastify/rate-limit'
import swagger from '@fastify/swagger'
import swaggerUi from '@fastify/swagger-ui'
import fastify from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod'
import { z } from 'zod'
import { GetCityOverviewController } from './controllers/alerts/get-city-overview-controller.js'
import { GetCoordinatesAlertController } from './controllers/alerts/get-coordinates-alert-controller.js'
import { GetRegionAlertController } from './controllers/alerts/get-region-alert-controller.js'
import { GetSourcesStatusController } from './controllers/health/get-sources-status-controller.js'
import { GetFloodingHistoryController } from './controllers/history/get-flooding-history-controller.js'
import { ArchivePointController } from './controllers/player/archive-point-controller.js'
import { GetPointTimelineController } from './controllers/player/get-point-timeline-controller.js'
import { GetPlayerSceneController } from './controllers/player/get-player-scene-controller.js'
import { ListPlayerAssetsController } from './controllers/player/list-player-assets-controller.js'
import { SavePointController } from './controllers/player/save-point-controller.js'
import { SearchAddressController } from './controllers/player/search-address-controller.js'
import { UpdatePointController } from './controllers/player/update-point-controller.js'
import { ListRegionsController } from './controllers/regions/list-regions-controller.js'
import { env } from './env.js'
import { MemoryCache } from './lib/cache.js'
import { logger } from './lib/logger.js'
import { errorHandler } from './middleware/error-handler.js'
import { CgeSpFloodingProvider } from './providers/cge-sp/cge-sp-flooding-provider.js'
import type {
  FloodCellsProvider,
  FloodSusceptibilityProvider,
} from './providers/flood-susceptibility-provider.js'
import type { FloodingMonitorProvider } from './providers/flooding-monitor-provider.js'
import type { ForecastProvider } from './providers/forecast-provider.js'
import type { GeocodingProvider } from './providers/geocoding-provider.js'
import { GeoSampaWfsProvider } from './providers/geosampa/geosampa-wfs-provider.js'
import { InmetAlertsProvider } from './providers/inmet/inmet-alerts-provider.js'
import { NominatimGeocodingProvider } from './providers/nominatim/nominatim-geocoding-provider.js'
import type { OfficialAlertsProvider } from './providers/official-alerts-provider.js'
import { OverpassRoadGeometryProvider } from './providers/overpass/overpass-road-geometry-provider.js'
import { createForecastProvider } from './providers/provider-factory.js'
import type { RoadGeometryProvider } from './providers/road-geometry-provider.js'
import { InMemoryOohAssetRepository } from './repositories/in-memory/in-memory-ooh-asset-repository.js'
import { InMemoryRegionRepository } from './repositories/in-memory/in-memory-region-repository.js'
import type { OohAssetRepository } from './repositories/ooh-asset-repository.js'
import type { RegionRepository } from './repositories/region-repository.js'
import { SqliteCemadenReadingRepository } from './repositories/sqlite/sqlite-cemaden-reading-repository.js'
import { SqliteCgeHistoryRepository } from './repositories/sqlite/sqlite-cge-history-repository.js'
import { SqliteCgeOccurrenceLocationRepository } from './repositories/sqlite/sqlite-cge-occurrence-location-repository.js'
import { SqliteEvidenceStateRepository } from './repositories/sqlite/sqlite-evidence-state-repository.js'
import { SqlitePointMonitoringRepository } from './repositories/sqlite/sqlite-point-monitoring-repository.js'
import { SqliteFloodHistoryRepository } from './repositories/sqlite/sqlite-flood-history-repository.js'
import { SqliteHistoricalWeightRepository } from './repositories/sqlite/sqlite-historical-weight-repository.js'
import { SqliteOohAssetRepository } from './repositories/sqlite/sqlite-ooh-asset-repository.js'
import { SqliteSigrcOccurrenceRepository } from './repositories/sqlite/sqlite-sigrc-occurrence-repository.js'
import { alertRoutes } from './routes/alerts.js'
import { healthRoutes } from './routes/health.js'
import { historyRoutes } from './routes/history.js'
import { playerRoutes } from './routes/player.js'
import { regionRoutes } from './routes/regions.js'
import { GetCityOverviewService } from './services/alerts/get-city-overview-service.js'
import { GetLocationAlertService } from './services/alerts/get-location-alert-service.js'
import { CityEvidenceRoutine } from './services/evidence/city-evidence-routine.js'
import { EvidenceStabilityTracker } from './services/evidence/evidence-stability-tracker.js'
import { GetSourcesStatusService } from './services/health/get-sources-status-service.js'
import { GetFloodingHistoryService } from './services/history/get-flooding-history-service.js'
import {
  HistoricalWeightLookup,
  HistoricalWeightRegionRepository,
} from './services/history/historical-weight-lookup.js'
import { ArchiveScreenPointService } from './services/points/archive-screen-point-service.js'
import { PreparePointService } from './services/points/prepare-point-service.js'
import { SavePointService } from './services/points/save-point-service.js'
import { UpdateScreenPointService } from './services/points/update-screen-point-service.js'
import { GetPlayerSceneService } from './services/player/get-player-scene-service.js'
import { GetPointTimelineService } from './services/monitoring/get-point-timeline-service.js'
import { PointMonitoringRoutine } from './services/monitoring/point-monitoring-routine.js'
import { summarizePointScene } from './services/monitoring/summarize-point-scene.js'
import { ListPlayerAssetsService } from './services/player/list-player-assets-service.js'
import { PointNeighborhoodCache } from './services/segments/point-neighborhoods.js'
import { SceneOccurrenceScopeBuilder } from './services/segments/scene-occurrence-scope.js'
import {
  SegmentFloodDaysProvider,
  sqliteFloodHistoryDatasetLoader,
} from './services/segments/segment-propensity.js'
import { SearchAddressService } from './services/player/search-address-service.js'
import { ListRegionsService } from './services/regions/list-regions-service.js'
import { openStorageDatabase } from './storage/sqlite-database.js'
import { errorResponse } from './utils/api-response.js'

z.config(z.locales.pt())

const API_PREFIX = '/v1'

export interface AppDependencies {
  regionRepository?: RegionRepository
  oohAssetRepository?: OohAssetRepository
  forecastProvider?: ForecastProvider
  officialAlertsProvider?: OfficialAlertsProvider
  floodingMonitorProvider?: FloodingMonitorProvider
  roadGeometryProvider?: RoadGeometryProvider
  floodSusceptibilityProvider?: FloodSusceptibilityProvider
  floodCellsProvider?: FloodCellsProvider
  /** Serviço único de preparação de pontos (B-32); sem valor, usa as vias e manchas acima. */
  preparePointService?: PreparePointService
  geocodingProvider?: GeocodingProvider
  cache?: MemoryCache
  enableSimulationParams?: boolean
  /**
   * Rotina de evidências da cidade (B-47 v1). `null` desliga; sem valor, é criada quando
   * `EVIDENCE_ROUTINE_ENABLED` é verdadeiro.
   */
  evidenceRoutine?: CityEvidenceRoutine | null
  evidenceStability?: EvidenceStabilityTracker
  /**
   * Conexão com a camada de armazenamento (B-36/B-37). Sem valor e sem `oohAssetRepository`,
   * a app abre `STORAGE_PATH` (aplicando as migrações) e fecha a conexão no `onClose`.
   */
  storage?: DatabaseSync
}

function parseCorsOrigin(value: string): boolean | string[] {
  return value === '*' ? true : value.split(',').map((origin) => origin.trim())
}

export async function buildApp(dependencies: AppDependencies = {}) {
  const cache = dependencies.cache ?? new MemoryCache()
  const enableSimulationParams = dependencies.enableSimulationParams ?? env.ENABLE_SIMULATION_PARAMS
  const ownedStorage =
    dependencies.oohAssetRepository === undefined && dependencies.storage === undefined
      ? openStorageDatabase(env.STORAGE_PATH)
      : null
  const storage = dependencies.storage ?? ownedStorage
  // Peso histórico calculado (B-17): regiões e pontos preparados, só com armazenamento.
  const historicalWeights = storage
    ? new HistoricalWeightLookup(new SqliteHistoricalWeightRepository(storage))
    : null
  const regionRepository =
    dependencies.regionRepository ??
    (historicalWeights
      ? new HistoricalWeightRegionRepository(new InMemoryRegionRepository(), historicalWeights)
      : new InMemoryRegionRepository())
  // Pontos no armazenamento (B-37) com escrita pela tela (B-38); sem armazenamento, só leitura.
  const pointRepository =
    dependencies.oohAssetRepository === undefined && storage
      ? new SqliteOohAssetRepository(storage)
      : null
  const oohAssetRepository =
    dependencies.oohAssetRepository ?? pointRepository ?? new InMemoryOohAssetRepository()
  const forecastProvider = dependencies.forecastProvider ?? createForecastProvider()
  const officialAlertsProvider = dependencies.officialAlertsProvider ?? new InmetAlertsProvider()
  const floodingMonitorProvider =
    dependencies.floodingMonitorProvider ?? new CgeSpFloodingProvider()
  const roadGeometryProvider =
    dependencies.roadGeometryProvider ?? new OverpassRoadGeometryProvider()
  const floodSusceptibilityProvider =
    dependencies.floodSusceptibilityProvider ?? new GeoSampaWfsProvider()
  // Células paginadas das manchas (B-11) para o serviço de preparação (B-32).
  const floodCellsProvider =
    dependencies.floodCellsProvider ??
    (floodSusceptibilityProvider instanceof GeoSampaWfsProvider
      ? floodSusceptibilityProvider
      : new GeoSampaWfsProvider())
  const geocodingProvider = dependencies.geocodingProvider ?? new NominatimGeocodingProvider()

  cache.registerProvider(forecastProvider.providerName)
  cache.registerProvider(officialAlertsProvider.providerName)
  cache.registerProvider(floodingMonitorProvider.providerName)
  cache.registerProvider(roadGeometryProvider.providerName)
  cache.registerProvider(floodSusceptibilityProvider.providerName)
  cache.registerProvider(geocodingProvider.providerName)

  const evidenceStability = dependencies.evidenceStability ?? new EvidenceStabilityTracker()
  const evidenceRoutine =
    dependencies.evidenceRoutine !== undefined
      ? dependencies.evidenceRoutine
      : env.EVIDENCE_ROUTINE_ENABLED
        ? new CityEvidenceRoutine({
            floodingMonitorProvider,
            cache,
            tracker: evidenceStability,
            // Estado gravado e CEMADEN lido do que o coletor guardou (B-47, B-48; PR 4E).
            stateRepository: storage ? new SqliteEvidenceStateRepository(storage) : undefined,
            cemadenReadings: storage ? new SqliteCemadenReadingRepository(storage) : undefined,
            cacheTtlSeconds: env.CACHE_TTL_CGE_SECONDS,
            intervalSeconds: env.EVIDENCE_ROUTINE_INTERVAL_SECONDS,
            // Chamado só nos ciclos, depois de os serviços abaixo existirem. Com o monitoramento
            // (B-39), os pontos salvos são avaliados por ele; sem, só aquecidos pela lista.
            warmKnownLocations: async () => {
              await Promise.all([
                getCityOverviewService.execute(),
                pointMonitoring ? pointMonitoring.runIfDue() : listPlayerAssetsService.execute({}),
              ])
            },
          })
        : null

  // Área da cena para localizar as ocorrências ao vivo (B-18/B-19): a mesma no Player e na lista;
  // os bairros limítrofes vêm do histórico localizado, só com armazenamento.
  // A propensão de cada trecho (dias com alagamento em 5 anos, B-20) sai da mesma base histórica.
  const occurrenceScopes = new SceneOccurrenceScopeBuilder({
    pointNeighborhoods: storage
      ? new PointNeighborhoodCache(new SqliteCgeOccurrenceLocationRepository(storage)).lookup
      : undefined,
    segmentFloodDays: storage
      ? new SegmentFloodDaysProvider(
          sqliteFloodHistoryDatasetLoader({
            history: new SqliteCgeHistoryRepository(storage),
            locations: new SqliteCgeOccurrenceLocationRepository(storage),
            sigrc: new SqliteSigrcOccurrenceRepository(storage),
          }),
        )
      : undefined,
  })

  const listRegionsService = new ListRegionsService(regionRepository)
  const getSourcesStatusService = new GetSourcesStatusService(cache)
  const getLocationAlertService = new GetLocationAlertService({
    regionRepository,
    forecastProvider,
    officialAlertsProvider,
    floodingMonitorProvider,
    cache,
    enableSimulationParams,
    evidenceStability,
    cityEvidence: evidenceRoutine ?? undefined,
    pointHistoricalWeight: historicalWeights
      ? (lat, lon) => historicalWeights.pointWeight(lat, lon)
      : undefined,
    // by-coordinates (B-45): a coordenada a até 30 m de um ponto preparado usa os trechos dele.
    preparedPointScope: historicalWeights
      ? async (lat, lon, date) => {
          const pointId = await historicalWeights.nearestPreparedPointId(lat, lon)
          const asset = pointId ? await oohAssetRepository.findById(pointId) : null
          return asset?.preparation ? occurrenceScopes.build(asset, date) : null
        }
      : undefined,
  })
  const getCityOverviewService = new GetCityOverviewService(
    regionRepository,
    getLocationAlertService,
  )
  const listPlayerAssetsService = new ListPlayerAssetsService(
    oohAssetRepository,
    getLocationAlertService,
    pointRepository ?? undefined,
    occurrenceScopes,
  )
  const searchAddressService = new SearchAddressService({
    geocodingProvider,
    cache,
  })
  const preparePointService =
    dependencies.preparePointService ??
    new PreparePointService({ roadGeometryProvider, floodCellsProvider })
  // Base histórica (B-15): só existe com a camada de armazenamento.
  const getFloodingHistoryService = new GetFloodingHistoryService({
    floodHistoryRepository: storage ? new SqliteFloodHistoryRepository(storage) : null,
    oohAssetRepository,
    historicalWeightRepository: storage ? new SqliteHistoricalWeightRepository(storage) : null,
  })
  const getPlayerSceneService = new GetPlayerSceneService({
    oohAssetRepository,
    getLocationAlertService,
    roadGeometryProvider,
    floodSusceptibilityProvider,
    preparePointService,
    cache,
    occurrenceScopes,
  })

  // Monitoramento contínuo dos pontos salvos (B-39): só com armazenamento, chamado a cada ciclo da
  // rotina de evidências; cada ponto passa pelo mesmo serviço da cena (preparação guardada).
  const monitoringRepository = storage ? new SqlitePointMonitoringRepository(storage) : null
  const pointMonitoring =
    monitoringRepository && env.MONITORING_ENABLED
      ? new PointMonitoringRoutine({
          repository: monitoringRepository,
          listPoints: () => oohAssetRepository.listAll(),
          evaluatePoint: async (pointId) =>
            summarizePointScene(await getPlayerSceneService.execute({ assetId: pointId })),
          intervalSeconds: env.MONITORING_INTERVAL_SECONDS,
        })
      : null

  const listRegionsController = new ListRegionsController(listRegionsService)
  const getSourcesStatusController = new GetSourcesStatusController(getSourcesStatusService)
  const getRegionAlertController = new GetRegionAlertController(getLocationAlertService)
  const getCityOverviewController = new GetCityOverviewController(getCityOverviewService)
  const getCoordinatesAlertController = new GetCoordinatesAlertController(getLocationAlertService)
  const listPlayerAssetsController = new ListPlayerAssetsController(listPlayerAssetsService)
  const searchAddressController = new SearchAddressController(searchAddressService)
  const getPlayerSceneController = new GetPlayerSceneController(getPlayerSceneService)
  const getFloodingHistoryController = new GetFloodingHistoryController(getFloodingHistoryService)
  const pointServiceDeps = pointRepository
    ? {
        pointRepository,
        preparePointService,
        cache,
        sourcesProvider: roadGeometryProvider.providerName,
        sourcesTtlSeconds: env.CACHE_TTL_OVERPASS_SECONDS,
      }
    : null
  const pointControllers =
    pointServiceDeps && monitoringRepository
      ? {
          save: new SavePointController(new SavePointService(pointServiceDeps)),
          update: new UpdatePointController(new UpdateScreenPointService(pointServiceDeps)),
          archive: new ArchivePointController(
            new ArchiveScreenPointService(pointServiceDeps.pointRepository),
          ),
          timeline: new GetPointTimelineController(
            new GetPointTimelineService({
              pointRepository: pointServiceDeps.pointRepository,
              monitoringRepository,
              intervalSeconds: env.MONITORING_INTERVAL_SECONDS,
            }),
          ),
        }
      : undefined

  const app = fastify({ loggerInstance: logger }).withTypeProvider<ZodTypeProvider>()

  app.setValidatorCompiler(validatorCompiler)
  app.setSerializerCompiler(serializerCompiler)
  app.setErrorHandler(errorHandler)
  app.setNotFoundHandler((request, reply) => {
    return reply
      .status(404)
      .send(errorResponse(`Rota ${request.method} ${request.url} não encontrada`))
  })

  await app.register(cors, {
    origin: parseCorsOrigin(env.CORS_ORIGIN),
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  })

  await app.register(rateLimit, {
    global: true,
    max: env.RATE_LIMIT_MAX,
    timeWindow: '1 minute',
    errorResponseBuilder: (_request, context) => ({
      statusCode: context.statusCode,
      success: false,
      message: `Muitas requisições. Tente novamente em ${context.after}.`,
      data: null,
    }),
  })

  await app.register(swagger, {
    openapi: {
      info: {
        title: 'OOH Alerta Alagamentos API',
        description:
          'API REST (JSON) e Feeds XML/RSS 2.0 para monitoramento de chuvas intensas e risco de alagamentos em mídia DOOH.',
        version: '0.2.0',
      },
      tags: [
        { name: 'Infra', description: 'Diagnóstico, saúde da aplicação e status das fontes' },
        { name: 'Regiões', description: 'Catálogo de regiões monitoradas' },
        { name: 'Alertas', description: 'Decisões dinâmicas de chuva e alagamentos (JSON)' },
        { name: 'Feeds OOH', description: 'Feeds XML / RSS 2.0 para players DOOH' },
        {
          name: 'Player DOOH',
          description: 'Catálogo de ativos OOH, geocodificação e cenas geoespaciais do Player DOOH',
        },
        {
          name: 'Histórico',
          description: 'Base histórica de alagamentos por trecho (CGE e Defesa Civil/SIGRC, uso interno)',
        },
      ],
    },
    transform: jsonSchemaTransform,
  })
  await app.register(swaggerUi, { routePrefix: '/docs' })

  if (ownedStorage) {
    app.addHook('onClose', async () => {
      ownedStorage.close()
    })
  }

  if (evidenceRoutine) {
    app.addHook('onReady', async () => {
      evidenceRoutine.start()
    })
    app.addHook('onClose', async () => {
      evidenceRoutine.stop()
    })
  }

  await app.register(healthRoutes, {
    prefix: API_PREFIX,
    getSourcesStatusController,
    enableSimulationParams,
  })
  await app.register(regionRoutes, {
    prefix: API_PREFIX,
    listRegionsController,
  })
  await app.register(alertRoutes, {
    prefix: API_PREFIX,
    getRegionAlertController,
    getCityOverviewController,
    getCoordinatesAlertController,
  })
  await app.register(playerRoutes, {
    prefix: API_PREFIX,
    listPlayerAssetsController,
    searchAddressController,
    getPlayerSceneController,
    pointControllers,
  })
  await app.register(historyRoutes, {
    prefix: API_PREFIX,
    getFloodingHistoryController,
  })

  return app
}
