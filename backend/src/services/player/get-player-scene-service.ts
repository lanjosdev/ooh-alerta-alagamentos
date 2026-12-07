import { env } from '../../env.js'
import type { CacheLookupResult, MemoryCache } from '../../lib/cache.js'
import { logger } from '../../lib/logger.js'
import {
  DEFAULT_CGE_STATION_MAX_DISTANCE_METERS,
  findNearestCgeStation,
} from '../../providers/cge-sp/cge-sp-stations.js'
import type {
  FloodSusceptibilityPolygon,
  FloodSusceptibilityProvider,
} from '../../providers/flood-susceptibility-provider.js'
import type { RoadGeometryProvider, RoadSegment } from '../../providers/road-geometry-provider.js'
import type {
  OohAsset,
  OohAssetRepository,
  OohPointPreparation,
} from '../../repositories/ooh-asset-repository.js'
import { NotFoundError } from '../../utils/application-error.js'
import type { SimulationMode, SourceExecutionStatus } from '../alerts/alert-types.js'
import type { GetLocationAlertService } from '../alerts/get-location-alert-service.js'
import {
  type TargetCorridorAnchor,
  anchorTargetCorridor,
  markTargetCorridor,
} from '../points/anchor-target-corridor.js'
import {
  type PreparePointService,
  type PreparedPoint,
  loadPointSources,
} from '../points/prepare-point-service.js'
import { SceneOccurrenceScopeBuilder } from '../segments/scene-occurrence-scope.js'
import { buildPlayerEditorial } from './build-player-editorial.js'
import { type RoadSegmentForMatching, matchRoadRisk } from './match-road-risk.js'
import { evaluateSegmentStates } from '../segments/evaluate-segment-states.js'
import type { PlayerCamera, PlayerSceneData, ScenePreparationSummary } from './player-types.js'

export type GetPlayerSceneInput =
  | {
      assetId: string
      date?: string
      time?: string
      cgeDate?: string
      simulate?: SimulationMode
    }
  | {
      lat: number
      lon: number
      date?: string
      time?: string
      cgeDate?: string
      simulate?: SimulationMode
    }

export interface GetPlayerSceneDependencies {
  oohAssetRepository: OohAssetRepository
  getLocationAlertService: GetLocationAlertService
  roadGeometryProvider: RoadGeometryProvider
  floodSusceptibilityProvider: FloodSusceptibilityProvider
  /** Serviço único de preparação (B-32), usado pelo clique livre. */
  preparePointService: PreparePointService
  cache: MemoryCache
  cacheTtls?: {
    overpassSeconds?: number
    geoSampaSeconds?: number
  }
  overpassCooldownMs?: number
  /**
   * Quanto o clique livre espera a preparação completa antes de responder com as vias da consulta
   * rápida; a preparação continua em segundo plano e entra no próximo refetch.
   */
  clickPreparationWaitMs?: number
  /**
   * Área da cena onde as ocorrências são localizadas (B-18/B-19). Sem valor, usa um construtor sem
   * bairros limítrofes e com o raio abaixo.
   */
  occurrenceScopes?: SceneOccurrenceScopeBuilder
  /** Raio de proximidade (padrão: o provisório da etapa 2); só a calibração no replay o troca. */
  proximityRadiusMeters?: number
  nowFn?: () => number
}

const DEFAULT_OVERPASS_COOLDOWN_MS = 30_000
const DEFAULT_CLICK_PREPARATION_WAIT_MS = 12_000
const CURATED_SNAPSHOT_PROVIDER = 'osm-curated-snapshot'
const PREPARED_POINT_PROVIDER = 'ponto-preparado'
const SUSCEPTIBILITY_SNAPSHOT_PROVIDER = 'geosampa-snapshot'

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function roundCoord(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000
}

/**
 * Clique livre como ponto para localizar as ocorrências: mesma forma do ponto salvo (vias e
 * preparação), com a zona da estação CGE mais próxima. Sem preparação, o índice fica vazio e as
 * ocorrências casam só pelo nome das vias a até o raio (aproximadas).
 */
function clickSceneAsset(lat: number, lon: number, sceneRoads: SceneRoads): OohAsset {
  return {
    id: `clique:${lat.toFixed(5)},${lon.toFixed(5)}`,
    name: '',
    corridorName: sceneRoads.corridorName ?? '',
    neighborhood: '',
    zone: findNearestCgeStation(lat, lon, DEFAULT_CGE_STATION_MAX_DISTANCE_METERS)?.zone ?? '',
    latitude: lat,
    longitude: lon,
    camera: sceneRoads.camera ?? buildCoordinatesCamera(lat, lon, sceneRoads.roads),
    aliases: [],
    roads: sceneRoads.roads,
    ...(sceneRoads.preparation ? { preparation: sceneRoads.preparation } : {}),
  }
}

function buildCoordinatesCamera(
  lat: number,
  lon: number,
  segments: readonly RoadSegmentForMatching[],
): PlayerCamera {
  let minLon = Number.POSITIVE_INFINITY
  let minLat = Number.POSITIVE_INFINITY
  let maxLon = Number.NEGATIVE_INFINITY
  let maxLat = Number.NEGATIVE_INFINITY

  for (const segment of segments) {
    for (const [segLon, segLat] of segment.coordinates) {
      if (segLon < minLon) minLon = segLon
      if (segLat < minLat) minLat = segLat
      if (segLon > maxLon) maxLon = segLon
      if (segLat > maxLat) maxLat = segLat
    }
  }

  const bounds: [[number, number], [number, number]] = Number.isFinite(minLon)
    ? [
        [roundCoord(minLon), roundCoord(minLat)],
        [roundCoord(maxLon), roundCoord(maxLat)],
      ]
    : [
        [roundCoord(lon - 0.0045), roundCoord(lat - 0.0045)],
        [roundCoord(lon + 0.0045), roundCoord(lat + 0.0045)],
      ]

  return {
    center: [roundCoord(lon), roundCoord(lat)],
    zoom: 15.2,
    bearing: 0,
    bounds,
  }
}

/** Status de fonte da suscetibilidade guardada na preparação do ponto. */
function susceptibilitySourceStatus(preparation: OohPointPreparation): SourceExecutionStatus {
  const { status, fetchedAt } = preparation.sources.susceptibility
  const base = {
    provider: SUSCEPTIBILITY_SNAPSHOT_PROVIDER,
    cached: true,
    stale: false,
    fetchedAt,
  }
  switch (status) {
    case 'completo':
      return { ...base, status: 'ok', error: null }
    case 'parcial':
      return { ...base, status: 'ok', error: 'Manchas GeoSampa lidas parcialmente na preparação' }
    case 'erro':
      return { ...base, status: 'error', error: 'Manchas GeoSampa indisponíveis na preparação' }
    case 'fora_da_capital':
      return { ...base, status: 'skipped', fetchedAt: null, error: null }
  }
}

function preparationSummary(
  status: ScenePreparationSummary['status'],
  preparation: OohPointPreparation | undefined,
  evaluatedSegmentsCount: number,
): ScenePreparationSummary {
  return {
    status,
    frameRings: preparation?.frameRings ?? null,
    evaluatedAreaRings: preparation?.evaluatedAreaRings ?? null,
    targetCorridor: preparation?.targetCorridor ?? null,
    evaluatedSegmentsCount,
    preparedAt: preparation?.preparedAt ?? null,
  }
}

interface SceneRoads {
  roads: RoadSegmentForMatching[]
  camera: PlayerCamera | null
  preparation?: OohPointPreparation
  preparationStatus: ScenePreparationSummary['status']
  roadGeometry: SourceExecutionStatus
  /** Suscetibilidade já resolvida pela preparação; sem valor, consulta as manchas ao vivo (dados antigos). */
  susceptibility?: SourceExecutionStatus
  corridorName?: string | null
}

function preparedPointToSceneRoads(prepared: PreparedPoint, cached: boolean): SceneRoads {
  return {
    roads: prepared.roads,
    camera: prepared.camera,
    preparation: prepared.preparation,
    preparationStatus: 'pronta',
    roadGeometry: {
      provider: PREPARED_POINT_PROVIDER,
      status: 'ok',
      cached,
      stale: false,
      fetchedAt: prepared.preparation.sources.roads.fetchedAt,
      error: null,
    },
    susceptibility: susceptibilitySourceStatus(prepared.preparation),
    corridorName: prepared.preparation.targetCorridor.corridorName,
  }
}

export class GetPlayerSceneService {
  private readonly overpassTtlSeconds: number
  private readonly geoSampaTtlSeconds: number
  private readonly overpassCooldownMs: number
  private readonly clickPreparationWaitMs: number
  private readonly nowFn: () => number
  private readonly occurrenceScopes: SceneOccurrenceScopeBuilder
  private overpassCooldownUntilMs = 0
  private lastOverpassError: string | null = null
  private preparationCooldownUntilMs = 0

  constructor(private readonly deps: GetPlayerSceneDependencies) {
    this.overpassTtlSeconds =
      deps.cacheTtls?.overpassSeconds ?? env.CACHE_TTL_OVERPASS_SECONDS
    this.geoSampaTtlSeconds =
      deps.cacheTtls?.geoSampaSeconds ?? env.CACHE_TTL_GEOSAMPA_SECONDS
    this.overpassCooldownMs = deps.overpassCooldownMs ?? DEFAULT_OVERPASS_COOLDOWN_MS
    this.clickPreparationWaitMs = deps.clickPreparationWaitMs ?? DEFAULT_CLICK_PREPARATION_WAIT_MS
    this.nowFn = deps.nowFn ?? (() => Date.now())
    this.occurrenceScopes =
      deps.occurrenceScopes ??
      new SceneOccurrenceScopeBuilder({ proximityRadiusMeters: deps.proximityRadiusMeters })
  }

  async execute(input: GetPlayerSceneInput): Promise<PlayerSceneData> {
    this.deps.getLocationAlertService.validateInput({
      date: input.date,
      time: input.time,
      cgeDate: input.cgeDate,
      simulate: input.simulate,
    })

    let curatedAsset: OohAsset | null = null
    let targetLat: number
    let targetLon: number
    let targetKind: 'asset' | 'coordinates'

    if ('assetId' in input) {
      curatedAsset = await this.deps.oohAssetRepository.findById(input.assetId)
      if (!curatedAsset) {
        throw new NotFoundError(`Ativo OOH '${input.assetId}' não encontrado`)
      }
      targetLat = curatedAsset.latitude
      targetLon = curatedAsset.longitude
      targetKind = 'asset'
    } else {
      targetLat = input.lat
      targetLon = input.lon
      targetKind = 'coordinates'
    }

    const roadsPromise: Promise<SceneRoads> = curatedAsset
      ? Promise.resolve(this.assetSceneRoads(curatedAsset))
      : this.resolveClickRoads(targetLat, targetLon)

    // Ocorrências localizadas nos trechos da cena (B-18/B-19) e histórico de cada trecho (B-20):
    // ponto salvo e clique preparado usam a mesma área.
    const occurrenceScopePromise = roadsPromise.then((result) =>
      this.occurrenceScopes.build(
        curatedAsset ?? clickSceneAsset(targetLat, targetLon, result),
        input.date,
      ),
    )

    const decisionPromise = this.deps.getLocationAlertService.execute({
      mode: 'coordinates',
      lat: targetLat,
      lon: targetLon,
      date: input.date,
      time: input.time,
      cgeDate: input.cgeDate,
      simulate: input.simulate,
      scene: { occurrenceScope: occurrenceScopePromise },
    })

    const isCapitalSpTarget =
      curatedAsset !== null ||
      findNearestCgeStation(targetLat, targetLon, DEFAULT_CGE_STATION_MAX_DISTANCE_METERS) !==
        null

    // Pontos preparados já trazem a suscetibilidade por trecho; as manchas ao vivo (com o limite de
    // 500 polígonos, V-08) ficam só para dados sem preparação.
    const geoSampaPromise = roadsPromise.then(async (result): Promise<{
      zones: FloodSusceptibilityPolygon[]
      status: SourceExecutionStatus | null
    }> => {
      if (result.susceptibility) {
        return { zones: [], status: null }
      }
      if (!isCapitalSpTarget) {
        return {
          zones: [],
          status: {
            provider: this.deps.floodSusceptibilityProvider.providerName,
            status: 'skipped',
            cached: false,
            stale: false,
            fetchedAt: null,
            error: null,
          },
        }
      }
      return this.fetchGeoSampaZones(targetLat, targetLon)
    })

    const [decision, roadsResult, geoSampaResult, occurrenceScope] = await Promise.all([
      decisionPromise,
      roadsPromise,
      geoSampaPromise,
      occurrenceScopePromise,
    ])

    const camera =
      roadsResult.camera ?? buildCoordinatesCamera(targetLat, targetLon, roadsResult.roads)

    // Estado de cada trecho (B-20): a mancha vermelha só nas ocorrências posicionadas no trecho
    // (B-18) e o risco pelo modelo sobre trecho suscetível ou crônico, com a propensão ao lado.
    const roads = evaluateSegmentStates({
      roads: matchRoadRisk({
        roads: roadsResult.roads,
        locatedPoints: decision.flooding.locatedPoints,
        geoSampaZones: geoSampaResult.zones,
      }),
      signals: decision.signals,
      segmentFloodDays: occurrenceScope.segmentFloodDays ?? new Map(),
      probableSegmentIds: new Set(decision.flooding.probableSegments.map((segment) => segment.segmentId)),
    })

    const floodSusceptibility = roadsResult.susceptibility ?? geoSampaResult.status
    const sources = {
      forecast: decision.sources.forecast,
      officialAlerts: decision.sources.officialAlerts,
      floodingMonitor: decision.sources.floodingMonitor,
      roadGeometry: roadsResult.roadGeometry,
      floodSusceptibility: floodSusceptibility ?? {
        provider: SUSCEPTIBILITY_SNAPSHOT_PROVIDER,
        status: 'skipped' as const,
        cached: false,
        stale: false,
        fetchedAt: null,
        error: null,
      },
    }

    // Em ponto preparado, conta os trechos em mancha modelada; em dados antigos, as manchas ao vivo.
    const geoSampaZonesCount = roadsResult.susceptibility
      ? roadsResult.roads.filter((road) => road.susceptibility).length
      : geoSampaResult.zones.length

    // Clique livre: o título usa a mesma via alvo que acende as pistas (B-08); sem via com nome a
    // até 150 m, cai no nome da região.
    const corridorNameOverride = curatedAsset?.corridorName ?? roadsResult.corridorName ?? undefined

    const editorial = buildPlayerEditorial({
      decision,
      corridorNameOverride,
      hasGeoSampaData: geoSampaZonesCount > 0,
      roadDataUnavailable:
        roadsResult.roads.length === 0 && roadsResult.roadGeometry.status === 'error',
      sources,
    })

    return {
      evaluatedAt: decision.evaluatedAt,
      assetId: curatedAsset?.id ?? null,
      targetKind,
      decision,
      editorial,
      camera,
      roads,
      geoSampaZonesCount,
      preparation: preparationSummary(
        roadsResult.preparationStatus,
        roadsResult.preparation,
        roadsResult.preparation ? roadsResult.roads.length : 0,
      ),
      sources,
    }
  }

  /** Ponto do catálogo: a parte fixa guardada (preparação B-32) ou, sem ela, as vias curadas. */
  private assetSceneRoads(asset: OohAsset): SceneRoads {
    if (asset.preparation) {
      return {
        roads: asset.roads,
        camera: asset.camera,
        preparation: asset.preparation,
        preparationStatus: 'pronta',
        roadGeometry: {
          provider: PREPARED_POINT_PROVIDER,
          status: 'ok',
          cached: true,
          stale: false,
          fetchedAt: asset.preparation.sources.roads.fetchedAt,
          error: null,
        },
        susceptibility: susceptibilitySourceStatus(asset.preparation),
      }
    }
    return {
      roads: asset.roads,
      camera: asset.camera,
      preparationStatus: 'indisponivel',
      roadGeometry: {
        provider: CURATED_SNAPSHOT_PROVIDER,
        status: 'ok',
        cached: true,
        stale: false,
        fetchedAt: null,
        error: null,
      },
    }
  }

  /**
   * Clique livre (docs/09 §4.1): mesmo serviço de preparação dos pontos salvos. A preparação completa
   * fica em cache; enquanto não termina (Overpass da área avaliada leva dezenas de segundos), a cena
   * sai com as vias da consulta rápida e `preparation.status = em_andamento`.
   */
  private async resolveClickRoads(lat: number, lon: number): Promise<SceneRoads> {
    const preparation = this.preparePointForClick(lat, lon)
    if (preparation) {
      const settled = await Promise.race([
        preparation.then(
          (lookup) => ({ kind: 'ready' as const, lookup }),
          (error: unknown) => ({ kind: 'failed' as const, error }),
        ),
        new Promise<{ kind: 'waiting' }>((resolve) => {
          setTimeout(() => resolve({ kind: 'waiting' }), this.clickPreparationWaitMs).unref?.()
        }),
      ])
      if (settled.kind === 'ready') {
        return preparedPointToSceneRoads(settled.lookup.value, settled.lookup.cached)
      }
      const quick = await this.fetchOverpassRoads(lat, lon)
      return {
        ...quick,
        preparationStatus: settled.kind === 'waiting' ? 'em_andamento' : 'indisponivel',
      }
    }
    return { ...(await this.fetchOverpassRoads(lat, lon)), preparationStatus: 'indisponivel' }
  }

  /** Dispara (ou reaproveita) a preparação do clique; `null` durante o cooldown após falha. */
  private preparePointForClick(
    lat: number,
    lon: number,
  ): Promise<CacheLookupResult<PreparedPoint>> | null {
    if (this.nowFn() < this.preparationCooldownUntilMs) {
      return null
    }
    const { cache, preparePointService, roadGeometryProvider } = this.deps
    const provider = roadGeometryProvider.providerName
    const promise = cache.getOrFetch<PreparedPoint>({
      provider,
      key: `prepared:${lat.toFixed(5)}:${lon.toFixed(5)}`,
      ttlSeconds: this.overpassTtlSeconds,
      fetcher: async () => {
        const sources = await loadPointSources(
          preparePointService,
          { cache, provider, ttlSeconds: this.overpassTtlSeconds },
          lat,
          lon,
        )
        return preparePointService.build({ lat, lon }, sources)
      },
    })
    // A preparação segue em segundo plano mesmo se a cena responder antes; falhas abrem o cooldown.
    promise.catch((error: unknown) => {
      this.preparationCooldownUntilMs = this.nowFn() + this.overpassCooldownMs
      logger.warn({ err: error, lat, lon }, 'Falha ao preparar o ponto do clique livre')
    })
    return promise
  }

  private async fetchOverpassRoads(
    lat: number,
    lon: number,
  ): Promise<Omit<SceneRoads, 'preparationStatus'> & { anchor: TargetCorridorAnchor }> {
    const { roadGeometryProvider, cache } = this.deps
    try {
      const lookup: CacheLookupResult<RoadSegment[]> = await cache.getOrFetch({
        provider: roadGeometryProvider.providerName,
        key: `overpass:${lat.toFixed(3)}:${lon.toFixed(3)}`,
        ttlSeconds: this.overpassTtlSeconds,
        fetcher: async () => {
          if (this.nowFn() < this.overpassCooldownUntilMs) {
            throw new Error(
              `Overpass em cooldown após falha recente: ${this.lastOverpassError ?? 'indisponível'}`,
            )
          }

          try {
            const segments = await roadGeometryProvider.getNearbyRoads(lat, lon)
            this.overpassCooldownUntilMs = 0
            this.lastOverpassError = null
            return segments
          } catch (error) {
            this.overpassCooldownUntilMs = this.nowFn() + this.overpassCooldownMs
            this.lastOverpassError = toErrorMessage(error)
            throw error
          }
        },
      })

      const anchor = anchorTargetCorridor(lookup.value, lat, lon)
      return {
        roads: markTargetCorridor(lookup.value, anchor),
        camera: null,
        anchor,
        corridorName: anchor.corridorName,
        roadGeometry: {
          provider: roadGeometryProvider.providerName,
          status: lookup.stale ? 'stale' : 'ok',
          cached: lookup.cached,
          stale: lookup.stale,
          fetchedAt: lookup.fetchedAt,
          error: null,
        },
      }
    } catch (error) {
      logger.warn({ err: error, lat, lon }, 'Falha ao buscar geometria viária via Overpass')
      const anchor = anchorTargetCorridor([], lat, lon)
      return {
        roads: [],
        camera: null,
        anchor,
        corridorName: anchor.corridorName,
        roadGeometry: {
          provider: roadGeometryProvider.providerName,
          status: 'error',
          cached: false,
          stale: false,
          fetchedAt: null,
          error: toErrorMessage(error),
        },
      }
    }
  }

  private async fetchGeoSampaZones(
    lat: number,
    lon: number,
  ): Promise<{ zones: FloodSusceptibilityPolygon[]; status: SourceExecutionStatus }> {
    const { floodSusceptibilityProvider, cache } = this.deps
    try {
      const lookup: CacheLookupResult<FloodSusceptibilityPolygon[]> = await cache.getOrFetch({
        provider: floodSusceptibilityProvider.providerName,
        key: `geosampa:${lat.toFixed(3)}:${lon.toFixed(3)}`,
        ttlSeconds: this.geoSampaTtlSeconds,
        fetcher: () => floodSusceptibilityProvider.getFloodZones(lat, lon),
      })

      return {
        zones: lookup.value,
        status: {
          provider: floodSusceptibilityProvider.providerName,
          status: lookup.stale ? 'stale' : 'ok',
          cached: lookup.cached,
          stale: lookup.stale,
          fetchedAt: lookup.fetchedAt,
          error: null,
        },
      }
    } catch (error) {
      logger.warn({ err: error, lat, lon }, 'Falha ao buscar manchas GeoSampa WFS')
      return {
        zones: [],
        status: {
          provider: floodSusceptibilityProvider.providerName,
          status: 'error',
          cached: false,
          stale: false,
          fetchedAt: null,
          error: toErrorMessage(error),
        },
      }
    }
  }
}
