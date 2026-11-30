import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { seedCuratedPointsV1 } from '../../storage/seeds/curated-points-seed.js'
import { openStorageDatabase } from '../../storage/sqlite-database.js'
import { InMemoryOohAssetRepository } from '../in-memory/in-memory-ooh-asset-repository.js'
import { SqliteOohAssetRepository } from './sqlite-ooh-asset-repository.js'

const pointRowSchemaKeys = ['id', 'status', 'origin', 'campaign', 'current_revision'] as const

describe('SqliteOohAssetRepository (B-37)', () => {
  let db: DatabaseSync

  beforeEach(() => {
    db = openStorageDatabase(':memory:')
  })

  afterEach(() => {
    db.close()
  })

  it('expõe os 7 pontos curados exatamente como o catálogo em memória, na mesma ordem', async () => {
    const fromStorage = await new SqliteOohAssetRepository(db).listAll()
    const fromCatalog = await new InMemoryOohAssetRepository().listAll()

    expect(fromStorage).toHaveLength(7)
    expect(fromStorage).toEqual(fromCatalog)
  })

  it('marca os pontos semeados como revisados, de origem curada, na revisão 1', () => {
    const rows = db
      .prepare(`SELECT ${pointRowSchemaKeys.join(', ')} FROM ooh_points ORDER BY rowid`)
      .all()

    expect(rows).toHaveLength(7)
    for (const row of rows) {
      expect(row).toMatchObject({
        status: 'revisado',
        origin: 'curado',
        campaign: null,
        current_revision: 1,
      })
    }

    const methods = db.prepare('SELECT DISTINCT method FROM ooh_point_revisions').all()
    expect(methods).toEqual([{ method: 'seed-curado-v1' }])
  })

  it('busca um ponto pelo id e devolve null para id inexistente', async () => {
    const repository = new SqliteOohAssetRepository(db)
    const expected = await new InMemoryOohAssetRepository().findById('av-23-de-maio-jaceguai')

    expect(await repository.findById('av-23-de-maio-jaceguai')).toEqual(expected)
    expect(await repository.findById('nao-existe')).toBeNull()
  })

  it('é idempotente: reaplicar o seed não duplica nem altera os pontos', async () => {
    const before = await new SqliteOohAssetRepository(db).listAll()

    seedCuratedPointsV1(db)

    const counts = db
      .prepare(
        'SELECT (SELECT COUNT(*) FROM ooh_points) AS points, (SELECT COUNT(*) FROM ooh_point_revisions) AS revisions',
      )
      .get()
    expect(counts).toEqual({ points: 7, revisions: 7 })
    expect(await new SqliteOohAssetRepository(db).listAll()).toEqual(before)
  })

  it('lê a revisão corrente do ponto', async () => {
    const repository = new SqliteOohAssetRepository(db)
    const original = await repository.findById('marginal-pinheiros')
    if (!original) {
      throw new Error('ponto semeado ausente')
    }

    db.prepare(
      `INSERT INTO ooh_point_revisions (point_id, revision, method, payload_json, created_at)
       VALUES (?, 2, 'teste', ?, ?)`,
    ).run('marginal-pinheiros', JSON.stringify({ ...original, name: 'Revisão 2' }), '2026-12-01T00:00:00.000Z')

    expect((await repository.findById('marginal-pinheiros'))?.name).toBe(original.name)

    db.prepare('UPDATE ooh_points SET current_revision = 2 WHERE id = ?').run('marginal-pinheiros')

    expect((await repository.findById('marginal-pinheiros'))?.name).toBe('Revisão 2')
  })
})
