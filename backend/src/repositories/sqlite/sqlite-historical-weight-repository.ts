import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { runInTransaction } from '../../storage/sqlite-database.js'
import type { HistoricalWeight, HistoricalWeightRepository } from '../historical-weight-repository.js'

const weightRowSchema = z.object({
  scope: z.enum(['ponto', 'regiao']),
  subject_id: z.string(),
  weight: z.number(),
  basis_days: z.number().int(),
  latitude: z.number(),
  longitude: z.number(),
  computed_at: z.string(),
})

export class SqliteHistoricalWeightRepository implements HistoricalWeightRepository {
  constructor(private readonly db: DatabaseSync) {}

  async replaceAll(weights: readonly HistoricalWeight[]): Promise<void> {
    const insert = this.db.prepare(
      `INSERT INTO historical_weights (scope, subject_id, weight, basis_days, latitude, longitude, computed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    runInTransaction(this.db, () => {
      this.db.exec('DELETE FROM historical_weights')
      for (const weight of weights) {
        insert.run(
          weight.scope,
          weight.subjectId,
          weight.weight,
          weight.basisDays,
          weight.latitude,
          weight.longitude,
          weight.computedAt,
        )
      }
    })
  }

  async listAll(): Promise<HistoricalWeight[]> {
    return this.db
      .prepare('SELECT * FROM historical_weights ORDER BY scope, subject_id')
      .all()
      .map((row) => {
        const parsed = weightRowSchema.parse(row)
        return {
          scope: parsed.scope,
          subjectId: parsed.subject_id,
          weight: parsed.weight,
          basisDays: parsed.basis_days,
          latitude: parsed.latitude,
          longitude: parsed.longitude,
          computedAt: parsed.computed_at,
        }
      })
  }
}
