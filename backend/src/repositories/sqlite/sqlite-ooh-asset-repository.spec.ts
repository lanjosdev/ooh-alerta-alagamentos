import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { STORAGE_MIGRATIONS, applyMigrations } from '../../storage/migrations.js'
import { seedCuratedPointsV1, seedCuratedPointsV2 } from '../../storage/seeds/curated-points-seed.js'
import { openStorageDatabase } from '../../storage/sqlite-database.js'
import {
  CURATED_ASSETS_V1,
  InMemoryOohAssetRepository,
} from '../in-memory/in-memory-ooh-asset-repository.js'
import { readCuratedPointsV2 } from '../seed/curated-points-v2.js'
import { SqliteOohAssetRepository } from './sqlite-ooh-asset-repository.js'

const pointRowSchemaKeys = ['id', 'status', 'origin', 'campaign', 'current_revision'] as const

function countRows(db: DatabaseSync) {
  return db
    .prepare(
      'SELECT (SELECT COUNT(*) FROM ooh_points) AS points, (SELECT COUNT(*) FROM ooh_point_revisions) AS revisions',
    )
    .get()
}

describe('SqliteOohAssetRepository (B-37, B-32)', () => {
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

  it('guarda a revisão 1 (seed curado) e torna corrente a revisão 2 (serviço de preparação)', () => {
    const rows = db
      .prepare(`SELECT ${pointRowSchemaKeys.join(', ')} FROM ooh_points ORDER BY rowid`)
      .all()

    expect(rows).toHaveLength(7)
    for (const row of rows) {
      expect(row).toMatchObject({
        status: 'revisado',
        origin: 'curado',
        campaign: null,
        current_revision: 2,
      })
    }

    const methods = db
      .prepare('SELECT revision, method, COUNT(*) AS total FROM ooh_point_revisions GROUP BY revision, method')
      .all()
    expect(methods).toEqual([
      { revision: 1, method: 'seed-curado-v1', total: 7 },
      { revision: 2, method: 'servico-preparacao-v1', total: 7 },
    ])
  })

  it('a revisão 2 é o seed versionado e a revisão 1 segue intacta', async () => {
    const repository = new SqliteOohAssetRepository(db)
    expect(await repository.listAll()).toEqual(readCuratedPointsV2())

    const revisionOne = db
      .prepare('SELECT payload_json FROM ooh_point_revisions WHERE point_id = ? AND revision = 1')
      .get('av-23-de-maio-jaceguai')
    expect(revisionOne).toEqual({
      payload_json: JSON.stringify(
        CURATED_ASSETS_V1.find((asset) => asset.id === 'av-23-de-maio-jaceguai'),
      ),
    })
  })

  it('busca um ponto pelo id e devolve null para id inexistente', async () => {
    const repository = new SqliteOohAssetRepository(db)
    const expected = await new InMemoryOohAssetRepository().findById('av-23-de-maio-jaceguai')

    expect(await repository.findById('av-23-de-maio-jaceguai')).toEqual(expected)
    expect(await repository.findById('nao-existe')).toBeNull()
  })

  it('é idempotente: reaplicar os seeds não duplica nem altera os pontos', async () => {
    const before = await new SqliteOohAssetRepository(db).listAll()

    seedCuratedPointsV1(db)
    seedCuratedPointsV2(db)

    expect(countRows(db)).toEqual({ points: 7, revisions: 14 })
    expect(await new SqliteOohAssetRepository(db).listAll()).toEqual(before)
  })

  it('a migração v4 não sobrescreve um ponto revisado depois do seed', () => {
    const fresh = new DatabaseSync(':memory:')
    try {
      applyMigrations(
        fresh,
        STORAGE_MIGRATIONS.filter((migration) => migration.version <= 3),
      )
      fresh
        .prepare(
          `INSERT INTO ooh_point_revisions (point_id, revision, method, payload_json, created_at)
           SELECT point_id, 5, 'revisao-manual', payload_json, created_at FROM ooh_point_revisions
           WHERE point_id = 'marginal-pinheiros'`,
        )
        .run()
      fresh.prepare(`UPDATE ooh_points SET current_revision = 5 WHERE id = 'marginal-pinheiros'`).run()

      applyMigrations(fresh)

      expect(
        fresh.prepare(`SELECT current_revision FROM ooh_points WHERE id = 'marginal-pinheiros'`).get(),
      ).toEqual({ current_revision: 5 })
      expect(
        fresh
          .prepare(
            `SELECT COUNT(*) AS total FROM ooh_point_revisions WHERE point_id = 'marginal-pinheiros' AND revision = 2`,
          )
          .get(),
      ).toEqual({ total: 0 })
      expect(
        fresh.prepare('SELECT COUNT(*) AS total FROM ooh_points WHERE current_revision = 2').get(),
      ).toEqual({ total: 6 })
    } finally {
      fresh.close()
    }
  })

  it('lê a revisão corrente do ponto', async () => {
    const repository = new SqliteOohAssetRepository(db)
    const original = await repository.findById('marginal-pinheiros')
    if (!original) {
      throw new Error('ponto semeado ausente')
    }

    db.prepare(
      `INSERT INTO ooh_point_revisions (point_id, revision, method, payload_json, created_at)
       VALUES (?, 3, 'teste', ?, ?)`,
    ).run('marginal-pinheiros', JSON.stringify({ ...original, name: 'Revisão 3' }), '2026-12-01T00:00:00.000Z')

    expect((await repository.findById('marginal-pinheiros'))?.name).toBe(original.name)

    db.prepare('UPDATE ooh_points SET current_revision = 3 WHERE id = ?').run('marginal-pinheiros')

    expect((await repository.findById('marginal-pinheiros'))?.name).toBe('Revisão 3')
  })

  it('cria rascunho da tela, grava nova revisão e arquiva sem apagar o histórico (B-38)', async () => {
    const repository = new SqliteOohAssetRepository(db, () => new Date('2026-12-01T12:00:00.000Z'))
    const base = await repository.findById('marginal-pinheiros')
    if (!base) {
      throw new Error('ponto semeado ausente')
    }
    const asset = { ...base, id: 'ponto-da-tela-abc123', name: 'Ponto da tela' }

    const created = await repository.createDraft({
      asset,
      origin: 'tela',
      campaign: 'Verão',
      method: 'teste',
    })
    expect(created).toMatchObject({
      id: 'ponto-da-tela-abc123',
      status: 'rascunho',
      origin: 'tela',
      campaign: 'Verão',
      currentRevision: 1,
      archivedAt: null,
    })
    expect(await repository.listAll()).toHaveLength(8)

    const revised = await repository.addRevision({
      id: asset.id,
      asset: { ...asset, name: 'Renomeado' },
      campaign: null,
      method: 'teste',
    })
    expect(revised).toMatchObject({ name: 'Renomeado', campaign: null, currentRevision: 2 })
    expect((await repository.findById(asset.id))?.name).toBe('Renomeado')

    const archived = await repository.archive(asset.id)
    expect(archived).toMatchObject({ status: 'arquivado', archivedAt: '2026-12-01T12:00:00.000Z' })
    expect(await repository.findById(asset.id)).toBeNull()
    expect(await repository.listAll()).toHaveLength(7)
    expect((await repository.listRecords()).some((record) => record.id === asset.id)).toBe(false)
    expect(
      db.prepare('SELECT COUNT(*) AS total FROM ooh_point_revisions WHERE point_id = ?').get(asset.id),
    ).toEqual({ total: 2 })
  })
})
