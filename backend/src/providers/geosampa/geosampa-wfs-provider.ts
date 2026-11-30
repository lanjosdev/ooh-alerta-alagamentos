import { z } from 'zod'
import { logger } from '../../lib/logger.js'
import type {
  FloodCellsResult,
  FloodReturnPeriodYears,
  FloodSusceptibilityPolygon,
  FloodSusceptibilityProvider,
  GeoBoundingBox,
} from '../flood-susceptibility-provider.js'

const DEFAULT_GEOSAMPA_WFS_URL = 'https://wfs.geosampa.prefeitura.sp.gov.br/geoserver/geoportal/wfs'
const PRIMARY_LAYER_NAME = 'geoportal:mancha_inundacao_25'
const FALLBACK_LAYER_NAME = 'geoportal:area_inundavel'
const DEFAULT_RADIUS_METERS = 500
const DEFAULT_TIMEOUT_MS = 5_000
const METERS_PER_DEGREE_LAT = 111_320

/** Camadas das manchas modeladas por período de retorno (V-02, docs/07 §4.1). */
export const FLOOD_CELL_LAYER_BY_RETURN_PERIOD: Readonly<Record<FloodReturnPeriodYears, string>> = {
  5: 'geoportal:mancha_inundacao_5',
  25: 'geoportal:mancha_inundacao_25',
  100: 'geoportal:mancha_inundacao_100',
}

/** Nome da coluna de geometria nas manchas (necessário no `propertyName`). */
const CELL_GEOMETRY_PROPERTY = 'ge_poligono'
const CELL_DEPTH_PROPERTY = 'qt_profundidade_maxima'

const DEFAULT_CELLS_PAGE_SIZE = 1_000
const DEFAULT_CELLS_PAGE_TIMEOUT_MS = 30_000
const DEFAULT_CELLS_BUDGET_MS = 90_000
const DEFAULT_CELLS_CONCURRENCY = 4
const DEFAULT_CELLS_RETRIES = 1
const DEFAULT_CELLS_RETRY_DELAY_MS = 1_000
const MAX_CELL_PAGES = 200

const positionSchema = z.tuple([z.number(), z.number()])
const ringSchema = z.array(positionSchema).min(3)

const polygonGeometrySchema = z.object({
  type: z.literal('Polygon'),
  coordinates: z.array(ringSchema).min(1),
})

const multiPolygonGeometrySchema = z.object({
  type: z.literal('MultiPolygon'),
  coordinates: z.array(z.array(ringSchema).min(1)).min(1),
})

const wfsFeatureSchema = z.object({
  id: z.union([z.string(), z.number()]).optional(),
  type: z.literal('Feature'),
  geometry: z.union([polygonGeometrySchema, multiPolygonGeometrySchema]).nullable(),
})

const wfsFeatureCollectionSchema = z.object({
  type: z.literal('FeatureCollection'),
  features: z.array(wfsFeatureSchema),
})

const depthSchema = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((value) => {
    if (value === null || value === undefined || value === '') {
      return null
    }
    const parsed = typeof value === 'number' ? value : Number(value)
    return Number.isFinite(parsed) ? parsed : null
  })

const cellFeatureSchema = wfsFeatureSchema.extend({
  properties: z
    .object({ [CELL_DEPTH_PROPERTY]: depthSchema })
    .passthrough()
    .nullable()
    .optional(),
})

const cellCollectionSchema = z.object({
  type: z.literal('FeatureCollection'),
  features: z.array(cellFeatureSchema),
  numberMatched: z.union([z.number(), z.literal('unknown')]).optional(),
})

export interface GeoSampaWfsProviderOptions {
  fetchFn?: typeof fetch
  baseUrl?: string
  timeoutMs?: number
  /** Tamanho de página do `getFloodCells` (padrão 1000). */
  cellsPageSize?: number
  /** Timeout por página do `getFloodCells` (padrão 30 s). */
  cellsPageTimeoutMs?: number
  /** Orçamento total de tempo do `getFloodCells`; ao estourar, devolve `parcial` (padrão 90 s). */
  cellsBudgetMs?: number
  /** Páginas simultâneas depois da primeira (padrão 4). */
  cellsConcurrency?: number
  /** Novas tentativas por página (o WFS às vezes fecha a conexão sob carga; padrão 1). */
  cellsRetries?: number
  /** Espera antes de cada nova tentativa (padrão 1 s). */
  cellsRetryDelayMs?: number
}

function roundCoord(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000
}

/** Retângulo de ±`radiusMeters` em torno do ponto, em graus WGS84. */
export function bboxAroundPoint(lat: number, lon: number, radiusMeters: number): GeoBoundingBox {
  const dLat = radiusMeters / METERS_PER_DEGREE_LAT
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180))
  const dLon = radiusMeters / (METERS_PER_DEGREE_LAT * cosLat)

  return {
    minLat: roundCoord(lat - dLat),
    minLon: roundCoord(lon - dLon),
    maxLat: roundCoord(lat + dLat),
    maxLon: roundCoord(lon + dLon),
  }
}

function formatBboxParam(bbox: GeoBoundingBox): string {
  // WFS 2.0 com URN EPSG:4326: ordem de eixos lat,lon (confirmada no V-08).
  return `${bbox.minLat},${bbox.minLon},${bbox.maxLat},${bbox.maxLon},urn:ogc:def:crs:EPSG::4326`
}

function baseGetFeatureUrl(baseUrl: string, layerName: string, bbox: GeoBoundingBox): URL {
  const url = new URL(baseUrl)
  url.searchParams.set('service', 'WFS')
  url.searchParams.set('version', '2.0.0')
  url.searchParams.set('request', 'GetFeature')
  url.searchParams.set('typeNames', layerName)
  url.searchParams.set('bbox', formatBboxParam(bbox))
  return url
}

export function buildGeoSampaWfsUrl(
  baseUrl: string,
  layerName: string,
  lat: number,
  lon: number,
  radiusMeters: number,
): string {
  const url = baseGetFeatureUrl(baseUrl, layerName, bboxAroundPoint(lat, lon, radiusMeters))
  url.searchParams.set('outputFormat', 'application/json')
  url.searchParams.set('srsName', 'EPSG:4326')
  url.searchParams.set('count', '500')
  return url.toString()
}

/** Página de células de uma mancha, só com geometria e profundidade máxima. */
export function buildGeoSampaFloodCellsUrl(
  baseUrl: string,
  layerName: string,
  bbox: GeoBoundingBox,
  startIndex: number,
  pageSize: number,
): string {
  const url = baseGetFeatureUrl(baseUrl, layerName, bbox)
  url.searchParams.set('outputFormat', 'application/json')
  // Em JSON, o GeoServer devolve EPSG:4326 na ordem (lon, lat).
  url.searchParams.set('srsName', 'EPSG:4326')
  url.searchParams.set('propertyName', `${CELL_GEOMETRY_PROPERTY},${CELL_DEPTH_PROPERTY}`)
  url.searchParams.set('count', String(pageSize))
  url.searchParams.set('startIndex', String(startIndex))
  return url.toString()
}

/** Contagem de células (`resultType=hits`); o GeoServer responde em XML com `numberMatched`. */
export function buildGeoSampaFloodCellsHitsUrl(
  baseUrl: string,
  layerName: string,
  bbox: GeoBoundingBox,
): string {
  const url = baseGetFeatureUrl(baseUrl, layerName, bbox)
  url.searchParams.set('resultType', 'hits')
  return url.toString()
}

function errorMessageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

interface CellsPage {
  numberMatched: number | null
  featureCount: number
  cells: FloodSusceptibilityPolygon[]
}

export class GeoSampaWfsProvider implements FloodSusceptibilityProvider {
  readonly providerName = 'geosampa-wfs'

  private readonly fetchFn: typeof fetch
  private readonly baseUrl: string
  private readonly timeoutMs: number
  private readonly cellsPageSize: number
  private readonly cellsPageTimeoutMs: number
  private readonly cellsBudgetMs: number
  private readonly cellsConcurrency: number
  private readonly cellsRetries: number
  private readonly cellsRetryDelayMs: number

  constructor(options: GeoSampaWfsProviderOptions = {}) {
    this.fetchFn = options.fetchFn ?? fetch
    this.baseUrl = options.baseUrl ?? DEFAULT_GEOSAMPA_WFS_URL
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    this.cellsPageSize = options.cellsPageSize ?? DEFAULT_CELLS_PAGE_SIZE
    this.cellsPageTimeoutMs = options.cellsPageTimeoutMs ?? DEFAULT_CELLS_PAGE_TIMEOUT_MS
    this.cellsBudgetMs = options.cellsBudgetMs ?? DEFAULT_CELLS_BUDGET_MS
    this.cellsConcurrency = Math.max(1, options.cellsConcurrency ?? DEFAULT_CELLS_CONCURRENCY)
    this.cellsRetries = Math.max(0, options.cellsRetries ?? DEFAULT_CELLS_RETRIES)
    this.cellsRetryDelayMs = options.cellsRetryDelayMs ?? DEFAULT_CELLS_RETRY_DELAY_MS
  }

  async getFloodZones(
    lat: number,
    lon: number,
    radiusMeters: number = DEFAULT_RADIUS_METERS,
  ): Promise<FloodSusceptibilityPolygon[]> {
    try {
      return await this.fetchLayer(PRIMARY_LAYER_NAME, lat, lon, radiusMeters)
    } catch (primaryError) {
      logger.warn(
        { err: primaryError, layer: PRIMARY_LAYER_NAME },
        'Falha ao consultar camada primária GeoSampa WFS; tentando fallback',
      )
      return await this.fetchLayer(FALLBACK_LAYER_NAME, lat, lon, radiusMeters)
    }
  }

  /**
   * Lê todas as células de uma mancha modelada (5, 25 ou 100 anos) dentro do bbox, paginando por
   * `startIndex` até `numberMatched` (B-11, V-08). A primeira página vem sozinha (traz o total); as
   * seguintes saem em paralelo com limite de concorrência e dentro de um orçamento de tempo. Nunca
   * lança: falhas viram `status` `parcial` (algumas páginas) ou `erro` (nenhuma página).
   */
  async getFloodCells(
    bbox: GeoBoundingBox,
    returnPeriodYears: FloodReturnPeriodYears,
  ): Promise<FloodCellsResult> {
    const layerName = FLOOD_CELL_LAYER_BY_RETURN_PERIOD[returnPeriodYears]
    const budgetSignal = AbortSignal.timeout(this.cellsBudgetMs)
    const cellsById = new Map<string, FloodSusceptibilityPolygon>()
    let featuresRead = 0
    let pagesFetched = 0
    let pagesFailed = 0
    let lastError: string | null = null

    const result = (status: FloodCellsResult['status'], numberMatched: number | null) => ({
      layerName,
      returnPeriodYears,
      status,
      numberMatched,
      cells: [...cellsById.values()],
      pagesFetched,
      pagesFailed,
      errorMessage: lastError,
    })

    const absorb = (page: CellsPage) => {
      pagesFetched += 1
      featuresRead += page.featureCount
      for (const cell of page.cells) {
        cellsById.set(cell.id, cell)
      }
    }

    let numberMatched: number | null
    try {
      const firstPage = await this.fetchCellsPage(layerName, returnPeriodYears, bbox, 0, budgetSignal)
      absorb(firstPage)
      numberMatched = firstPage.numberMatched
      if (numberMatched === null && firstPage.featureCount < this.cellsPageSize) {
        numberMatched = firstPage.featureCount
      }
    } catch (error) {
      lastError = errorMessageOf(error)
      logger.warn({ err: error, layer: layerName }, 'GeoSampa WFS: falha na primeira página de células')
      return result('erro', null)
    }

    if (numberMatched === null) {
      // Sem total conhecido: segue em sequência até uma página incompleta.
      for (let page = 1; page < MAX_CELL_PAGES; page += 1) {
        if (budgetSignal.aborted) {
          lastError = lastError ?? 'orçamento de tempo esgotado'
          return result('parcial', null)
        }
        try {
          const nextPage = await this.fetchCellsPage(
            layerName,
            returnPeriodYears,
            bbox,
            page * this.cellsPageSize,
            budgetSignal,
          )
          absorb(nextPage)
          if (nextPage.featureCount < this.cellsPageSize) {
            return result('completo', featuresRead)
          }
        } catch (error) {
          pagesFailed += 1
          lastError = errorMessageOf(error)
          return result('parcial', null)
        }
      }
      lastError = `excedeu ${MAX_CELL_PAGES} páginas`
      return result('parcial', null)
    }

    const totalPages = Math.min(MAX_CELL_PAGES, Math.ceil(numberMatched / this.cellsPageSize))
    const pendingStartIndexes: number[] = []
    for (let page = 1; page < totalPages; page += 1) {
      pendingStartIndexes.push(page * this.cellsPageSize)
    }

    const worker = async () => {
      for (;;) {
        const startIndex = pendingStartIndexes.shift()
        if (startIndex === undefined) {
          return
        }
        if (budgetSignal.aborted) {
          pagesFailed += 1
          lastError = 'orçamento de tempo esgotado'
          continue
        }
        try {
          absorb(
            await this.fetchCellsPage(layerName, returnPeriodYears, bbox, startIndex, budgetSignal),
          )
        } catch (error) {
          pagesFailed += 1
          lastError = errorMessageOf(error)
          logger.warn(
            { err: error, layer: layerName, startIndex },
            'GeoSampa WFS: falha numa página de células',
          )
        }
      }
    }

    await Promise.all(
      Array.from({ length: Math.min(this.cellsConcurrency, pendingStartIndexes.length) }, worker),
    )

    const complete = pagesFailed === 0 && featuresRead >= numberMatched
    if (!complete && lastError === null) {
      lastError = `lidas ${featuresRead} de ${numberMatched} células`
    }
    return result(complete ? 'completo' : 'parcial', numberMatched)
  }

  /** Conta as células de uma mancha no bbox sem baixá-las (`resultType=hits`). */
  async countFloodCells(
    bbox: GeoBoundingBox,
    returnPeriodYears: FloodReturnPeriodYears,
  ): Promise<number> {
    const layerName = FLOOD_CELL_LAYER_BY_RETURN_PERIOD[returnPeriodYears]
    const url = buildGeoSampaFloodCellsHitsUrl(this.baseUrl, layerName, bbox)
    const response = await this.fetchFn(url, {
      signal: AbortSignal.timeout(this.cellsPageTimeoutMs),
    })
    if (!response.ok) {
      throw new Error(`GeoSampa WFS (${layerName}) respondeu HTTP ${response.status}`)
    }
    const body = await response.text()
    const match = /numberMatched="(\d+)"/.exec(body)
    if (!match?.[1]) {
      throw new Error(`GeoSampa WFS (${layerName}) não informou numberMatched`)
    }
    return Number(match[1])
  }

  private async fetchCellsPage(
    layerName: string,
    returnPeriodYears: FloodReturnPeriodYears,
    bbox: GeoBoundingBox,
    startIndex: number,
    budgetSignal: AbortSignal,
  ): Promise<CellsPage> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.fetchCellsPageOnce(
          layerName,
          returnPeriodYears,
          bbox,
          startIndex,
          budgetSignal,
        )
      } catch (error) {
        if (attempt >= this.cellsRetries || budgetSignal.aborted) {
          throw error
        }
        await new Promise((resolve) => setTimeout(resolve, this.cellsRetryDelayMs))
      }
    }
  }

  private async fetchCellsPageOnce(
    layerName: string,
    returnPeriodYears: FloodReturnPeriodYears,
    bbox: GeoBoundingBox,
    startIndex: number,
    budgetSignal: AbortSignal,
  ): Promise<CellsPage> {
    const url = buildGeoSampaFloodCellsUrl(
      this.baseUrl,
      layerName,
      bbox,
      startIndex,
      this.cellsPageSize,
    )
    const response = await this.fetchFn(url, {
      signal: AbortSignal.any([AbortSignal.timeout(this.cellsPageTimeoutMs), budgetSignal]),
    })
    if (!response.ok) {
      throw new Error(`GeoSampa WFS (${layerName}) respondeu HTTP ${response.status}`)
    }

    const rawJson: unknown = await response.json()
    const collection = cellCollectionSchema.parse(rawJson)

    const cells: FloodSusceptibilityPolygon[] = []
    collection.features.forEach((feature, index) => {
      if (!feature.geometry) {
        return
      }
      cells.push({
        id: feature.id !== undefined ? String(feature.id) : `${layerName}:${startIndex + index}`,
        layerName,
        geometry: feature.geometry,
        returnPeriodYears,
        maxDepthMeters: feature.properties?.[CELL_DEPTH_PROPERTY] ?? null,
      })
    })

    return {
      numberMatched: typeof collection.numberMatched === 'number' ? collection.numberMatched : null,
      featureCount: collection.features.length,
      cells,
    }
  }

  private async fetchLayer(
    layerName: string,
    lat: number,
    lon: number,
    radiusMeters: number,
  ): Promise<FloodSusceptibilityPolygon[]> {
    const url = buildGeoSampaWfsUrl(this.baseUrl, layerName, lat, lon, radiusMeters)

    const response = await this.fetchFn(url, {
      signal: AbortSignal.timeout(this.timeoutMs),
    })

    if (!response.ok) {
      throw new Error(`GeoSampa WFS (${layerName}) respondeu HTTP ${response.status}`)
    }

    const rawJson: unknown = await response.json()
    const collection = wfsFeatureCollectionSchema.parse(rawJson)
    const isFallback = layerName === FALLBACK_LAYER_NAME

    const zones: FloodSusceptibilityPolygon[] = []
    collection.features.forEach((feature, index) => {
      if (!feature.geometry) {
        return
      }
      zones.push({
        id: feature.id !== undefined ? String(feature.id) : `${layerName}:${index}`,
        layerName,
        geometry: feature.geometry,
        // `area_inundavel` é a mancha de 100 anos do PDMAT3: fallback grosseiro, sem profundidade.
        returnPeriodYears: isFallback ? 100 : 25,
        maxDepthMeters: null,
        ...(isFallback ? { coarse: true } : {}),
      })
    })

    return zones
  }
}
