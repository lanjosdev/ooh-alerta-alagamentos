import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { runInTransaction } from '../../storage/sqlite-database.js'
import type {
  CgeOccurrenceLocationRepository,
  PointCgeNeighborhood,
  StoredOccurrenceLocation,
} from '../cge-occurrence-location-repository.js'
import { parseJsonColumn } from './sqlite-payload-schemas.js'

const locationRowSchema = z.object({
  occurrence_key: z.string(),
  quality: z.enum(['trecho', 'aproximada', 'fora_do_piloto']),
  method: z.enum(['cruzamento', 'meio-tunel', 'tabela-curada']).nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  reason: z
    .enum([
      'via-fora-das-areas',
      'referencia-fora-da-area',
      'cruzamento-fora-da-area',
      'referencia-sem-cruzamento',
      'referencia-numero',
      'referencia-texto',
      'referencia-vazia',
      'tunel-longo',
    ])
    .nullable(),
  point_ids_json: z.string(),
  locator_version: z.number().int(),
  points_fingerprint: z.string(),
  located_at: z.string(),
})

const pointIdsSchema = z.array(z.string())

const pointNeighborhoodRowSchema = z.object({
  point_id: z.string(),
  neighborhood: z.string(),
  occurrences: z.number().int(),
})

function toLocation(row: unknown): StoredOccurrenceLocation {
  const parsed = locationRowSchema.parse(row)
  return {
    occurrenceKey: parsed.occurrence_key,
    quality: parsed.quality,
    method: parsed.method,
    latitude: parsed.latitude,
    longitude: parsed.longitude,
    reason: parsed.reason,
    pointIds: parseJsonColumn(parsed.point_ids_json, pointIdsSchema),
    locatorVersion: parsed.locator_version,
    pointsFingerprint: parsed.points_fingerprint,
    locatedAt: parsed.located_at,
  }
}

export class SqliteCgeOccurrenceLocationRepository implements CgeOccurrenceLocationRepository {
  constructor(private readonly db: DatabaseSync) {}

  async saveLocations(locations: readonly StoredOccurrenceLocation[]): Promise<void> {
    const upsert = this.db.prepare(
      `INSERT INTO cge_occurrence_locations (
         occurrence_key, quality, method, latitude, longitude, reason, point_ids_json,
         locator_version, points_fingerprint, located_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (occurrence_key) DO UPDATE SET
         quality = excluded.quality,
         method = excluded.method,
         latitude = excluded.latitude,
         longitude = excluded.longitude,
         reason = excluded.reason,
         point_ids_json = excluded.point_ids_json,
         locator_version = excluded.locator_version,
         points_fingerprint = excluded.points_fingerprint,
         located_at = excluded.located_at`,
    )
    runInTransaction(this.db, () => {
      for (const location of locations) {
        upsert.run(
          location.occurrenceKey,
          location.quality,
          location.method,
          location.latitude,
          location.longitude,
          location.reason,
          JSON.stringify(location.pointIds),
          location.locatorVersion,
          location.pointsFingerprint,
          location.locatedAt,
        )
      }
    })
  }

  async listLocations(): Promise<StoredOccurrenceLocation[]> {
    return this.db
      .prepare('SELECT * FROM cge_occurrence_locations ORDER BY occurrence_key')
      .all()
      .map(toLocation)
  }

  async listPointNeighborhoods(params: {
    sinceDate: string
    minOccurrences: number
  }): Promise<PointCgeNeighborhood[]> {
    return this.db
      .prepare(
        `SELECT point.value AS point_id, occurrence.neighborhood AS neighborhood, COUNT(*) AS occurrences
         FROM cge_occurrence_locations location
         JOIN json_each(location.point_ids_json) point
         JOIN cge_history_occurrences occurrence ON occurrence.occurrence_key = location.occurrence_key
         WHERE location.quality = 'trecho' AND occurrence.reference_date >= ?
         GROUP BY point.value, occurrence.neighborhood
         HAVING COUNT(*) >= ?
         ORDER BY point.value, occurrences DESC, occurrence.neighborhood`,
      )
      .all(params.sinceDate, params.minOccurrences)
      .map((row) => {
        const parsed = pointNeighborhoodRowSchema.parse(row)
        return { pointId: parsed.point_id, neighborhood: parsed.neighborhood, occurrences: parsed.occurrences }
      })
  }
}
