import { logger } from '../../lib/logger.js'
import type { CgeHistoryOccurrence, CgeHistoryRepository } from '../../repositories/cge-history-repository.js'
import type {
  CgeOccurrenceLocationRepository,
  StoredOccurrenceLocation,
} from '../../repositories/cge-occurrence-location-repository.js'
import type { OohAsset, SegmentSusceptibilityGrade } from '../../repositories/ooh-asset-repository.js'
import type {
  SigrcOccurrenceRepository,
  StoredSigrcOccurrence,
} from '../../repositories/sigrc-occurrence-repository.js'
import { addDaysIso, getSaoPauloTodayIso } from '../../utils/temporal.js'
import { aggregateFloodHistory } from '../history/aggregate-flood-history.js'
import type { PilotRoadIndex } from '../history/locate-cge-occurrence.js'
import { CHRONIC_MIN_FLOOD_DAYS } from '../history/provisional-history-thresholds.js'

/**
 * Propensão estática de um trecho (docs/11 §2.1, B-20): separada do estado do momento.
 * - `chronic`: `true` com ≥ 3 dias com alagamento em 5 anos; `false` com 1 ou 2 dias; `null` sem
 *   registro ou fora da base (C11: falta de registro nunca vira "não crônico confirmado").
 * - `susceptibilityGrade`: grau GeoSampa guardado na preparação (B-21); `null` fora das manchas.
 */
export interface SegmentPropensity {
  chronic: boolean | null
  floodDays5y: number
  susceptibilityGrade: SegmentSusceptibilityGrade | null
}

/** Dias com alagamento em 5 anos por `segmentId` (só os trechos com registro). */
export type SegmentFloodDays = ReadonlyMap<string, number>

export function toSegmentPropensity(
  floodDays5y: number,
  susceptibilityGrade: SegmentSusceptibilityGrade | null,
): SegmentPropensity {
  return {
    chronic: floodDays5y >= CHRONIC_MIN_FLOOD_DAYS ? true : floodDays5y > 0 ? false : null,
    floodDays5y,
    susceptibilityGrade,
  }
}

/** Dados brutos da base histórica usados pela agregação por trecho. */
export interface FloodHistoryDataset {
  occurrences: readonly CgeHistoryOccurrence[]
  /** Só as localizadas no trecho, com posição. */
  locations: readonly StoredOccurrenceLocation[]
  /** Só as com posição. */
  sigrc: readonly StoredSigrcOccurrence[]
}

export type FloodHistoryDatasetLoader = () => Promise<FloodHistoryDataset>

/** Margem do recorte da base em volta das vias da cena (o snap do trecho é de 30 m). */
const AREA_MARGIN_DEGREES = 0.0006
const DEFAULT_TTL_MS = 10 * 60 * 1000
const DEFAULT_MAX_CACHED_SCENES = 200
/** A base carregada cobre 6 anos, para os 5 anos de qualquer data de replay recente. */
const DATASET_YEARS = 6

interface Bbox {
  minLon: number
  minLat: number
  maxLon: number
  maxLat: number
}

function assetBbox(asset: OohAsset): Bbox | null {
  let bbox: Bbox | null = null
  for (const road of asset.roads) {
    for (const [lon, lat] of road.coordinates) {
      bbox = bbox
        ? {
            minLon: Math.min(bbox.minLon, lon),
            minLat: Math.min(bbox.minLat, lat),
            maxLon: Math.max(bbox.maxLon, lon),
            maxLat: Math.max(bbox.maxLat, lat),
          }
        : { minLon: lon, minLat: lat, maxLon: lon, maxLat: lat }
    }
  }
  return bbox
}

function inBbox(bbox: Bbox, longitude: number, latitude: number): boolean {
  return (
    longitude >= bbox.minLon - AREA_MARGIN_DEGREES &&
    longitude <= bbox.maxLon + AREA_MARGIN_DEGREES &&
    latitude >= bbox.minLat - AREA_MARGIN_DEGREES &&
    latitude <= bbox.maxLat + AREA_MARGIN_DEGREES
  )
}

/**
 * Dias com alagamento em 5 anos por trecho de **uma** cena (B-20). Recorta a base pela área das vias
 * e reusa a agregação do histórico (B-15) com um índice só da cena. Como usa a posição guardada de
 * cada ocorrência (e não os pontos para os quais ela foi localizada), o ponto salvo e o clique
 * preparado na mesma área chegam ao mesmo resultado.
 */
export function computeSceneFloodDays(input: {
  asset: OohAsset
  index: PilotRoadIndex
  dataset: FloodHistoryDataset
  referenceDate: string
}): Map<string, number> {
  const bbox = assetBbox(input.asset)
  if (!bbox || input.index.allPoints().length === 0) {
    return new Map()
  }
  const locations = input.dataset.locations
    .filter(
      (location) =>
        location.latitude !== null &&
        location.longitude !== null &&
        inBbox(bbox, location.longitude, location.latitude),
    )
    .map((location) => ({ ...location, pointIds: [input.asset.id] }))
  const keys = new Set(locations.map((location) => location.occurrenceKey))
  const aggregated = aggregateFloodHistory({
    referenceDate: input.referenceDate,
    index: input.index,
    occurrences: input.dataset.occurrences.filter((occurrence) => keys.has(occurrence.occurrenceKey)),
    locations,
    sigrc: input.dataset.sigrc.filter(
      (occurrence) =>
        occurrence.latitude !== null &&
        occurrence.longitude !== null &&
        inBbox(bbox, occurrence.longitude, occurrence.latitude),
    ),
  })
  return new Map(
    aggregated.segments
      .filter((segment) => segment.period === '5y' && segment.pointId === input.asset.id)
      .map((segment) => [segment.segmentId, segment.floodDays]),
  )
}

/** Carrega a base do banco: ocorrências de 6 anos, localizações no trecho e SIGRC com posição. */
export function sqliteFloodHistoryDatasetLoader(repositories: {
  history: CgeHistoryRepository
  locations: CgeOccurrenceLocationRepository
  sigrc: SigrcOccurrenceRepository
  nowFn?: () => Date
}): FloodHistoryDatasetLoader {
  return async () => {
    const today = getSaoPauloTodayIso(repositories.nowFn?.() ?? new Date())
    const [occurrences, locations, sigrc] = await Promise.all([
      repositories.history.listOccurrences({ from: addDaysIso(today, -DATASET_YEARS * 366) }),
      repositories.locations.listLocations(),
      repositories.sigrc.listOccurrences(),
    ])
    return {
      occurrences,
      locations: locations.filter(
        (location) => location.quality === 'trecho' && location.latitude !== null && location.longitude !== null,
      ),
      sigrc: sigrc.filter((occurrence) => occurrence.latitude !== null && occurrence.longitude !== null),
    }
  }
}

/**
 * Dias com alagamento por trecho da cena, com cache: a base é relida a cada 10 min (cobre uma nova
 * coleta ou localização sem reiniciar a API) e cada cena fica em cache por ponto, preparação e data.
 * Sem base legível, a cena fica sem registro (degradação graciosa).
 */
export class SegmentFloodDaysProvider {
  private dataset: { value: FloodHistoryDataset; loadedAtMs: number } | null = null
  private loading: Promise<FloodHistoryDataset> | null = null
  private readonly scenes = new Map<string, Map<string, number>>()

  constructor(
    private readonly loader: FloodHistoryDatasetLoader,
    private readonly options: { ttlMs?: number; maxCachedScenes?: number; nowFn?: () => Date } = {},
  ) {}

  async forScene(asset: OohAsset, index: PilotRoadIndex, referenceDate: string): Promise<SegmentFloodDays> {
    let dataset: { value: FloodHistoryDataset; loadedAtMs: number }
    try {
      dataset = await this.loadDataset()
    } catch (error) {
      logger.warn({ err: error, assetId: asset.id }, 'Falha ao ler a base histórica dos trechos')
      return new Map()
    }
    const key = `${asset.id}:${asset.preparation?.preparedAt ?? 'sem-preparacao'}:${asset.roads.length}:${referenceDate}:${dataset.loadedAtMs}`
    const cached = this.scenes.get(key)
    if (cached) {
      return cached
    }
    const floodDays = computeSceneFloodDays({ asset, index, dataset: dataset.value, referenceDate })
    if (this.scenes.size >= (this.options.maxCachedScenes ?? DEFAULT_MAX_CACHED_SCENES)) {
      const oldest = this.scenes.keys().next().value
      if (oldest !== undefined) {
        this.scenes.delete(oldest)
      }
    }
    this.scenes.set(key, floodDays)
    return floodDays
  }

  private async loadDataset(): Promise<{ value: FloodHistoryDataset; loadedAtMs: number }> {
    const nowMs = (this.options.nowFn?.() ?? new Date()).getTime()
    if (this.dataset && nowMs - this.dataset.loadedAtMs < (this.options.ttlMs ?? DEFAULT_TTL_MS)) {
      return this.dataset
    }
    if (!this.loading) {
      this.loading = this.loader().finally(() => {
        this.loading = null
      })
    }
    const value = await this.loading
    if (!this.dataset || this.dataset.value !== value) {
      this.dataset = { value, loadedAtMs: nowMs }
    }
    return this.dataset
  }
}
