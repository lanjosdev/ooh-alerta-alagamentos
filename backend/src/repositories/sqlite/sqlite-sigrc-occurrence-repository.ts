import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import { z } from 'zod'
import { computeContentHash } from '../../storage/content-hash.js'
import { runInTransaction } from '../../storage/sqlite-database.js'
import {
  SIGRC_LAYERS,
  type SaveSigrcSnapshotInput,
  type SigrcLayer,
  type SigrcOccurrenceRepository,
  type SigrcSnapshotSummary,
  type StoredSigrcOccurrence,
} from '../sigrc-occurrence-repository.js'
import { jsonObjectSchema, parseJsonColumn } from './sqlite-payload-schemas.js'

const occurrenceRowSchema = z.object({
  layer: z.enum(SIGRC_LAYERS),
  cd_identificador: z.string(),
  occurrence_date: z.string().nullable(),
  occurrence_type: z.string().nullable(),
  subprefecture: z.string().nullable(),
  district: z.string().nullable(),
  load_date: z.string().nullable(),
  source_system: z.string().nullable(),
  longitude: z.number().nullable(),
  latitude: z.number().nullable(),
  properties_json: z.string(),
  first_seen_at: z.string(),
  last_seen_at: z.string(),
})

const snapshotRowSchema = z.object({
  layer: z.enum(SIGRC_LAYERS),
  fetched_at: z.string(),
  number_matched: z.number().int().nullable(),
  features_count: z.number().int(),
  new_count: z.number().int(),
  content_hash: z.string(),
})

const existsRowSchema = z.object({ found: z.number().int() })

function toSnapshotSummary(row: unknown): SigrcSnapshotSummary {
  const parsed = snapshotRowSchema.parse(row)
  return {
    layer: parsed.layer,
    fetchedAt: parsed.fetched_at,
    numberMatched: parsed.number_matched,
    featuresCount: parsed.features_count,
    newCount: parsed.new_count,
    contentHash: parsed.content_hash,
  }
}

export class SqliteSigrcOccurrenceRepository implements SigrcOccurrenceRepository {
  constructor(private readonly db: DatabaseSync) {}

  async saveSnapshot(input: SaveSigrcSnapshotInput): Promise<SigrcSnapshotSummary> {
    const sortedOccurrences = [...input.occurrences].sort((a, b) => a.id.localeCompare(b.id))
    const contentHash = computeContentHash(JSON.stringify(sortedOccurrences))

    const existsStatement = this.db.prepare(
      'SELECT COUNT(*) AS found FROM sigrc_occurrences WHERE layer = ? AND cd_identificador = ?',
    )
    const upsertStatement = this.db.prepare(
      `INSERT INTO sigrc_occurrences (
         layer, cd_identificador, occurrence_date, occurrence_type, subprefecture, district,
         load_date, source_system, longitude, latitude, properties_json, first_seen_at, last_seen_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (layer, cd_identificador) DO UPDATE SET
         occurrence_date = excluded.occurrence_date,
         occurrence_type = excluded.occurrence_type,
         subprefecture = excluded.subprefecture,
         district = excluded.district,
         load_date = excluded.load_date,
         source_system = excluded.source_system,
         longitude = excluded.longitude,
         latitude = excluded.latitude,
         properties_json = excluded.properties_json,
         last_seen_at = excluded.last_seen_at`,
    )

    return runInTransaction(this.db, () => {
      let newCount = 0
      for (const occurrence of sortedOccurrences) {
        const exists = existsRowSchema.parse(existsStatement.get(input.layer, occurrence.id)).found > 0
        if (!exists) {
          newCount += 1
        }
        upsertStatement.run(
          input.layer,
          occurrence.id,
          occurrence.occurrenceDate,
          occurrence.occurrenceType,
          occurrence.subprefecture,
          occurrence.district,
          occurrence.loadDate,
          occurrence.sourceSystem,
          occurrence.longitude,
          occurrence.latitude,
          JSON.stringify(occurrence.properties),
          input.fetchedAt,
          input.fetchedAt,
        )
      }

      const summary: SigrcSnapshotSummary = {
        layer: input.layer,
        fetchedAt: input.fetchedAt,
        numberMatched: input.numberMatched,
        featuresCount: sortedOccurrences.length,
        newCount,
        contentHash,
      }

      this.db
        .prepare(
          `INSERT INTO sigrc_snapshots (layer, fetched_at, number_matched, features_count, new_count, content_hash)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(
          summary.layer,
          summary.fetchedAt,
          summary.numberMatched,
          summary.featuresCount,
          summary.newCount,
          summary.contentHash,
        )

      return summary
    })
  }

  async listOccurrences(filter: { layer?: SigrcLayer } = {}): Promise<StoredSigrcOccurrence[]> {
    const params: SQLInputValue[] = []
    let where = ''
    if (filter.layer) {
      where = 'WHERE layer = ?'
      params.push(filter.layer)
    }

    return this.db
      .prepare(`SELECT * FROM sigrc_occurrences ${where} ORDER BY layer, occurrence_date, cd_identificador`)
      .all(...params)
      .map((row) => {
        const parsed = occurrenceRowSchema.parse(row)
        return {
          layer: parsed.layer,
          id: parsed.cd_identificador,
          occurrenceDate: parsed.occurrence_date,
          occurrenceType: parsed.occurrence_type,
          subprefecture: parsed.subprefecture,
          district: parsed.district,
          loadDate: parsed.load_date,
          sourceSystem: parsed.source_system,
          longitude: parsed.longitude,
          latitude: parsed.latitude,
          properties: parseJsonColumn(parsed.properties_json, jsonObjectSchema),
          firstSeenAt: parsed.first_seen_at,
          lastSeenAt: parsed.last_seen_at,
        }
      })
  }

  async listSnapshots(filter: { layer?: SigrcLayer } = {}): Promise<SigrcSnapshotSummary[]> {
    const params: SQLInputValue[] = []
    let where = ''
    if (filter.layer) {
      where = 'WHERE layer = ?'
      params.push(filter.layer)
    }

    return this.db
      .prepare(`SELECT * FROM sigrc_snapshots ${where} ORDER BY fetched_at ASC, id ASC`)
      .all(...params)
      .map(toSnapshotSummary)
  }
}
