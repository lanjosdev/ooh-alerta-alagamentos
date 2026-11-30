import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { applyMigrations, STORAGE_MIGRATIONS } from './migrations.js'
import { openStorageDatabase, resolveStoragePath, runInTransaction } from './sqlite-database.js'

const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('openStorageDatabase', () => {
  it('aplica todas as migrações e é idempotente ao reabrir', () => {
    const db = openStorageDatabase(':memory:')
    const versions = db
      .prepare('SELECT version FROM schema_migrations ORDER BY version')
      .all()
      .map((row) => z.object({ version: z.number() }).parse(row).version)

    expect(versions).toEqual(STORAGE_MIGRATIONS.map((migration) => migration.version))
    expect(applyMigrations(db)).toEqual([])
    db.close()
  })

  it('cria o diretório do arquivo e usa WAL em disco', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ooh-storage-'))
    tempDirs.push(dir)
    const db = openStorageDatabase(join(dir, 'nested', 'ooh.sqlite'))
    const mode = z.object({ journal_mode: z.string() }).parse(db.prepare('PRAGMA journal_mode').get())

    expect(mode.journal_mode).toBe('wal')
    db.close()
  })

  it('resolve caminhos relativos ao diretório de trabalho e preserva :memory:', () => {
    expect(resolveStoragePath(':memory:')).toBe(':memory:')
    expect(resolveStoragePath('./data/x.sqlite', join('C:', 'base'))).toBe(
      join('C:', 'base', 'data', 'x.sqlite'),
    )
  })
})

describe('runInTransaction', () => {
  it('desfaz as escritas quando o trabalho lança erro', () => {
    const db = openStorageDatabase(':memory:')
    expect(() =>
      runInTransaction(db, () => {
        db.prepare(
          `INSERT INTO collector_runs (source, started_at, finished_at, status) VALUES ('cge-floodings', 'a', 'b', 'ok')`,
        ).run()
        throw new Error('falha')
      }),
    ).toThrow('falha')

    const count = z.object({ total: z.number() }).parse(
      db.prepare('SELECT COUNT(*) AS total FROM collector_runs').get(),
    )
    expect(count.total).toBe(0)
    db.close()
  })
})
