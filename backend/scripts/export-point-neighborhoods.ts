/**
 * Bairros limítrofes dos pontos (DEC-11): exporta do banco (só leitura) o snapshot versionado usado
 * pelo replay dos cenários, que não lê o banco. Rode depois de `npm run history:locate` e regrave a
 * baseline se o snapshot mudar.
 *
 *   npm run history:neighborhoods
 */
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { env } from '../src/env.js'
import { logger } from '../src/lib/logger.js'
import { SqliteCgeOccurrenceLocationRepository } from '../src/repositories/sqlite/sqlite-cge-occurrence-location-repository.js'
import {
  loadPointNeighborhoods,
  type PointNeighborhoodSnapshot,
} from '../src/services/segments/point-neighborhoods.js'

const SNAPSHOT_PATH = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'src',
  'scenarios',
  '__fixtures__',
  'point-cge-neighborhoods.json',
)

async function main(): Promise<void> {
  const db = new DatabaseSync(env.STORAGE_PATH, { readOnly: true })
  try {
    const { sinceDate, minOccurrences, points } = await loadPointNeighborhoods(
      new SqliteCgeOccurrenceLocationRepository(db),
    )
    const snapshot: PointNeighborhoodSnapshot = {
      generatedAt: new Date().toISOString(),
      sinceDate,
      minOccurrences,
      points: Object.fromEntries([...points.entries()].sort(([a], [b]) => a.localeCompare(b))),
    }
    writeFileSync(SNAPSHOT_PATH, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8')
    logger.info({ points: points.size, sinceDate }, `Bairros limítrofes gravados em ${SNAPSHOT_PATH}`)
  } finally {
    db.close()
  }
}

main().catch((error: unknown) => {
  logger.error({ err: error }, 'Falha ao exportar os bairros limítrofes')
  process.exitCode = 1
})
