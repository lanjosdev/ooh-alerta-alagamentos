import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import { gunzipSync, gzipSync } from 'node:zlib'
import { z } from 'zod'
import { computeContentHash } from '../../storage/content-hash.js'
import { runInTransaction } from '../../storage/sqlite-database.js'
import type {
  CgeHistoryDay,
  CgeHistoryOccurrence,
  CgeHistoryRange,
  CgeHistoryRepository,
  SaveCgeHistoryDayErrorInput,
  SaveCgeHistoryDayInput,
} from '../cge-history-repository.js'
import { floodingPointStatusSchema } from './sqlite-payload-schemas.js'

const dayRowSchema = z.object({
  reference_date: z.string(),
  fetched_at: z.string(),
  status: z.enum(['ok', 'erro']),
  returned_date: z.string().nullable(),
  points_count: z.number().int(),
  content_hash: z.string().nullable(),
  error_message: z.string().nullable(),
})

const occurrenceRowSchema = z.object({
  occurrence_key: z.string(),
  reference_date: z.string(),
  zone: z.string(),
  neighborhood: z.string(),
  street: z.string(),
  direction: z.string().nullable(),
  reference: z.string().nullable(),
  time_window: z.string().nullable(),
  window_start: z.string().nullable(),
  window_end: z.string().nullable(),
  status: floodingPointStatusSchema,
  passable: z.number().int(),
  fetched_at: z.string(),
})

const rawHtmlRowSchema = z.object({ raw_html_gz: z.instanceof(Uint8Array).nullable() })

const DAY_COLUMNS =
  'reference_date, fetched_at, status, returned_date, points_count, content_hash, error_message'

function toDay(row: unknown): CgeHistoryDay {
  const parsed = dayRowSchema.parse(row)
  return {
    referenceDate: parsed.reference_date,
    fetchedAt: parsed.fetched_at,
    status: parsed.status,
    returnedDate: parsed.returned_date,
    pointsCount: parsed.points_count,
    contentHash: parsed.content_hash,
    errorMessage: parsed.error_message,
  }
}

function toOccurrence(row: unknown): CgeHistoryOccurrence {
  const parsed = occurrenceRowSchema.parse(row)
  return {
    occurrenceKey: parsed.occurrence_key,
    referenceDate: parsed.reference_date,
    zone: parsed.zone,
    neighborhood: parsed.neighborhood,
    street: parsed.street,
    direction: parsed.direction,
    reference: parsed.reference,
    timeWindow: parsed.time_window,
    windowStart: parsed.window_start,
    windowEnd: parsed.window_end,
    status: parsed.status,
    passable: parsed.passable === 1,
    fetchedAt: parsed.fetched_at,
  }
}

function buildRangeFilter(range: CgeHistoryRange | undefined): {
  where: string
  params: SQLInputValue[]
} {
  const clauses: string[] = []
  const params: SQLInputValue[] = []
  if (range?.from) {
    clauses.push('reference_date >= ?')
    params.push(range.from)
  }
  if (range?.to) {
    clauses.push('reference_date <= ?')
    params.push(range.to)
  }
  return { where: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '', params }
}

export class SqliteCgeHistoryRepository implements CgeHistoryRepository {
  constructor(private readonly db: DatabaseSync) {}

  async saveDay(input: SaveCgeHistoryDayInput): Promise<CgeHistoryDay> {
    const observations = [...input.observations].sort((a, b) =>
      a.occurrenceKey.localeCompare(b.occurrenceKey),
    )
    const contentHash = computeContentHash(JSON.stringify(observations))
    const rawHtmlGz = gzipSync(Buffer.from(input.rawHtml, 'utf8'))

    const upsertDay = this.db.prepare(
      `INSERT INTO cge_history_days (
         reference_date, fetched_at, status, returned_date, points_count, content_hash, raw_html_gz, error_message
       ) VALUES (?, ?, 'ok', ?, ?, ?, ?, NULL)
       ON CONFLICT (reference_date) DO UPDATE SET
         fetched_at = excluded.fetched_at,
         status = 'ok',
         returned_date = excluded.returned_date,
         points_count = excluded.points_count,
         content_hash = excluded.content_hash,
         raw_html_gz = excluded.raw_html_gz,
         error_message = NULL`,
    )
    const deleteOccurrences = this.db.prepare(
      'DELETE FROM cge_history_occurrences WHERE reference_date = ?',
    )
    const insertOccurrence = this.db.prepare(
      `INSERT INTO cge_history_occurrences (
         occurrence_key, reference_date, zone, neighborhood, street, direction, reference,
         time_window, window_start, window_end, status, passable, fetched_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )

    runInTransaction(this.db, () => {
      upsertDay.run(
        input.referenceDate,
        input.fetchedAt,
        input.returnedDate,
        observations.length,
        contentHash,
        rawHtmlGz,
      )
      deleteOccurrences.run(input.referenceDate)
      for (const observation of observations) {
        insertOccurrence.run(
          observation.occurrenceKey,
          input.referenceDate,
          observation.zone,
          observation.neighborhood,
          observation.street,
          observation.direction,
          observation.reference,
          observation.timeWindow,
          observation.windowStart,
          observation.windowEnd,
          observation.status,
          observation.passable ? 1 : 0,
          input.fetchedAt,
        )
      }
    })

    return this.requireDay(input.referenceDate)
  }

  async saveDayError(input: SaveCgeHistoryDayErrorInput): Promise<CgeHistoryDay> {
    this.db
      .prepare(
        `INSERT INTO cge_history_days (
           reference_date, fetched_at, status, returned_date, points_count, content_hash, raw_html_gz, error_message
         ) VALUES (?, ?, 'erro', ?, 0, NULL, NULL, ?)
         ON CONFLICT (reference_date) DO UPDATE SET
           fetched_at = excluded.fetched_at,
           returned_date = excluded.returned_date,
           error_message = excluded.error_message
         WHERE cge_history_days.status = 'erro'`,
      )
      .run(input.referenceDate, input.fetchedAt, input.returnedDate, input.errorMessage)

    return this.requireDay(input.referenceDate)
  }

  async getDay(referenceDate: string): Promise<CgeHistoryDay | null> {
    const row = this.db
      .prepare(`SELECT ${DAY_COLUMNS} FROM cge_history_days WHERE reference_date = ?`)
      .get(referenceDate)
    return row ? toDay(row) : null
  }

  async listDays(range?: CgeHistoryRange): Promise<CgeHistoryDay[]> {
    const { where, params } = buildRangeFilter(range)
    return this.db
      .prepare(`SELECT ${DAY_COLUMNS} FROM cge_history_days ${where} ORDER BY reference_date`)
      .all(...params)
      .map(toDay)
  }

  async listOccurrences(range?: CgeHistoryRange): Promise<CgeHistoryOccurrence[]> {
    const { where, params } = buildRangeFilter(range)
    return this.db
      .prepare(
        `SELECT * FROM cge_history_occurrences ${where} ORDER BY reference_date, occurrence_key`,
      )
      .all(...params)
      .map(toOccurrence)
  }

  async getRawHtml(referenceDate: string): Promise<string | null> {
    const row = this.db
      .prepare('SELECT raw_html_gz FROM cge_history_days WHERE reference_date = ?')
      .get(referenceDate)
    if (!row) {
      return null
    }
    const compressed = rawHtmlRowSchema.parse(row).raw_html_gz
    return compressed ? gunzipSync(compressed).toString('utf8') : null
  }

  private requireDay(referenceDate: string): CgeHistoryDay {
    const row = this.db
      .prepare(`SELECT ${DAY_COLUMNS} FROM cge_history_days WHERE reference_date = ?`)
      .get(referenceDate)
    if (!row) {
      throw new Error(`Dia ${referenceDate} não encontrado no histórico do CGE`)
    }
    return toDay(row)
  }
}
