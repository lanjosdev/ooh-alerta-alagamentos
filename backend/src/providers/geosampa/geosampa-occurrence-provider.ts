import { z } from 'zod'
import type { SigrcLayer, SigrcOccurrence } from '../../repositories/sigrc-occurrence-repository.js'

const DEFAULT_GEOSAMPA_WFS_URL = 'https://wfs.geosampa.prefeitura.sp.gov.br/geoserver/geoportal/wfs'
const DEFAULT_TIMEOUT_MS = 30_000
const DEFAULT_PAGE_SIZE = 1_000
const MAX_PAGES = 50

const nullableStringSchema = z
  .union([z.string(), z.number()])
  .nullable()
  .optional()
  .transform((value) => (value === null || value === undefined ? null : String(value)))

const occurrencePropertiesSchema = z
  .object({
    cd_identificador: z.union([z.string(), z.number()]).transform((value) => String(value)),
    dt_ocorrencia: nullableStringSchema,
    dc_tipo_ocorrencia: nullableStringSchema,
    nm_subprefeitura: nullableStringSchema,
    nm_distrito: nullableStringSchema,
    dt_carga: nullableStringSchema,
    sg_fonte_original: nullableStringSchema,
  })
  .passthrough()

const pointGeometrySchema = z.object({
  type: z.literal('Point'),
  coordinates: z.tuple([z.number(), z.number()]).rest(z.number()),
})

const occurrenceFeatureSchema = z.object({
  type: z.literal('Feature'),
  geometry: pointGeometrySchema.nullable(),
  properties: occurrencePropertiesSchema,
})

const occurrenceCollectionSchema = z.object({
  type: z.literal('FeatureCollection'),
  features: z.array(occurrenceFeatureSchema),
  numberMatched: z.union([z.number(), z.literal('unknown')]).optional(),
  numberReturned: z.number().optional(),
})

export interface GeoSampaOccurrenceLayerSnapshot {
  layer: SigrcLayer
  numberMatched: number | null
  occurrences: SigrcOccurrence[]
}

export interface GeoSampaOccurrenceProviderOptions {
  fetchFn?: typeof fetch
  baseUrl?: string
  timeoutMs?: number
  pageSize?: number
}

export function buildGeoSampaOccurrenceUrl(
  baseUrl: string,
  layer: SigrcLayer,
  startIndex: number,
  pageSize: number,
): string {
  const url = new URL(baseUrl)
  url.searchParams.set('service', 'WFS')
  url.searchParams.set('version', '2.0.0')
  url.searchParams.set('request', 'GetFeature')
  url.searchParams.set('typeNames', `geoportal:${layer}`)
  url.searchParams.set('outputFormat', 'application/json')
  // Em JSON, o GeoServer devolve EPSG:4326 na ordem (lon, lat).
  url.searchParams.set('srsName', 'EPSG:4326')
  url.searchParams.set('count', String(pageSize))
  url.searchParams.set('startIndex', String(startIndex))
  return url.toString()
}

/**
 * Lê por inteiro as camadas de ocorrências da Defesa Civil (origem SIGRC) publicadas no GeoSampa WFS
 * (`risco_ocorrencia_alagamento` e `risco_ocorrencia_inundacao`), paginando quando necessário.
 */
export class GeoSampaOccurrenceProvider {
  readonly providerName = 'geosampa-sigrc'

  private readonly fetchFn: typeof fetch
  private readonly baseUrl: string
  private readonly timeoutMs: number
  private readonly pageSize: number

  constructor(options: GeoSampaOccurrenceProviderOptions = {}) {
    this.fetchFn = options.fetchFn ?? fetch
    this.baseUrl = options.baseUrl ?? DEFAULT_GEOSAMPA_WFS_URL
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    this.pageSize = options.pageSize ?? DEFAULT_PAGE_SIZE
  }

  async fetchLayer(layer: SigrcLayer): Promise<GeoSampaOccurrenceLayerSnapshot> {
    const occurrences: SigrcOccurrence[] = []
    let numberMatched: number | null = null

    for (let page = 0; page < MAX_PAGES; page += 1) {
      const url = buildGeoSampaOccurrenceUrl(this.baseUrl, layer, page * this.pageSize, this.pageSize)
      const response = await this.fetchFn(url, { signal: AbortSignal.timeout(this.timeoutMs) })
      if (!response.ok) {
        throw new Error(`GeoSampa WFS (${layer}) respondeu HTTP ${response.status}`)
      }

      const rawJson: unknown = await response.json()
      const collection = occurrenceCollectionSchema.parse(rawJson)
      if (typeof collection.numberMatched === 'number') {
        numberMatched = collection.numberMatched
      }

      for (const feature of collection.features) {
        const properties = feature.properties
        occurrences.push({
          layer,
          id: properties.cd_identificador,
          occurrenceDate: properties.dt_ocorrencia,
          occurrenceType: properties.dc_tipo_ocorrencia,
          subprefecture: properties.nm_subprefeitura,
          district: properties.nm_distrito,
          loadDate: properties.dt_carga,
          sourceSystem: properties.sg_fonte_original,
          longitude: feature.geometry?.coordinates[0] ?? null,
          latitude: feature.geometry?.coordinates[1] ?? null,
          properties: { ...properties },
        })
      }

      const reachedTotal = numberMatched !== null && occurrences.length >= numberMatched
      if (collection.features.length < this.pageSize || reachedTotal) {
        return { layer, numberMatched, occurrences }
      }
    }

    throw new Error(`GeoSampa WFS (${layer}) excedeu ${MAX_PAGES} páginas de ${this.pageSize} registros`)
  }
}
