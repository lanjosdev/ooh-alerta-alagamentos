/**
 * Base histórica do CGE (B-13): coleta `alagamentos.jsp?dataBusca=` dia a dia e guarda no SQLite.
 *
 *   npm run history:collect-cge                                  # últimos 5 anos até ontem
 *   npm run history:collect-cge -- --from=2021-12-01 --to=2026-12-01
 *   npm run history:collect-cge -- --from=2026-01-27 --to=2026-01-27 --refetch
 *
 * Retomável: pula os dias que já têm cópia `ok` (a não ser com --refetch) e refaz os que deram
 * erro. Usa só `/v3/` (robots.txt do CGE) com intervalo educado entre chamadas (--delay-ms,
 * padrão 2500). Confere a data devolvida pela página (V-03). Ctrl+C encerra depois do dia em
 * andamento; a próxima execução continua de onde parou.
 */
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import {
  addDaysIso,
  CGE_HISTORY_DELAY_MS,
  CollectCgeHistoryService,
  selectDaysToCollect,
} from '../src/collector/collect-cge-history.js'
import { env } from '../src/env.js'
import { logger } from '../src/lib/logger.js'
import { CgeSpPagesClient } from '../src/providers/cge-sp/cge-sp-pages.js'
import { createSqliteRepositories } from '../src/repositories/sqlite/sqlite-repositories.js'
import { openStorageDatabase, resolveStoragePath } from '../src/storage/sqlite-database.js'
import { getSaoPauloTodayIso, isValidCalendarDate } from '../src/utils/temporal.js'

const DEFAULT_YEARS = 5
const PROGRESS_EVERY_DAYS = 25

function parseDate(value: string | undefined, fallback: string, flag: string): string {
  const date = value ?? fallback
  if (!isValidCalendarDate(date)) {
    throw new Error(`${flag} deve ser uma data YYYY-MM-DD válida`)
  }
  return date
}

function parseDelay(value: string | undefined): number {
  if (value === undefined) {
    return CGE_HISTORY_DELAY_MS
  }
  const delay = Number(value)
  if (!Number.isInteger(delay) || delay < 1_000) {
    throw new Error('--delay-ms deve ser um inteiro ≥ 1000 (intervalo educado com o CGE)')
  }
  return delay
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      from: { type: 'string' },
      to: { type: 'string' },
      refetch: { type: 'boolean', default: false },
      'delay-ms': { type: 'string' },
    },
  })

  const yesterday = addDaysIso(getSaoPauloTodayIso(), -1)
  const to = parseDate(values.to, yesterday, '--to')
  const from = parseDate(values.from, addDaysIso(to, -(DEFAULT_YEARS * 365 + 1)), '--from')
  if (from > to) {
    throw new Error('--from deve ser anterior ou igual a --to')
  }
  if (to > yesterday) {
    throw new Error(`--to vai até ontem (${yesterday}): o dia de hoje ainda está aberto`)
  }
  const delayMs = parseDelay(values['delay-ms'])

  const db = openStorageDatabase(env.STORAGE_PATH)
  const repositories = createSqliteRepositories(db)
  const service = new CollectCgeHistoryService({
    pages: new CgeSpPagesClient(),
    repository: repositories.cgeHistory,
  })

  const controller = new AbortController()
  const stop = (): void => {
    if (!controller.signal.aborted) {
      logger.info('Encerrando depois do dia em andamento...')
      controller.abort()
    }
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)

  const startedAt = new Date()
  let collected = 0
  let occurrences = 0
  const failures: string[] = []

  try {
    const existing = await repositories.cgeHistory.listDays({ from, to })
    const todo = selectDaysToCollect(from, to, existing, { refetch: values.refetch })
    logger.info(
      {
        storagePath: resolveStoragePath(env.STORAGE_PATH),
        from,
        to,
        alreadyOk: existing.filter((day) => day.status === 'ok').length,
        toCollect: todo.length,
        delayMs,
        estimatedMinutes: Math.round((todo.length * (delayMs + 2_000)) / 60_000),
      },
      'Coleta do histórico do CGE iniciada',
    )

    for (const [index, date] of todo.entries()) {
      if (controller.signal.aborted) {
        break
      }
      if (index > 0) {
        try {
          await sleep(delayMs, undefined, { signal: controller.signal })
        } catch {
          break
        }
      }

      const day = await service.collectDay(date)
      if (day.status === 'ok') {
        collected += 1
        occurrences += day.pointsCount
      } else {
        failures.push(`${date}: ${day.errorMessage ?? 'erro'}`)
        logger.warn({ date, error: day.errorMessage }, 'Falha ao coletar o dia')
      }

      if ((index + 1) % PROGRESS_EVERY_DAYS === 0 || index + 1 === todo.length) {
        logger.info(
          { done: index + 1, total: todo.length, collected, failures: failures.length, occurrences },
          `Histórico do CGE: ${index + 1}/${todo.length} dias (até ${date})`,
        )
      }
    }

    const interrupted = controller.signal.aborted
    const message = `Histórico do CGE ${from}..${to}: ${collected} dia(s) coletado(s), ${occurrences} ocorrências, ${failures.length} falha(s)${interrupted ? ', interrompido' : ''}`
    await repositories.collectorRuns.record({
      source: 'cge-history',
      startedAt: startedAt.toISOString(),
      finishedAt: new Date().toISOString(),
      status: failures.length > 0 && collected === 0 ? 'error' : 'ok',
      itemsCount: occurrences,
      message,
    })
    logger.info({ failures: failures.slice(0, 20) }, message)
    if (failures.length > 0) {
      process.exitCode = 1
    }
  } finally {
    db.close()
  }
}

main().catch((error: unknown) => {
  logger.error({ err: error }, 'Falha na coleta do histórico do CGE')
  process.exitCode = 1
})
