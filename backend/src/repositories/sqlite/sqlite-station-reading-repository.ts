import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import { z } from 'zod'
import { runInTransaction } from '../../storage/sqlite-database.js'
import type { StationReading, StationReadingRepository } from '../station-reading-repository.js'

const readingRowSchema = z.object({
  station_id: z.string(),
  fetched_at: z.string(),
  status: z.enum(['ok', 'sem-chuva', 'sem-dados', 'erro']),
  current_period_mm: z.number().nullable(),
  previous_period_mm: z.number().nullable(),
  reset_time: z.string().nullable(),
  temperature_c: z.number().nullable(),
  humidity_percent: z.number().nullable(),
  raw_html: z.string().nullable(),
  error_message: z.string().nullable(),
})

export class SqliteStationReadingRepository implements StationReadingRepository {
  constructor(private readonly db: DatabaseSync) {}

  async saveReadings(readings: StationReading[]): Promise<void> {
    const insert = this.db.prepare(
      `INSERT INTO station_readings (
         station_id, fetched_at, status, current_period_mm, previous_period_mm, reset_time,
         temperature_c, humidity_percent, raw_html, error_message
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )

    runInTransaction(this.db, () => {
      for (const reading of readings) {
        insert.run(
          reading.stationId,
          reading.fetchedAt,
          reading.status,
          reading.currentPeriodMm,
          reading.previousPeriodMm,
          reading.resetTime,
          reading.temperatureC,
          reading.humidityPercent,
          reading.rawHtml,
          reading.errorMessage,
        )
      }
    })
  }

  async listReadings(
    filter: { stationId?: string; since?: string; until?: string } = {},
  ): Promise<StationReading[]> {
    const conditions: string[] = []
    const params: SQLInputValue[] = []
    if (filter.stationId) {
      conditions.push('station_id = ?')
      params.push(filter.stationId)
    }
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
      .prepare(`SELECT * FROM station_readings ${where} ORDER BY station_id ASC, fetched_at ASC, id ASC`)
      .all(...params)
      .map((row) => {
        const parsed = readingRowSchema.parse(row)
        return {
          stationId: parsed.station_id,
          fetchedAt: parsed.fetched_at,
          status: parsed.status,
          currentPeriodMm: parsed.current_period_mm,
          previousPeriodMm: parsed.previous_period_mm,
          resetTime: parsed.reset_time,
          temperatureC: parsed.temperature_c,
          humidityPercent: parsed.humidity_percent,
          rawHtml: parsed.raw_html,
          errorMessage: parsed.error_message,
        }
      })
  }
}
