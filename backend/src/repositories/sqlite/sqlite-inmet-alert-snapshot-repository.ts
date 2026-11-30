import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import { z } from 'zod'
import type { OfficialWeatherAlert } from '../../providers/official-alerts-provider.js'
import { runInTransaction } from '../../storage/sqlite-database.js'
import type {
  InmetAlertSnapshotRepository,
  StoredInmetAlert,
} from '../inmet-alert-snapshot-repository.js'
import { officialWeatherAlertSchema, parseJsonColumn } from './sqlite-payload-schemas.js'

const alertRowSchema = z.object({
  payload_json: z.string(),
  first_seen_at: z.string(),
  last_seen_at: z.string(),
})

const existsRowSchema = z.object({ found: z.number().int() })

export class SqliteInmetAlertSnapshotRepository implements InmetAlertSnapshotRepository {
  constructor(private readonly db: DatabaseSync) {}

  async upsertAlerts(
    fetchedAt: string,
    alerts: OfficialWeatherAlert[],
  ): Promise<{ newCount: number; seenCount: number }> {
    const exists = this.db.prepare('SELECT COUNT(*) AS found FROM inmet_alerts WHERE alert_id = ?')
    const upsert = this.db.prepare(
      `INSERT INTO inmet_alerts (
         alert_id, starts_at, ends_at, severity, title, payload_json, first_seen_at, last_seen_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (alert_id) DO UPDATE SET
         starts_at = excluded.starts_at,
         ends_at = excluded.ends_at,
         severity = excluded.severity,
         title = excluded.title,
         payload_json = excluded.payload_json,
         last_seen_at = excluded.last_seen_at`,
    )

    return runInTransaction(this.db, () => {
      let newCount = 0
      for (const alert of alerts) {
        if (existsRowSchema.parse(exists.get(alert.id)).found === 0) {
          newCount += 1
        }
        upsert.run(
          alert.id,
          alert.startsAt,
          alert.endsAt,
          alert.severity,
          alert.title,
          JSON.stringify(alert),
          fetchedAt,
          fetchedAt,
        )
      }
      return { newCount, seenCount: alerts.length }
    })
  }

  async listAlerts(
    filter: { activeFrom?: string; activeUntil?: string } = {},
  ): Promise<StoredInmetAlert[]> {
    const conditions: string[] = []
    const params: SQLInputValue[] = []
    if (filter.activeFrom) {
      conditions.push('ends_at >= ?')
      params.push(filter.activeFrom)
    }
    if (filter.activeUntil) {
      conditions.push('starts_at <= ?')
      params.push(filter.activeUntil)
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''

    return this.db
      .prepare(
        `SELECT payload_json, first_seen_at, last_seen_at FROM inmet_alerts ${where}
         ORDER BY starts_at ASC, alert_id ASC`,
      )
      .all(...params)
      .map((row) => {
        const parsed = alertRowSchema.parse(row)
        return {
          alert: parseJsonColumn(parsed.payload_json, officialWeatherAlertSchema),
          firstSeenAt: parsed.first_seen_at,
          lastSeenAt: parsed.last_seen_at,
        }
      })
  }
}
