import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import { z } from 'zod'
import { runInTransaction } from '../../storage/sqlite-database.js'
import {
  HISTORY_PERIODS,
  type FloodHistoryFilter,
  type FloodHistoryRepository,
  type FloodHistorySnapshot,
  type HistoryAggregation,
  type PointHistoryQuality,
  type SegmentFloodHistory,
  type StreetFloodHistory,
} from '../flood-history-repository.js'

const periodSchema = z.enum(HISTORY_PERIODS)

const aggregationRowSchema = z.object({
  computed_at: z.string(),
  reference_date: z.string(),
  coverage_from: z.string().nullable(),
  coverage_to: z.string().nullable(),
  missing_days: z.number().int(),
  locator_version: z.number().int(),
  points_fingerprint: z.string(),
})

const segmentRowSchema = z.object({
  point_id: z.string(),
  segment_id: z.string(),
  period: periodSchema,
  flood_days: z.number().int(),
  impassable_days: z.number().int(),
  cge_days: z.number().int(),
  sigrc_days: z.number().int(),
  last_date: z.string(),
})

const streetRowSchema = z.object({
  point_id: z.string(),
  street: z.string(),
  period: periodSchema,
  flood_days: z.number().int(),
  impassable_days: z.number().int(),
  last_date: z.string(),
})

const qualityRowSchema = z.object({
  point_id: z.string(),
  period: periodSchema,
  trecho: z.number().int(),
  aproximada: z.number().int(),
})

function filterClause(filter: FloodHistoryFilter): { where: string; params: SQLInputValue[] } {
  const params: SQLInputValue[] = [filter.period]
  let where = 'WHERE period = ?'
  if (filter.pointId) {
    where += ' AND point_id = ?'
    params.push(filter.pointId)
  }
  return { where, params }
}

export class SqliteFloodHistoryRepository implements FloodHistoryRepository {
  constructor(private readonly db: DatabaseSync) {}

  async replaceAll(snapshot: FloodHistorySnapshot): Promise<void> {
    const insertAggregation = this.db.prepare(
      `INSERT INTO history_aggregations (
         id, computed_at, reference_date, coverage_from, coverage_to, missing_days, locator_version, points_fingerprint
       ) VALUES (1, ?, ?, ?, ?, ?, ?, ?)`,
    )
    const insertSegment = this.db.prepare(
      `INSERT INTO segment_flood_history (
         point_id, segment_id, period, flood_days, impassable_days, cge_days, sigrc_days, last_date
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    const insertStreet = this.db.prepare(
      `INSERT INTO street_flood_history (point_id, street, period, flood_days, impassable_days, last_date)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    const insertQuality = this.db.prepare(
      'INSERT INTO point_history_quality (point_id, period, trecho, aproximada) VALUES (?, ?, ?, ?)',
    )

    runInTransaction(this.db, () => {
      this.db.exec(`
        DELETE FROM history_aggregations;
        DELETE FROM segment_flood_history;
        DELETE FROM street_flood_history;
        DELETE FROM point_history_quality;
      `)
      const { aggregation } = snapshot
      insertAggregation.run(
        aggregation.computedAt,
        aggregation.referenceDate,
        aggregation.coverageFrom,
        aggregation.coverageTo,
        aggregation.missingDays,
        aggregation.locatorVersion,
        aggregation.pointsFingerprint,
      )
      for (const row of snapshot.segments) {
        insertSegment.run(
          row.pointId,
          row.segmentId,
          row.period,
          row.floodDays,
          row.impassableDays,
          row.cgeDays,
          row.sigrcDays,
          row.lastDate,
        )
      }
      for (const row of snapshot.streets) {
        insertStreet.run(row.pointId, row.street, row.period, row.floodDays, row.impassableDays, row.lastDate)
      }
      for (const row of snapshot.quality) {
        insertQuality.run(row.pointId, row.period, row.trecho, row.aproximada)
      }
    })
  }

  async getAggregation(): Promise<HistoryAggregation | null> {
    const row = this.db.prepare('SELECT * FROM history_aggregations WHERE id = 1').get()
    if (!row) {
      return null
    }
    const parsed = aggregationRowSchema.parse(row)
    return {
      computedAt: parsed.computed_at,
      referenceDate: parsed.reference_date,
      coverageFrom: parsed.coverage_from,
      coverageTo: parsed.coverage_to,
      missingDays: parsed.missing_days,
      locatorVersion: parsed.locator_version,
      pointsFingerprint: parsed.points_fingerprint,
    }
  }

  async listSegments(filter: FloodHistoryFilter): Promise<SegmentFloodHistory[]> {
    const { where, params } = filterClause(filter)
    return this.db
      .prepare(`SELECT * FROM segment_flood_history ${where} ORDER BY point_id, flood_days DESC, segment_id`)
      .all(...params)
      .map((row) => {
        const parsed = segmentRowSchema.parse(row)
        return {
          pointId: parsed.point_id,
          segmentId: parsed.segment_id,
          period: parsed.period,
          floodDays: parsed.flood_days,
          impassableDays: parsed.impassable_days,
          cgeDays: parsed.cge_days,
          sigrcDays: parsed.sigrc_days,
          lastDate: parsed.last_date,
        }
      })
  }

  async listStreets(filter: FloodHistoryFilter): Promise<StreetFloodHistory[]> {
    const { where, params } = filterClause(filter)
    return this.db
      .prepare(`SELECT * FROM street_flood_history ${where} ORDER BY point_id, flood_days DESC, street`)
      .all(...params)
      .map((row) => {
        const parsed = streetRowSchema.parse(row)
        return {
          pointId: parsed.point_id,
          street: parsed.street,
          period: parsed.period,
          floodDays: parsed.flood_days,
          impassableDays: parsed.impassable_days,
          lastDate: parsed.last_date,
        }
      })
  }

  async listQuality(filter: FloodHistoryFilter): Promise<PointHistoryQuality[]> {
    const { where, params } = filterClause(filter)
    return this.db
      .prepare(`SELECT * FROM point_history_quality ${where} ORDER BY point_id`)
      .all(...params)
      .map((row) => {
        const parsed = qualityRowSchema.parse(row)
        return {
          pointId: parsed.point_id,
          period: parsed.period,
          trecho: parsed.trecho,
          aproximada: parsed.aproximada,
        }
      })
  }
}
