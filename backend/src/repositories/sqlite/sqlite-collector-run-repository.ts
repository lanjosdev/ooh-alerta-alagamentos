import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import { z } from 'zod'
import {
  COLLECTOR_SOURCES,
  type CollectorGap,
  type CollectorRun,
  type CollectorRunRecord,
  type CollectorRunRepository,
  type CollectorSource,
} from '../collector-run-repository.js'

const collectorRunRowSchema = z.object({
  id: z.number().int(),
  source: z.enum(COLLECTOR_SOURCES),
  started_at: z.string(),
  finished_at: z.string(),
  status: z.enum(['ok', 'error']),
  items_count: z.number().int().nullable(),
  message: z.string().nullable(),
})

function toCollectorRun(row: unknown): CollectorRun {
  const parsed = collectorRunRowSchema.parse(row)
  return {
    id: parsed.id,
    source: parsed.source,
    startedAt: parsed.started_at,
    finishedAt: parsed.finished_at,
    status: parsed.status,
    itemsCount: parsed.items_count,
    message: parsed.message,
  }
}

function minutesBetween(fromIso: string, toIso: string): number {
  return (Date.parse(toIso) - Date.parse(fromIso)) / 60_000
}

export class SqliteCollectorRunRepository implements CollectorRunRepository {
  constructor(private readonly db: DatabaseSync) {}

  async record(run: CollectorRunRecord): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO collector_runs (source, started_at, finished_at, status, items_count, message)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(run.source, run.startedAt, run.finishedAt, run.status, run.itemsCount, run.message)
  }

  async listBySource(
    source: CollectorSource,
    options: { since?: string; until?: string } = {},
  ): Promise<CollectorRun[]> {
    const conditions = ['source = ?']
    const params: SQLInputValue[] = [source]
    if (options.since) {
      conditions.push('started_at >= ?')
      params.push(options.since)
    }
    if (options.until) {
      conditions.push('started_at <= ?')
      params.push(options.until)
    }

    return this.db
      .prepare(
        `SELECT * FROM collector_runs WHERE ${conditions.join(' AND ')} ORDER BY started_at ASC, id ASC`,
      )
      .all(...params)
      .map(toCollectorRun)
  }

  async findGaps(
    source: CollectorSource,
    maxIntervalMinutes: number,
    options: { since?: string; until?: string } = {},
  ): Promise<CollectorGap[]> {
    const okRuns = (await this.listBySource(source, options)).filter((run) => run.status === 'ok')
    const gaps: CollectorGap[] = []

    const pushGapIfLarger = (fromAt: string, toAt: string): void => {
      const gapMinutes = minutesBetween(fromAt, toAt)
      if (gapMinutes > maxIntervalMinutes) {
        gaps.push({ source, fromAt, toAt, gapMinutes: Math.round(gapMinutes) })
      }
    }

    if (options.since && okRuns.length > 0) {
      pushGapIfLarger(options.since, okRuns[0].startedAt)
    }

    for (let index = 1; index < okRuns.length; index += 1) {
      pushGapIfLarger(okRuns[index - 1].startedAt, okRuns[index].startedAt)
    }

    if (options.until) {
      const lastOk = okRuns.at(-1)
      if (lastOk) {
        pushGapIfLarger(lastOk.startedAt, options.until)
      } else if (options.since) {
        pushGapIfLarger(options.since, options.until)
      }
    }

    return gaps
  }
}
