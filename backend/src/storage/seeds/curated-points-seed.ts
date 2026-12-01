import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { CURATED_OOH_GEOMETRIES } from '../../repositories/in-memory/curated-ooh-geometries.js'
import {
  CURATED_SEED_V2_METHOD,
  readCuratedPointsV2,
} from '../../repositories/seed/curated-points-v2.js'

const currentRevisionRowSchema = z.object({ current_revision: z.number().int() })

/** Método gravado na revisão 1 dos 7 pontos curados (B-37). */
export const CURATED_SEED_V1_METHOD = 'seed-curado-v1'

/**
 * Seed da migração v3 (B-37): grava os 7 pontos curados **exatamente como estão** no
 * catálogo versionado (`curated-ooh-geometries.ts`), como revisão 1, revisados e de origem
 * `curado`. O catálogo segue no repositório como rede de segurança e fonte do replay.
 * Idempotente: um ponto já existente não é sobrescrito.
 */
export function seedCuratedPointsV1(db: DatabaseSync): void {
  const now = new Date().toISOString()
  const insertPoint = db.prepare(`
    INSERT INTO ooh_points (id, name, status, origin, campaign, current_revision, created_at, updated_at)
    VALUES (?, ?, 'revisado', 'curado', NULL, 1, ?, ?)
    ON CONFLICT (id) DO NOTHING
  `)
  const insertRevision = db.prepare(`
    INSERT INTO ooh_point_revisions (point_id, revision, method, payload_json, created_at)
    VALUES (?, 1, ?, ?, ?)
    ON CONFLICT (point_id, revision) DO NOTHING
  `)

  for (const asset of CURATED_OOH_GEOMETRIES) {
    insertPoint.run(asset.id, asset.name, now, now)
    insertRevision.run(asset.id, CURATED_SEED_V1_METHOD, JSON.stringify(asset), now)
  }
}

/**
 * Seed da migração v4 (B-32): grava a revisão 2 dos 7 pontos curados, gerada pelo serviço único de
 * preparação (`curated-points-v2.json.gz`), e a torna corrente. Só avança pontos que ainda estão na
 * revisão 1, para nunca sobrescrever uma revisão feita depois do seed.
 */
export function seedCuratedPointsV2(db: DatabaseSync): void {
  const now = new Date().toISOString()
  const currentRevision = db.prepare('SELECT current_revision FROM ooh_points WHERE id = ?')
  const insertRevision = db.prepare(`
    INSERT INTO ooh_point_revisions (point_id, revision, method, payload_json, created_at)
    VALUES (?, 2, ?, ?, ?)
    ON CONFLICT (point_id, revision) DO NOTHING
  `)
  const advance = db.prepare(
    'UPDATE ooh_points SET current_revision = 2, updated_at = ? WHERE id = ? AND current_revision = 1',
  )

  for (const asset of readCuratedPointsV2()) {
    const row = currentRevisionRowSchema.safeParse(currentRevision.get(asset.id))
    if (!row.success || row.data.current_revision !== 1) {
      continue
    }
    insertRevision.run(asset.id, CURATED_SEED_V2_METHOD, JSON.stringify(asset), now)
    advance.run(now, asset.id)
  }
}
