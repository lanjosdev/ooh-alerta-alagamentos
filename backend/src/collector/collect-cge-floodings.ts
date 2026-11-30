import type { FloodingPoint } from '../providers/flooding-monitor-provider.js'
import type { CgeSpPagesClient } from '../providers/cge-sp/cge-sp-pages.js'
import { parseCgeFloodingPointsHtml } from '../providers/cge-sp/cge-sp-parser.js'
import type {
  CgeFloodingObservation,
  CgeFloodingSnapshotRepository,
} from '../repositories/cge-flooding-snapshot-repository.js'
import { getSaoPauloTodayIso } from '../utils/temporal.js'
import type { CollectorResult, CollectorTask } from './collector-task.js'

function padHm(hours: string, minutes: string): string {
  return `${hours.padStart(2, '0')}:${minutes}`
}

/** Início (`De HH:MM a ...` / `Desde HH:MM`) e fim (`... a HH:MM`) da janela textual do CGE. */
export function extractCgeWindowBounds(timeWindow: string | null): {
  windowStart: string | null
  windowEnd: string | null
} {
  if (!timeWindow) {
    return { windowStart: null, windowEnd: null }
  }
  const normalized = timeWindow.trim().replace(/\s+/g, ' ')
  const startMatch = /^(?:De|Desde)\s+(\d{1,2}):(\d{2})/i.exec(normalized)
  const endMatch = /^De\s+\d{1,2}:\d{2}\s+a\s+(\d{1,2}):(\d{2})$/i.exec(normalized)
  return {
    windowStart: startMatch ? padHm(startMatch[1], startMatch[2]) : null,
    windowEnd: endMatch ? padHm(endMatch[1], endMatch[2]) : null,
  }
}

function normalizeKeyPart(value: string | null): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Chave estável de uma ocorrência entre cópias da página: data, zona, bairro, via, sentido,
 * referência e início da janela. O status e o fim da janela mudam e por isso ficam de fora.
 */
export function buildCgeOccurrenceKey(
  referenceDate: string,
  point: FloodingPoint,
  windowStart: string | null,
): string {
  return [
    referenceDate,
    point.zone,
    point.neighborhood,
    point.street,
    point.direction,
    point.reference,
    windowStart,
  ]
    .map((part) => normalizeKeyPart(part))
    .join('|')
}

export function toCgeFloodingObservations(
  referenceDate: string,
  points: FloodingPoint[],
): CgeFloodingObservation[] {
  const byKey = new Map<string, CgeFloodingObservation>()
  for (const point of points) {
    const { windowStart, windowEnd } = extractCgeWindowBounds(point.timeWindow)
    const occurrenceKey = buildCgeOccurrenceKey(referenceDate, point, windowStart)
    // Linhas repetidas na mesma página viram uma só observação.
    byKey.set(occurrenceKey, { ...point, occurrenceKey, windowStart, windowEnd })
  }
  return [...byKey.values()]
}

export interface CollectCgeFloodingsDependencies {
  pages: Pick<CgeSpPagesClient, 'fetchFloodingsPage'>
  repository: CgeFloodingSnapshotRepository
}

/** Cópia periódica de `alagamentos.jsp` (mede o atraso de registro e de encerramento, V-01). */
export class CollectCgeFloodingsService implements CollectorTask {
  readonly source = 'cge-floodings'

  constructor(private readonly deps: CollectCgeFloodingsDependencies) {}

  async execute(now: Date): Promise<CollectorResult> {
    const rawHtml = await this.deps.pages.fetchFloodingsPage()
    const referenceDate = getSaoPauloTodayIso(now)
    const observations = toCgeFloodingObservations(referenceDate, parseCgeFloodingPointsHtml(rawHtml))

    const result = await this.deps.repository.saveSnapshot({
      fetchedAt: now.toISOString(),
      referenceDate,
      rawHtml,
      observations,
    })

    return {
      itemsCount: result.pointsCount,
      message: `CGE: ${result.pointsCount} pontos (${result.activeCount} ativos), ${result.newOccurrences} novos, ${result.statusChanges} mudanças de status${result.changed ? ', página mudou' : ''}`,
    }
  }
}
