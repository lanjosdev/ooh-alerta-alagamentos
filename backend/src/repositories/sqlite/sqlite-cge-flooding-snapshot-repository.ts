import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import { z } from 'zod'
import { computeContentHash } from '../../storage/content-hash.js'
import { runInTransaction } from '../../storage/sqlite-database.js'
import type {
  CgeFloodingSnapshotRepository,
  CgeFloodingSnapshotResult,
  CgeFloodingSnapshotSummary,
  CgeFloodingStatusChange,
  SaveCgeFloodingSnapshotInput,
  TrackedCgeOccurrence,
} from '../cge-flooding-snapshot-repository.js'
import { floodingPointStatusSchema } from './sqlite-payload-schemas.js'

const snapshotRowSchema = z.object({
  id: z.number().int(),
  fetched_at: z.string(),
  reference_date: z.string(),
  content_hash: z.string(),
  changed: z.number().int(),
  points_count: z.number().int(),
  active_count: z.number().int(),
})

const occurrenceRowSchema = z.object({
  occurrence_key: z.string(),
  reference_date: z.string(),
  zone: z.string(),
  neighborhood: z.string(),
  street: z.string(),
  direction: z.string().nullable(),
  reference: z.string().nullable(),
  window_start: z.string().nullable(),
  window_end: z.string().nullable(),
  time_window_first: z.string().nullable(),
  time_window_last: z.string().nullable(),
  status_first: floodingPointStatusSchema,
  status_last: floodingPointStatusSchema,
  first_seen_at: z.string(),
  last_seen_at: z.string(),
  first_inactive_at: z.string().nullable(),
})

const statusChangeRowSchema = z.object({
  occurrence_key: z.string(),
  observed_at: z.string(),
  status: floodingPointStatusSchema,
  time_window: z.string().nullable(),
})

const lastHashRowSchema = z.object({ content_hash: z.string() })
const rawHtmlRowSchema = z.object({ raw_html: z.string().nullable() })

function toTrackedOccurrence(row: unknown): TrackedCgeOccurrence {
  const parsed = occurrenceRowSchema.parse(row)
  return {
    occurrenceKey: parsed.occurrence_key,
    referenceDate: parsed.reference_date,
    zone: parsed.zone,
    neighborhood: parsed.neighborhood,
    street: parsed.street,
    direction: parsed.direction,
    reference: parsed.reference,
    windowStart: parsed.window_start,
    windowEnd: parsed.window_end,
    timeWindowFirst: parsed.time_window_first,
    timeWindowLast: parsed.time_window_last,
    statusFirst: parsed.status_first,
    statusLast: parsed.status_last,
    firstSeenAt: parsed.first_seen_at,
    lastSeenAt: parsed.last_seen_at,
    firstInactiveAt: parsed.first_inactive_at,
  }
}

export class SqliteCgeFloodingSnapshotRepository implements CgeFloodingSnapshotRepository {
  constructor(private readonly db: DatabaseSync) {}

  async saveSnapshot(input: SaveCgeFloodingSnapshotInput): Promise<CgeFloodingSnapshotResult> {
    const sortedObservations = [...input.observations].sort((a, b) =>
      a.occurrenceKey.localeCompare(b.occurrenceKey),
    )
    // O hash cobre os pontos parseados: mudanças cosméticas do HTML não geram nova cópia bruta.
    const contentHash = computeContentHash(JSON.stringify(sortedObservations))
    const activeCount = sortedObservations.filter((observation) => observation.active).length

    const findOccurrence = this.db.prepare(
      'SELECT * FROM cge_flooding_occurrences WHERE occurrence_key = ?',
    )
    const insertOccurrence = this.db.prepare(
      `INSERT INTO cge_flooding_occurrences (
         occurrence_key, reference_date, zone, neighborhood, street, direction, reference,
         window_start, window_end, time_window_first, time_window_last, status_first, status_last,
         first_seen_at, last_seen_at, first_inactive_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    const updateOccurrence = this.db.prepare(
      `UPDATE cge_flooding_occurrences SET
         window_end = COALESCE(?, window_end),
         time_window_last = ?,
         status_last = ?,
         last_seen_at = ?,
         first_inactive_at = COALESCE(first_inactive_at, ?)
       WHERE occurrence_key = ?`,
    )
    const insertStatusChange = this.db.prepare(
      `INSERT INTO cge_flooding_status_changes (occurrence_key, observed_at, status, time_window)
       VALUES (?, ?, ?, ?)`,
    )

    return runInTransaction(this.db, () => {
      const lastHashRow = this.db
        .prepare('SELECT content_hash FROM cge_flooding_snapshots ORDER BY id DESC LIMIT 1')
        .get()
      const previousHash = lastHashRow ? lastHashRowSchema.parse(lastHashRow).content_hash : null
      const changed = previousHash !== contentHash

      const snapshotInsert = this.db
        .prepare(
          `INSERT INTO cge_flooding_snapshots (
             fetched_at, reference_date, content_hash, changed, raw_html, points_json, points_count, active_count
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.fetchedAt,
          input.referenceDate,
          contentHash,
          changed ? 1 : 0,
          changed ? input.rawHtml : null,
          changed ? JSON.stringify(sortedObservations) : null,
          sortedObservations.length,
          activeCount,
        )

      let newOccurrences = 0
      let statusChanges = 0

      for (const observation of sortedObservations) {
        const inactiveAt = observation.active ? null : input.fetchedAt
        const existingRow = findOccurrence.get(observation.occurrenceKey)

        if (!existingRow) {
          insertOccurrence.run(
            observation.occurrenceKey,
            input.referenceDate,
            observation.zone,
            observation.neighborhood,
            observation.street,
            observation.direction,
            observation.reference,
            observation.windowStart,
            observation.windowEnd,
            observation.timeWindow,
            observation.timeWindow,
            observation.status,
            observation.status,
            input.fetchedAt,
            input.fetchedAt,
            inactiveAt,
          )
          insertStatusChange.run(
            observation.occurrenceKey,
            input.fetchedAt,
            observation.status,
            observation.timeWindow,
          )
          newOccurrences += 1
          continue
        }

        const existing = occurrenceRowSchema.parse(existingRow)
        updateOccurrence.run(
          observation.windowEnd,
          observation.timeWindow,
          observation.status,
          input.fetchedAt,
          inactiveAt,
          observation.occurrenceKey,
        )
        if (existing.status_last !== observation.status) {
          insertStatusChange.run(
            observation.occurrenceKey,
            input.fetchedAt,
            observation.status,
            observation.timeWindow,
          )
          statusChanges += 1
        }
      }

      return {
        snapshotId: Number(snapshotInsert.lastInsertRowid),
        changed,
        pointsCount: sortedObservations.length,
        activeCount,
        newOccurrences,
        statusChanges,
      }
    })
  }

  async listSnapshots(
    filter: { since?: string; until?: string } = {},
  ): Promise<CgeFloodingSnapshotSummary[]> {
    const conditions: string[] = []
    const params: SQLInputValue[] = []
    if (filter.since) {
      conditions.push('fetched_at >= ?')
      params.push(filter.since)
    }
    if (filter.until) {
      conditions.push('fetched_at <= ?')
      params.push(filter.until)
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''

    return this.db
      .prepare(
        `SELECT id, fetched_at, reference_date, content_hash, changed, points_count, active_count
         FROM cge_flooding_snapshots ${where} ORDER BY fetched_at ASC, id ASC`,
      )
      .all(...params)
      .map((row) => {
        const parsed = snapshotRowSchema.parse(row)
        return {
          id: parsed.id,
          fetchedAt: parsed.fetched_at,
          referenceDate: parsed.reference_date,
          contentHash: parsed.content_hash,
          changed: parsed.changed === 1,
          pointsCount: parsed.points_count,
          activeCount: parsed.active_count,
        }
      })
  }

  async getRawHtml(snapshotId: number): Promise<string | null> {
    const row = this.db
      .prepare('SELECT raw_html FROM cge_flooding_snapshots WHERE id = ?')
      .get(snapshotId)
    return row ? rawHtmlRowSchema.parse(row).raw_html : null
  }

  async listTrackedOccurrences(
    filter: { referenceDateFrom?: string; referenceDateTo?: string } = {},
  ): Promise<TrackedCgeOccurrence[]> {
    const conditions: string[] = []
    const params: SQLInputValue[] = []
    if (filter.referenceDateFrom) {
      conditions.push('reference_date >= ?')
      params.push(filter.referenceDateFrom)
    }
    if (filter.referenceDateTo) {
      conditions.push('reference_date <= ?')
      params.push(filter.referenceDateTo)
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''

    return this.db
      .prepare(`SELECT * FROM cge_flooding_occurrences ${where} ORDER BY first_seen_at ASC, occurrence_key ASC`)
      .all(...params)
      .map(toTrackedOccurrence)
  }

  async listStatusChanges(occurrenceKey: string): Promise<CgeFloodingStatusChange[]> {
    return this.db
      .prepare(
        `SELECT occurrence_key, observed_at, status, time_window FROM cge_flooding_status_changes
         WHERE occurrence_key = ? ORDER BY observed_at ASC, id ASC`,
      )
      .all(occurrenceKey)
      .map((row) => {
        const parsed = statusChangeRowSchema.parse(row)
        return {
          occurrenceKey: parsed.occurrence_key,
          observedAt: parsed.observed_at,
          status: parsed.status,
          timeWindow: parsed.time_window,
        }
      })
  }
}
