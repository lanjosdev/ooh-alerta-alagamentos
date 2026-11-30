import type { DatabaseSync } from 'node:sqlite'
import { CURATED_OOH_GEOMETRIES } from '../../repositories/in-memory/curated-ooh-geometries.js'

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
