import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import { z } from 'zod'
import type { IssuedForecast, IssuedForecastRepository } from '../issued-forecast-repository.js'
import { parseJsonColumn, regionForecastSchema } from './sqlite-payload-schemas.js'

const forecastRowSchema = z.object({
  asset_id: z.string(),
  latitude: z.number(),
  longitude: z.number(),
  issued_at: z.string(),
  payload_json: z.string(),
})

export class SqliteIssuedForecastRepository implements IssuedForecastRepository {
  constructor(private readonly db: DatabaseSync) {}

  async saveForecast(input: IssuedForecast): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO issued_forecasts (asset_id, latitude, longitude, issued_at, provider, payload_json)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (asset_id, issued_at) DO NOTHING`,
      )
      .run(
        input.assetId,
        input.latitude,
        input.longitude,
        input.issuedAt,
        input.forecast.provider,
        JSON.stringify(input.forecast),
      )
  }

  async listForecasts(
    filter: { assetId?: string; since?: string; until?: string } = {},
  ): Promise<IssuedForecast[]> {
    const conditions: string[] = []
    const params: SQLInputValue[] = []
    if (filter.assetId) {
      conditions.push('asset_id = ?')
      params.push(filter.assetId)
    }
    if (filter.since) {
      conditions.push('issued_at >= ?')
      params.push(filter.since)
    }
    if (filter.until) {
      conditions.push('issued_at <= ?')
      params.push(filter.until)
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''

    return this.db
      .prepare(
        `SELECT asset_id, latitude, longitude, issued_at, payload_json FROM issued_forecasts ${where}
         ORDER BY asset_id ASC, issued_at ASC`,
      )
      .all(...params)
      .map((row) => {
        const parsed = forecastRowSchema.parse(row)
        return {
          assetId: parsed.asset_id,
          latitude: parsed.latitude,
          longitude: parsed.longitude,
          issuedAt: parsed.issued_at,
          forecast: parseJsonColumn(parsed.payload_json, regionForecastSchema),
        }
      })
  }
}
