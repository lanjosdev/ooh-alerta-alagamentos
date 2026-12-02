import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { runInTransaction } from '../../storage/sqlite-database.js'
import { NotFoundError } from '../../utils/application-error.js'
import { oohAssetSchema } from '../in-memory/in-memory-ooh-asset-repository.js'
import type {
  OohAsset,
  OohPointOrigin,
  OohPointRecord,
  OohPointRepository,
} from '../ooh-asset-repository.js'
import { parseJsonColumn } from './sqlite-payload-schemas.js'

const pointRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.enum(['rascunho', 'revisado', 'publicado']),
  origin: z.enum(['curado', 'tela', 'importado']),
  campaign: z.string().nullable(),
  current_revision: z.number().int(),
  created_at: z.string(),
  updated_at: z.string(),
  archived_at: z.string().nullable(),
})

type PointRow = z.infer<typeof pointRowSchema>

const payloadRowSchema = z.object({ payload_json: z.string() })

const SELECT_POINTS = `
  SELECT id, name, status, origin, campaign, current_revision, created_at, updated_at, archived_at
  FROM ooh_points
`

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

function toRecord(row: PointRow): OohPointRecord {
  return {
    id: row.id,
    name: row.name,
    status: row.archived_at ? 'arquivado' : row.status,
    origin: row.origin,
    campaign: row.campaign,
    currentRevision: row.current_revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at,
  }
}

/**
 * Pontos OOH guardados na camada de armazenamento (B-37, B-38): cada ponto expõe a sua revisão
 * corrente, reidratada e validada com o mesmo schema do catálogo curado. Pontos arquivados não
 * aparecem nas leituras de `OohAssetRepository`.
 *
 * Uma revisão nunca muda depois de gravada (mudança = nova revisão), então a revisão já lida fica
 * em memória por `(ponto, revisão)` e é devolvida congelada: um ponto preparado tem ~1 MB, e a cena
 * é consultada a cada minuto por tela.
 */
export class SqliteOohAssetRepository implements OohPointRepository {
  private readonly revisions = new Map<string, OohAsset>()

  constructor(
    private readonly db: DatabaseSync,
    private readonly nowFn: () => Date = () => new Date(),
  ) {}

  async listAll(): Promise<OohAsset[]> {
    return this.activeRows().map((row) => this.loadRevision(row.id, row.current_revision))
  }

  async findById(id: string): Promise<OohAsset | null> {
    const row = this.findRow(id)
    return row && !row.archived_at ? this.loadRevision(row.id, row.current_revision) : null
  }

  async findRecord(id: string): Promise<OohPointRecord | null> {
    const row = this.findRow(id)
    return row ? toRecord(row) : null
  }

  async listRecords(): Promise<OohPointRecord[]> {
    return this.activeRows().map(toRecord)
  }

  async createDraft(input: {
    asset: OohAsset
    origin: OohPointOrigin
    campaign: string | null
    method: string
  }): Promise<OohPointRecord> {
    const now = this.nowFn().toISOString()
    runInTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO ooh_points (id, name, status, origin, campaign, current_revision, created_at, updated_at)
           VALUES (?, ?, 'rascunho', ?, ?, 1, ?, ?)`,
        )
        .run(input.asset.id, input.asset.name, input.origin, input.campaign, now, now)
      this.insertRevision(input.asset.id, 1, input.method, input.asset, now)
    })
    return this.requireRecord(input.asset.id)
  }

  async addRevision(input: {
    id: string
    asset: OohAsset
    campaign: string | null
    method: string
  }): Promise<OohPointRecord> {
    const now = this.nowFn().toISOString()
    runInTransaction(this.db, () => {
      const row = this.findRow(input.id)
      if (!row) {
        throw new NotFoundError(`Ponto OOH '${input.id}' não encontrado`)
      }
      const revision = row.current_revision + 1
      this.insertRevision(input.id, revision, input.method, input.asset, now)
      this.db
        .prepare(
          'UPDATE ooh_points SET name = ?, campaign = ?, current_revision = ?, updated_at = ? WHERE id = ?',
        )
        .run(input.asset.name, input.campaign, revision, now, input.id)
    })
    return this.requireRecord(input.id)
  }

  async archive(id: string): Promise<OohPointRecord> {
    const now = this.nowFn().toISOString()
    this.db
      .prepare('UPDATE ooh_points SET archived_at = ?, updated_at = ? WHERE id = ? AND archived_at IS NULL')
      .run(now, now, id)
    return this.requireRecord(id)
  }

  private insertRevision(id: string, revision: number, method: string, asset: OohAsset, now: string) {
    this.db
      .prepare(
        `INSERT INTO ooh_point_revisions (point_id, revision, method, payload_json, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(id, revision, method, JSON.stringify(oohAssetSchema.parse(asset)), now)
  }

  private requireRecord(id: string): OohPointRecord {
    const row = this.findRow(id)
    if (!row) {
      throw new NotFoundError(`Ponto OOH '${id}' não encontrado`)
    }
    return toRecord(row)
  }

  private findRow(id: string): PointRow | null {
    const row = this.db.prepare(`${SELECT_POINTS} WHERE id = ?`).get(id)
    return row === undefined ? null : pointRowSchema.parse(row)
  }

  private activeRows(): PointRow[] {
    return this.db
      .prepare(`${SELECT_POINTS} WHERE archived_at IS NULL ORDER BY rowid`)
      .all()
      .map((row) => pointRowSchema.parse(row))
  }

  private loadRevision(id: string, revision: number): OohAsset {
    const key = `${id}:${revision}`
    const cached = this.revisions.get(key)
    if (cached) {
      return cached
    }
    const row = payloadRowSchema.parse(
      this.db
        .prepare('SELECT payload_json FROM ooh_point_revisions WHERE point_id = ? AND revision = ?')
        .get(id, revision),
    )
    const asset = deepFreeze(parseJsonColumn(row.payload_json, oohAssetSchema))
    this.revisions.set(key, asset)
    return asset
  }
}
