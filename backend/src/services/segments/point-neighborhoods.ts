import { z } from 'zod'
import { logger } from '../../lib/logger.js'
import type { CgeOccurrenceLocationRepository } from '../../repositories/cge-occurrence-location-repository.js'
import { getSaoPauloTodayIso } from '../../utils/temporal.js'
import { BORDERING_NEIGHBORHOOD_MIN_OCCURRENCES } from '../history/provisional-history-thresholds.js'
import type { PointNeighborhoodLookup } from './scene-occurrence-scope.js'

const HISTORY_WINDOW_YEARS = 5
const DEFAULT_TTL_MS = 10 * 60 * 1000

/** Bairros limítrofes por ponto (no vocabulário do CGE), da mais frequente para a menos. */
export type PointNeighborhoodMap = ReadonlyMap<string, readonly string[]>

/** Snapshot versionado dos bairros limítrofes (replay dos cenários, sem banco). */
export const pointNeighborhoodSnapshotSchema = z.object({
  generatedAt: z.string(),
  sinceDate: z.string(),
  minOccurrences: z.number().int(),
  points: z.record(z.string(), z.array(z.string())),
})

export type PointNeighborhoodSnapshot = z.infer<typeof pointNeighborhoodSnapshotSchema>

function shiftYears(isoDate: string, years: number): string {
  const [year, month, day] = isoDate.split('-')
  return `${Number(year) - years}-${month}-${day}`
}

/** Lê os bairros limítrofes do banco (5 anos, ≥ 3 ocorrências no trecho), agrupados por ponto. */
export async function loadPointNeighborhoods(
  repository: CgeOccurrenceLocationRepository,
  now: Date = new Date(),
): Promise<{ sinceDate: string; minOccurrences: number; points: Map<string, string[]> }> {
  const sinceDate = shiftYears(getSaoPauloTodayIso(now), HISTORY_WINDOW_YEARS)
  const rows = await repository.listPointNeighborhoods({
    sinceDate,
    minOccurrences: BORDERING_NEIGHBORHOOD_MIN_OCCURRENCES,
  })
  const points = new Map<string, string[]>()
  for (const row of rows) {
    points.set(row.pointId, [...(points.get(row.pointId) ?? []), row.neighborhood])
  }
  return { sinceDate, minOccurrences: BORDERING_NEIGHBORHOOD_MIN_OCCURRENCES, points }
}

/**
 * Consulta dos bairros limítrofes com cache (DEC-11): recarrega do banco a cada 10 min, o que cobre
 * uma nova localização do histórico (`history:locate`) sem reiniciar a API.
 */
export class PointNeighborhoodCache {
  private cached: { points: Map<string, string[]>; loadedAtMs: number } | null = null
  private loading: Promise<Map<string, string[]>> | null = null

  constructor(
    private readonly repository: CgeOccurrenceLocationRepository,
    private readonly options: { ttlMs?: number; nowFn?: () => Date } = {},
  ) {}

  /** Sem histórico legível, o ponto fica só com o bairro próprio (degradação graciosa). */
  readonly lookup: PointNeighborhoodLookup = async (pointId) => {
    try {
      const points = await this.load()
      return points.get(pointId) ?? []
    } catch (error) {
      logger.warn({ err: error, pointId }, 'Falha ao ler os bairros limítrofes do ponto')
      return []
    }
  }

  private async load(): Promise<Map<string, string[]>> {
    const now = this.options.nowFn?.() ?? new Date()
    const ttlMs = this.options.ttlMs ?? DEFAULT_TTL_MS
    if (this.cached && now.getTime() - this.cached.loadedAtMs < ttlMs) {
      return this.cached.points
    }
    if (!this.loading) {
      this.loading = loadPointNeighborhoods(this.repository, now)
        .then(({ points }) => {
          this.cached = { points, loadedAtMs: now.getTime() }
          return points
        })
        .finally(() => {
          this.loading = null
        })
    }
    return this.loading
  }
}

/** Consulta a partir de um mapa fixo (snapshot do replay ou testes). */
export function staticPointNeighborhoods(points: PointNeighborhoodMap): PointNeighborhoodLookup {
  return async (pointId) => points.get(pointId) ?? []
}
