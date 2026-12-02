import { logger } from '../lib/logger.js'
import type {
  CollectorRunRepository,
  CollectorSource,
} from '../repositories/collector-run-repository.js'

export interface CollectorResult {
  itemsCount: number
  message: string | null
}

/** Uma fonte do coletor da temporada (B-43). Só guarda dados brutos: nunca decide risco. */
export interface CollectorTask {
  readonly source: CollectorSource
  execute(now: Date): Promise<CollectorResult>
}

/** Intervalos padrão de coleta, em minutos. */
export const DEFAULT_COLLECTOR_INTERVALS_MINUTES: Record<CollectorSource, number> = {
  'cge-floodings': 5,
  'cge-stations': 5,
  'inmet-alerts': 15,
  'issued-forecasts': 60,
  'sigrc-occurrences': 360,
  /** O CEMADEN publica uma leitura a cada 10 min. */
  'cemaden-stations': 10,
  /** Histórico do CGE (B-13): recoleta D-1 e os dias recentes ainda sem cópia final. */
  'cge-history': 360,
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Executa uma coleta e registra o resultado em `collector_runs` (ok ou erro).
 * Nunca lança: a falha de uma fonte não pode derrubar as outras.
 */
export async function runCollectorTask(
  task: CollectorTask,
  runs: CollectorRunRepository,
  nowFn: () => Date = () => new Date(),
): Promise<CollectorResult | null> {
  const startedAt = nowFn()

  try {
    const result = await task.execute(startedAt)
    await runs.record({
      source: task.source,
      startedAt: startedAt.toISOString(),
      finishedAt: nowFn().toISOString(),
      status: 'ok',
      itemsCount: result.itemsCount,
      message: result.message,
    })
    logger.info({ source: task.source, items: result.itemsCount }, result.message ?? 'coleta concluída')
    return result
  } catch (error) {
    const message = toErrorMessage(error)
    try {
      await runs.record({
        source: task.source,
        startedAt: startedAt.toISOString(),
        finishedAt: nowFn().toISOString(),
        status: 'error',
        itemsCount: null,
        message,
      })
    } catch (recordError) {
      logger.error({ err: recordError, source: task.source }, 'Falha ao registrar execução do coletor')
    }
    logger.warn({ source: task.source, err: error }, `Falha na coleta: ${message}`)
    return null
  }
}

/** Próximo instante alinhado ao relógio (ex.: a cada 5 min em :00, :05, :10...). */
export function nextAlignedRun(now: Date, intervalMinutes: number): Date {
  const intervalMs = intervalMinutes * 60_000
  return new Date(Math.floor(now.getTime() / intervalMs) * intervalMs + intervalMs)
}
