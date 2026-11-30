/**
 * Situação do coletor da temporada: linhas por tabela, última execução de cada fonte e
 * lacunas sem coleta nas últimas 24 h.
 *
 *   npm run collect:status
 *   npm run collect:status -- --hours=72
 */
import { parseArgs } from 'node:util'
import { DEFAULT_COLLECTOR_INTERVALS_MINUTES } from '../src/collector/collector-task.js'
import { env } from '../src/env.js'
import { COLLECTOR_SOURCES } from '../src/repositories/collector-run-repository.js'
import { createSqliteRepositories } from '../src/repositories/sqlite/sqlite-repositories.js'
import { openStorageDatabase, resolveStoragePath } from '../src/storage/sqlite-database.js'
import { getStorageTableCounts } from '../src/storage/storage-stats.js'

function writeLine(text = ''): void {
  process.stdout.write(`${text}\n`)
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { hours: { type: 'string', default: '24' } } })
  const hours = Number(values.hours)
  if (!Number.isFinite(hours) || hours <= 0) {
    throw new Error('--hours deve ser um número positivo')
  }

  const db = openStorageDatabase(env.STORAGE_PATH)
  const repositories = createSqliteRepositories(db)
  const now = new Date()
  const since = new Date(now.getTime() - hours * 3_600_000).toISOString()

  try {
    writeLine(`Armazenamento: ${resolveStoragePath(env.STORAGE_PATH)}`)
    writeLine()
    writeLine('Linhas por tabela:')
    for (const { table, total } of getStorageTableCounts(db)) {
      writeLine(`  ${table.padEnd(30)} ${total}`)
    }

    writeLine()
    writeLine(`Fontes (últimas ${hours} h):`)
    for (const source of COLLECTOR_SOURCES) {
      const runs = await repositories.collectorRuns.listBySource(source, { since })
      const okRuns = runs.filter((run) => run.status === 'ok')
      const lastRun = runs.at(-1)
      const gaps = await repositories.collectorRuns.findGaps(
        source,
        DEFAULT_COLLECTOR_INTERVALS_MINUTES[source] * 2,
        { since, until: now.toISOString() },
      )
      writeLine(
        `  ${source.padEnd(18)} ${okRuns.length} ok / ${runs.length - okRuns.length} erro` +
          ` · última: ${lastRun ? `${lastRun.startedAt} (${lastRun.status})` : 'nenhuma'}` +
          ` · lacunas: ${gaps.length}`,
      )
      if (lastRun?.status === 'error' && lastRun.message) {
        writeLine(`      último erro: ${lastRun.message}`)
      }
      for (const gap of gaps.slice(-5)) {
        writeLine(`      sem coleta de ${gap.fromAt} a ${gap.toAt} (${gap.gapMinutes} min)`)
      }
    }
  } finally {
    db.close()
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
})
