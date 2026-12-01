import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { oohAssetSchema } from '../in-memory/in-memory-ooh-asset-repository.js'
import type { OohAsset, OohAssetRepository } from '../ooh-asset-repository.js'
import { parseJsonColumn } from './sqlite-payload-schemas.js'

const currentRevisionRowSchema = z.object({
  id: z.string(),
  payload_json: z.string(),
})

const SELECT_CURRENT_REVISIONS = `
  SELECT p.id AS id, r.payload_json AS payload_json
  FROM ooh_points p
  JOIN ooh_point_revisions r ON r.point_id = p.id AND r.revision = p.current_revision
`

/**
 * Pontos OOH guardados na camada de armazenamento (B-37): cada ponto expõe a sua revisão
 * corrente, reidratada e validada com o mesmo schema do catálogo curado.
 */
export class SqliteOohAssetRepository implements OohAssetRepository {
  constructor(private readonly db: DatabaseSync) {}

  async listAll(): Promise<OohAsset[]> {
    return this.db
      .prepare(`${SELECT_CURRENT_REVISIONS} ORDER BY p.rowid`)
      .all()
      .map((row) => this.toAsset(row))
  }

  async findById(id: string): Promise<OohAsset | null> {
    const row = this.db.prepare(`${SELECT_CURRENT_REVISIONS} WHERE p.id = ?`).get(id)
    return row === undefined ? null : this.toAsset(row)
  }

  private toAsset(row: unknown): OohAsset {
    const parsed = currentRevisionRowSchema.parse(row)
    return parseJsonColumn(parsed.payload_json, oohAssetSchema)
  }
}
