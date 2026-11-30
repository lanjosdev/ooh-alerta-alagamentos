import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { applyMigrations } from './migrations.js'

export const IN_MEMORY_STORAGE_PATH = ':memory:'
const BUSY_TIMEOUT_MS = 5_000

/** Resolve o caminho do arquivo SQLite (relativo ao diretório de trabalho, normalmente `backend/`). */
export function resolveStoragePath(storagePath: string, cwd: string = process.cwd()): string {
  if (storagePath === IN_MEMORY_STORAGE_PATH) {
    return storagePath
  }
  return resolve(cwd, storagePath)
}

/**
 * Abre a camada de armazenamento única (DEC-18: SQLite nativo via `node:sqlite`).
 * Usa WAL e `busy_timeout` para que o coletor e o backend usem o mesmo arquivo ao mesmo tempo,
 * e aplica as migrações pendentes antes de devolver a conexão.
 */
export function openStorageDatabase(storagePath: string): DatabaseSync {
  const resolvedPath = resolveStoragePath(storagePath)
  if (resolvedPath !== IN_MEMORY_STORAGE_PATH) {
    mkdirSync(dirname(resolvedPath), { recursive: true })
  }

  const db = new DatabaseSync(resolvedPath)
  db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS};`)
  if (resolvedPath !== IN_MEMORY_STORAGE_PATH) {
    db.exec('PRAGMA journal_mode = WAL;')
  }
  db.exec('PRAGMA foreign_keys = ON;')
  applyMigrations(db)
  return db
}

/** Executa `work` dentro de uma transação `IMMEDIATE`, com rollback em caso de erro. */
export function runInTransaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
