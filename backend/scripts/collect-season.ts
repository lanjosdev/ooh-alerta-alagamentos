/**
 * Coletor da temporada de chuvas (B-43 + B-01): guarda dados brutos, sem decidir nada.
 *
 *   npm run collect:season                         # laço contínuo com os intervalos padrão
 *   npm run collect:season -- --once               # uma passada por fonte (Agendador de Tarefas)
 *   npm run collect:season -- --only=cge-floodings,cge-stations
 *   npm run collect:season -- --interval=cge-stations=10
 *
 * O arquivo SQLite vem de STORAGE_PATH (padrão ./data/ooh-alerta.sqlite, relativo a backend/).
 */
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import {
  DEFAULT_COLLECTOR_INTERVALS_MINUTES,
  nextAlignedRun,
  runCollectorTask,
  type CollectorTask,
} from '../src/collector/collector-task.js'
import { createSeasonCollectorTasks } from '../src/collector/create-season-collector.js'
import { env } from '../src/env.js'
import { logger } from '../src/lib/logger.js'
import {
  COLLECTOR_SOURCES,
  type CollectorRunRepository,
  type CollectorSource,
} from '../src/repositories/collector-run-repository.js'
import { createSqliteRepositories } from '../src/repositories/sqlite/sqlite-repositories.js'
import { openStorageDatabase, resolveStoragePath } from '../src/storage/sqlite-database.js'

function isCollectorSource(value: string): value is CollectorSource {
  return COLLECTOR_SOURCES.some((source) => source === value)
}

function parseSources(raw: string | undefined): CollectorSource[] {
  if (!raw) {
    return [...COLLECTOR_SOURCES]
  }
  const sources = raw.split(',').map((item) => item.trim()).filter(Boolean)
  const invalid = sources.filter((source) => !isCollectorSource(source))
  if (invalid.length > 0) {
    throw new Error(`Fonte(s) desconhecida(s): ${invalid.join(', ')}. Use: ${COLLECTOR_SOURCES.join(', ')}`)
  }
  return sources.filter(isCollectorSource)
}

function parseIntervals(raw: string[] | undefined): Record<CollectorSource, number> {
  const intervals = { ...DEFAULT_COLLECTOR_INTERVALS_MINUTES }
  for (const entry of raw ?? []) {
    const [source, minutesText] = entry.split('=')
    const minutes = Number(minutesText)
    if (!source || !isCollectorSource(source) || !Number.isInteger(minutes) || minutes < 1) {
      throw new Error(`Intervalo inválido "${entry}". Use --interval=<fonte>=<minutos>`)
    }
    intervals[source] = minutes
  }
  return intervals
}

async function loopTask(
  task: CollectorTask,
  intervalMinutes: number,
  runs: CollectorRunRepository,
  signal: AbortSignal,
): Promise<void> {
  while (!signal.aborted) {
    await runCollectorTask(task, runs)
    const waitMs = Math.max(0, nextAlignedRun(new Date(), intervalMinutes).getTime() - Date.now())
    try {
      await sleep(waitMs, undefined, { signal })
    } catch {
      return
    }
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      once: { type: 'boolean', default: false },
      only: { type: 'string' },
      interval: { type: 'string', multiple: true },
    },
  })

  const sources = parseSources(values.only)
  const intervals = parseIntervals(values.interval)
  const storagePath = resolveStoragePath(env.STORAGE_PATH)
  const db = openStorageDatabase(env.STORAGE_PATH)
  const repositories = createSqliteRepositories(db)
  const tasks = createSeasonCollectorTasks(repositories)

  logger.info(
    {
      storagePath,
      once: values.once,
      sources: Object.fromEntries(sources.map((source) => [source, `${intervals[source]} min`])),
    },
    'Coletor da temporada iniciado',
  )

  try {
    if (values.once) {
      for (const source of sources) {
        await runCollectorTask(tasks[source], repositories.collectorRuns)
      }
      return
    }

    const controller = new AbortController()
    const stop = (): void => {
      if (!controller.signal.aborted) {
        logger.info('Encerrando o coletor após as coletas em andamento...')
        controller.abort()
      }
    }
    process.on('SIGINT', stop)
    process.on('SIGTERM', stop)

    await Promise.all(
      sources.map((source) =>
        loopTask(tasks[source], intervals[source], repositories.collectorRuns, controller.signal),
      ),
    )
  } finally {
    db.close()
    logger.info('Coletor encerrado')
  }
}

main().catch((error: unknown) => {
  logger.error({ err: error }, 'Falha ao executar o coletor da temporada')
  process.exitCode = 1
})
