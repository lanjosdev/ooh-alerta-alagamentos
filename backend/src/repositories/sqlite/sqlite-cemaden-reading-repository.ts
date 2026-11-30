import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import { z } from 'zod'
import { runInTransaction } from '../../storage/sqlite-database.js'
import type { CemadenReading, CemadenReadingRepository } from '../cemaden-reading-repository.js'

const readingRowSchema = z.object({
  station_id: z.string(),
  measured_at: z.string(),
  fetched_at: z.string(),
  last_value_mm: z.number().nullable(),
  acc_1h_mm: z.number().nullable(),
  acc_3h_mm: z.number().nullable(),
  acc_6h_mm: z.number().nullable(),
  acc_12h_mm: z.number().nullable(),
  acc_24h_mm: z.number().nullable(),
  acc_48h_mm: z.number().nullable(),
  acc_72h_mm: z.number().nullable(),
  acc_96h_mm: z.number().nullable(),
})

export class SqliteCemadenReadingRepository implements CemadenReadingRepository {
  constructor(private readonly db: DatabaseSync) {}

  async saveReadings(readings: CemadenReading[]): Promise<{ newCount: number }> {
    const insert = this.db.prepare(
      `INSERT OR IGNORE INTO cemaden_readings (
         station_id, measured_at, fetched_at, last_value_mm, acc_1h_mm, acc_3h_mm, acc_6h_mm,
         acc_12h_mm, acc_24h_mm, acc_48h_mm, acc_72h_mm, acc_96h_mm
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )

    let newCount = 0
    runInTransaction(this.db, () => {
      for (const reading of readings) {
        const result = insert.run(
          reading.stationId,
          reading.measuredAt,
          reading.fetchedAt,
          reading.lastValueMm,
          reading.acc1hMm,
          reading.acc3hMm,
          reading.acc6hMm,
          reading.acc12hMm,
          reading.acc24hMm,
          reading.acc48hMm,
          reading.acc72hMm,
          reading.acc96hMm,
        )
        newCount += Number(result.changes)
      }
    })
    return { newCount }
  }

  async listReadings(
    filter: { stationId?: string; since?: string; until?: string } = {},
  ): Promise<CemadenReading[]> {
    const conditions: string[] = []
    const params: SQLInputValue[] = []
    if (filter.stationId) {
      conditions.push('station_id = ?')
      params.push(filter.stationId)
    }
    if (filter.since) {
      conditions.push('measured_at >= ?')
      params.push(filter.since)
    }
    if (filter.until) {
      conditions.push('measured_at <= ?')
      params.push(filter.until)
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''

    return this.db
      .prepare(`SELECT * FROM cemaden_readings ${where} ORDER BY station_id ASC, measured_at ASC`)
      .all(...params)
      .map((row) => {
        const parsed = readingRowSchema.parse(row)
        return {
          stationId: parsed.station_id,
          measuredAt: parsed.measured_at,
          fetchedAt: parsed.fetched_at,
          lastValueMm: parsed.last_value_mm,
          acc1hMm: parsed.acc_1h_mm,
          acc3hMm: parsed.acc_3h_mm,
          acc6hMm: parsed.acc_6h_mm,
          acc12hMm: parsed.acc_12h_mm,
          acc24hMm: parsed.acc_24h_mm,
          acc48hMm: parsed.acc_48h_mm,
          acc72hMm: parsed.acc_72h_mm,
          acc96hMm: parsed.acc_96h_mm,
        }
      })
  }
}
