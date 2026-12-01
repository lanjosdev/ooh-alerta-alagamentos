import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { oohAssetSchema } from '../in-memory/in-memory-ooh-asset-repository.js'
import type { OohAsset, OohAssetRepository } from '../ooh-asset-repository.js'
import { parseJsonColumn } from './sqlite-payload-schemas.js'

const currentRevisionRowSchema = z.object({
  id: z.string(),
  current_revision: z.number().int(),
})

const payloadRowSchema = z.object({ payload_json: z.string() })

/** Congela o objeto e tudo dentro dele (a revisão lida é compartilhada entre as consultas). */
function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value)) {
      deepFreeze(child)
    }
  }
  return value
}

/**
 * Pontos OOH guardados na camada de armazenamento (B-37): cada ponto expõe a sua revisão
 * corrente, reidratada e validada com o mesmo schema do catálogo curado.
 *
 * Uma revisão nunca muda depois de gravada (mudança = nova revisão), então a revisão já lida fica
 * em memória por `(ponto, revisão)` e é devolvida congelada: um ponto preparado tem ~1 MB, e a cena
 * é consultada a cada minuto por tela.
 */
export class SqliteOohAssetRepository implements OohAssetRepository {
  private readonly revisions = new Map<string, OohAsset>()

  constructor(private readonly db: DatabaseSync) {}

  async listAll(): Promise<OohAsset[]> {
    return this.db
      .prepare('SELECT id, current_revision FROM ooh_points ORDER BY rowid')
      .all()
      .map((row) => this.loadRevision(currentRevisionRowSchema.parse(row)))
  }

  async findById(id: string): Promise<OohAsset | null> {
    const row = this.db.prepare('SELECT id, current_revision FROM ooh_points WHERE id = ?').get(id)
    return row === undefined ? null : this.loadRevision(currentRevisionRowSchema.parse(row))
  }

  private loadRevision(point: z.infer<typeof currentRevisionRowSchema>): OohAsset {
    const key = `${point.id}:${point.current_revision}`
    const cached = this.revisions.get(key)
    if (cached) {
      return cached
    }
    const row = payloadRowSchema.parse(
      this.db
        .prepare('SELECT payload_json FROM ooh_point_revisions WHERE point_id = ? AND revision = ?')
        .get(point.id, point.current_revision),
    )
    const asset = deepFreeze(parseJsonColumn(row.payload_json, oohAssetSchema))
    this.revisions.set(key, asset)
    return asset
  }
}
