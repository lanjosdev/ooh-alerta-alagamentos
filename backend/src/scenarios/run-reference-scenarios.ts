import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { MemoryCache } from '../lib/cache.js'
import { formatMinutesAsHm } from '../providers/cge-sp/cge-sp-time-window.js'
import { parseCgeFloodingPointsHtml } from '../providers/cge-sp/cge-sp-parser.js'
import type { FloodSusceptibilityProvider } from '../providers/flood-susceptibility-provider.js'
import type { FloodingMonitorProvider } from '../providers/flooding-monitor-provider.js'
import type { ForecastProvider, HistoricalForecastDay } from '../providers/forecast-provider.js'
import type { OfficialAlertsProvider } from '../providers/official-alerts-provider.js'
import type { RoadGeometryProvider } from '../providers/road-geometry-provider.js'
import { InMemoryOohAssetRepository } from '../repositories/in-memory/in-memory-ooh-asset-repository.js'
import { InMemoryRegionRepository } from '../repositories/in-memory/in-memory-region-repository.js'
import type { OohAsset, OohAssetRepository } from '../repositories/ooh-asset-repository.js'
import { GetLocationAlertService } from '../services/alerts/get-location-alert-service.js'
import { EvidenceStabilityTracker } from '../services/evidence/evidence-stability-tracker.js'
import { PreparePointService } from '../services/points/prepare-point-service.js'
import { GetPlayerSceneService } from '../services/player/get-player-scene-service.js'
import type { PlayerSceneData } from '../services/player/player-types.js'
import {
  CGE_MONITORED_ASSET_IDS,
  PROVISIONAL_SCENARIO_THRESHOLDS,
  type ScenarioThresholds,
} from './provisional-thresholds.js'
import type { ReferenceScenario } from './reference-scenarios.js'
import { readScenarioDayFixture, SCENARIO_FIXTURES_DIR } from './scenario-fixtures.js'
import { PilotRoadIndex } from '../services/history/locate-cge-occurrence.js'
import {
  pointNeighborhoodSnapshotSchema,
  staticPointNeighborhoods,
  type PointNeighborhoodMap,
} from '../services/segments/point-neighborhoods.js'
import { SceneOccurrenceScopeBuilder } from '../services/segments/scene-occurrence-scope.js'
import { findNearbyOccurrences, findPositionedNearbyOccurrences } from './scenario-ground-truth.js'
import {
  computeScenarioAssetMetrics,
  type ScenarioAssetMetrics,
  type ScenarioStep,
} from './scenario-metrics.js'

export interface ScenarioRunResult {
  scenario: ReferenceScenario
  /**
   * Régua da regressão desde a etapa 4 (4A): "Y por posição", ocorrência localizada no trecho a até
   * o raio de proximidade (B-14, docs/11 §8.1).
   */
  metrics: ScenarioAssetMetrics[]
  /**
   * Mesmas cenas medidas com o Y antigo (nome da via a até o raio, na mesma zona do CGE). Só
   * informativo: mostra o que o Y por nome contaria a mais (as ocorrências fora do trecho, D4).
   */
  nameMetrics: ScenarioAssetMetrics[]
}

export interface RunReferenceScenarioOptions {
  thresholds?: ScenarioThresholds
  fixturesDir?: string
  assets?: readonly OohAsset[]
  /**
   * Repositório de onde a cena lê os pontos (ex.: SQLite semeado, B-37). Sem valor, usa o
   * catálogo em memória com `assets`.
   */
  oohAssetRepository?: OohAssetRepository
  /** Recebe a cena completa de cada passo (usado no teste de paridade do seed, B-37). */
  onScene?: (step: { assetId: string; minute: number; scene: PlayerSceneData }) => void
  /**
   * Raio de proximidade (calibração): vale para o motor e para o Y das métricas ao mesmo tempo.
   * Sem valor, usa o provisório do código.
   */
  proximityRadiusMeters?: number
  /**
   * Bairros limítrofes por ponto (DEC-11). Sem valor, lê o snapshot versionado
   * (`__fixtures__/point-cge-neighborhoods.json`, `npm run history:neighborhoods`).
   */
  pointNeighborhoods?: PointNeighborhoodMap
}

export const POINT_NEIGHBORHOODS_SNAPSHOT_FILE = 'point-cge-neighborhoods.json'

/** Snapshot dos bairros limítrofes do replay; sem arquivo, os pontos ficam só com o bairro próprio. */
export function readPointNeighborhoodsSnapshot(fixturesDir: string = SCENARIO_FIXTURES_DIR): PointNeighborhoodMap {
  const file = path.join(fixturesDir, POINT_NEIGHBORHOODS_SNAPSHOT_FILE)
  if (!existsSync(file)) {
    return new Map()
  }
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
  return new Map(Object.entries(pointNeighborhoodSnapshotSchema.parse(parsed).points))
}

function coordinateKey(lat: number, lon: number): string {
  return `${lat.toFixed(6)}:${lon.toFixed(6)}`
}

/**
 * Motor atual alimentado só pelas fixtures do dia (sem rede): CGE do dia, série horária do
 * Open-Meteo por ponto, sem INMET (o replay histórico não usa avisos) e sem estações. As vias e a
 * suscetibilidade vêm da preparação guardada de cada ponto (B-32); o grau não muda o nível da cena.
 * Cada ponto roda com um tracker de estabilidade próprio (B-06 v1), alimentado pelo horário de
 * cada passo, porque o replay percorre o dia em ordem.
 */
function buildReplaySceneService(
  assets: readonly OohAsset[],
  cgeHtml: string,
  forecastsByAssetId: Map<string, HistoricalForecastDay>,
  oohAssetRepository: OohAssetRepository = new InMemoryOohAssetRepository(assets),
  proximityRadiusMeters: number | undefined,
  pointNeighborhoods: PointNeighborhoodMap,
): GetPlayerSceneService {
  const points = parseCgeFloodingPointsHtml(cgeHtml)
  const forecastsByCoordinate = new Map<string, HistoricalForecastDay>()
  for (const asset of assets) {
    const forecast = forecastsByAssetId.get(asset.id)
    if (forecast) {
      forecastsByCoordinate.set(coordinateKey(asset.latitude, asset.longitude), forecast)
    }
  }

  const floodingMonitorProvider: FloodingMonitorProvider = {
    providerName: 'cge-sp',
    getFloodingPoints: async () => points,
    getStationRainfall: async () => null,
  }
  const forecastProvider: ForecastProvider = {
    providerName: 'open-meteo',
    getHourlyForecast: async () => {
      throw new Error('O replay não usa previsão ao vivo')
    },
    getHistoricalHourly: async (lat, lon) => {
      const forecast = forecastsByCoordinate.get(coordinateKey(lat, lon))
      if (!forecast) {
        throw new Error('Série histórica ausente na fixture do cenário')
      }
      return forecast
    },
  }
  const officialAlertsProvider: OfficialAlertsProvider = {
    providerName: 'inmet',
    getActiveAlerts: async () => [],
  }
  const roadGeometryProvider: RoadGeometryProvider = {
    providerName: 'overpass',
    getNearbyRoads: async () => {
      throw new Error('O replay só usa pontos curados (vias do snapshot)')
    },
    getNamedRoadsInBbox: async () => {
      throw new Error('O replay só usa pontos curados (preparação guardada)')
    },
  }
  // Os pontos preparados trazem a suscetibilidade por trecho (snapshot GeoSampa, B-11); o replay
  // não consulta manchas ao vivo.
  const floodSusceptibilityProvider: FloodSusceptibilityProvider = {
    providerName: 'geosampa-wfs',
    getFloodZones: async () => [],
  }
  const preparePointService = new PreparePointService({
    roadGeometryProvider,
    floodCellsProvider: {
      providerName: 'geosampa-wfs',
      getFloodCells: async () => {
        throw new Error('O replay não consulta manchas ao vivo')
      },
    },
  })

  const cache = new MemoryCache()
  const getLocationAlertService = new GetLocationAlertService({
    regionRepository: new InMemoryRegionRepository(),
    forecastProvider,
    officialAlertsProvider,
    floodingMonitorProvider,
    cache,
    enableSimulationParams: false,
    evidenceStability: new EvidenceStabilityTracker(),
    historicalStability: true,
  })

  return new GetPlayerSceneService({
    oohAssetRepository,
    getLocationAlertService,
    roadGeometryProvider,
    floodSusceptibilityProvider,
    preparePointService,
    cache,
    proximityRadiusMeters,
    occurrenceScopes: new SceneOccurrenceScopeBuilder({
      pointNeighborhoods: staticPointNeighborhoods(pointNeighborhoods),
      proximityRadiusMeters,
    }),
  })
}

/** Roda um dia de replay para os pontos curados, passo a passo, e calcula as métricas do docs/11 §8. */
export async function runReferenceScenario(
  scenario: ReferenceScenario,
  options: RunReferenceScenarioOptions = {},
): Promise<ScenarioRunResult> {
  const thresholds = options.thresholds ?? PROVISIONAL_SCENARIO_THRESHOLDS
  const assets =
    options.assets ??
    (await (options.oohAssetRepository ?? new InMemoryOohAssetRepository()).listAll())
  const fixturesDir = options.fixturesDir ?? SCENARIO_FIXTURES_DIR
  const fixture = readScenarioDayFixture(
    scenario.date,
    assets.map((asset) => asset.id),
    fixturesDir,
  )
  const points = parseCgeFloodingPointsHtml(fixture.cgeHtml)
  const roadIndex = new PilotRoadIndex(assets)
  const pointNeighborhoods = options.pointNeighborhoods ?? readPointNeighborhoodsSnapshot(fixturesDir)
  const metrics: ScenarioAssetMetrics[] = []
  const nameMetrics: ScenarioAssetMetrics[] = []

  for (const asset of assets) {
    const sceneService = buildReplaySceneService(
      assets,
      fixture.cgeHtml,
      fixture.forecastsByAssetId,
      options.oohAssetRepository,
      options.proximityRadiusMeters,
      pointNeighborhoods,
    )
    const steps: ScenarioStep[] = []
    for (let minute = 0; minute < 24 * 60; minute += thresholds.stepMinutes) {
      const scene = await sceneService.execute({
        assetId: asset.id,
        date: scenario.date,
        time: formatMinutesAsHm(minute),
      })
      options.onScene?.({ assetId: asset.id, minute, scene })
      steps.push({ minute, severityLevel: scene.decision.severityLevel })
    }

    nameMetrics.push(
      computeScenarioAssetMetrics({
        assetId: asset.id,
        cgeMonitored: CGE_MONITORED_ASSET_IDS.has(asset.id),
        steps,
        occurrences: findNearbyOccurrences(asset, points, options.proximityRadiusMeters),
        thresholds,
      }),
    )
    metrics.push(
      computeScenarioAssetMetrics({
        assetId: asset.id,
        cgeMonitored: CGE_MONITORED_ASSET_IDS.has(asset.id),
        steps,
        occurrences: findPositionedNearbyOccurrences(
          asset,
          points,
          roadIndex,
          options.proximityRadiusMeters,
        ),
        thresholds,
      }),
    )
  }

  return { scenario, metrics, nameMetrics }
}

export async function runReferenceScenarios(
  scenarios: readonly ReferenceScenario[],
  options: RunReferenceScenarioOptions = {},
): Promise<ScenarioRunResult[]> {
  const results: ScenarioRunResult[] = []
  for (const scenario of scenarios) {
    results.push(await runReferenceScenario(scenario, options))
  }
  return results
}
