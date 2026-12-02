import { setTimeout as sleep } from 'node:timers/promises'
import type { CgeSpPagesClient } from '../providers/cge-sp/cge-sp-pages.js'
import {
  parseCgeFloodingPageDate,
  parseCgeFloodingPointsHtml,
} from '../providers/cge-sp/cge-sp-parser.js'
import type { CgeHistoryDay, CgeHistoryRepository } from '../repositories/cge-history-repository.js'
import {
  getSaoPauloTodayIso,
  isoDateToCgeDate,
  resolveSaoPauloOffset,
} from '../utils/temporal.js'
import { toCgeFloodingObservations } from './collect-cge-floodings.js'
import type { CollectorResult, CollectorTask } from './collector-task.js'

/** Intervalo educado entre chamadas ao CGE (robots.txt permite `/v3/`; sem limite publicado). */
export const CGE_HISTORY_DELAY_MS = 2_500
/** Dias recentes que a coleta diária revisa (cobre o notebook desligado por alguns dias). */
export const CGE_HISTORY_LOOKBACK_DAYS = 7
/**
 * Hora (São Paulo) do dia seguinte a partir da qual a cópia de um dia é considerada final:
 * o CGE fecha as janelas com atraso, então a cópia feita na madrugada ainda pode mudar.
 */
export const CGE_HISTORY_FINAL_AFTER_HOUR = 6

const DAY_MS = 86_400_000

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Soma `days` a uma data YYYY-MM-DD (sem fuso: aritmética de calendário). */
export function addDaysIso(dateIso: string, days: number): string {
  return new Date(Date.parse(`${dateIso}T12:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)
}

/** Lista as datas de `fromIso` a `toIso`, inclusive. */
export function listDatesIso(fromIso: string, toIso: string): string[] {
  const dates: string[] = []
  for (let date = fromIso; date <= toIso; date = addDaysIso(date, 1)) {
    dates.push(date)
  }
  return dates
}

/** Instante a partir do qual a cópia de `dateIso` é final (dia seguinte, 06:00 em São Paulo). */
export function finalCopyThreshold(dateIso: string): Date {
  const nextDay = addDaysIso(dateIso, 1)
  const hour = String(CGE_HISTORY_FINAL_AFTER_HOUR).padStart(2, '0')
  const probe = new Date(`${nextDay}T${hour}:00:00Z`)
  return new Date(`${nextDay}T${hour}:00:00${resolveSaoPauloOffset(probe)}`)
}

export function isFinalCopy(day: CgeHistoryDay): boolean {
  return day.status === 'ok' && Date.parse(day.fetchedAt) >= finalCopyThreshold(day.referenceDate).getTime()
}

/**
 * Dias a coletar num intervalo: os que não têm cópia ou têm só erro. Com `refetch`, todos.
 * Dias futuros e o dia de hoje (ainda aberto) ficam de fora.
 */
export function selectDaysToCollect(
  fromIso: string,
  toIso: string,
  existing: readonly CgeHistoryDay[],
  options: { refetch?: boolean } = {},
): string[] {
  const byDate = new Map(existing.map((day) => [day.referenceDate, day]))
  return listDatesIso(fromIso, toIso).filter((date) => {
    if (options.refetch) {
      return true
    }
    return byDate.get(date)?.status !== 'ok'
  })
}

/**
 * Coleta diária (D-1): entre os últimos `lookbackDays` dias, os que ainda não têm cópia final.
 * D-1 é coletado já na madrugada e de novo depois das 06:00, quando a cópia fica final.
 */
export function selectRecentDaysToRecollect(
  now: Date,
  existing: readonly CgeHistoryDay[],
  lookbackDays: number = CGE_HISTORY_LOOKBACK_DAYS,
): string[] {
  const today = getSaoPauloTodayIso(now)
  const byDate = new Map(existing.map((day) => [day.referenceDate, day]))
  return listDatesIso(addDaysIso(today, -lookbackDays), addDaysIso(today, -1)).filter((date) => {
    const day = byDate.get(date)
    return !day || !isFinalCopy(day)
  })
}

export interface CollectCgeHistoryDependencies {
  pages: Pick<CgeSpPagesClient, 'fetchFloodingsPage'>
  repository: CgeHistoryRepository
  nowFn?: () => Date
}

/** Coleta de um dia do histórico do CGE por `dataBusca` (B-13). */
export class CollectCgeHistoryService {
  private readonly nowFn: () => Date

  constructor(private readonly deps: CollectCgeHistoryDependencies) {
    this.nowFn = deps.nowFn ?? (() => new Date())
  }

  /**
   * Busca e guarda um dia. Nunca lança por falha da fonte: devolve o dia com status `erro`.
   * Confere a data devolvida, porque uma data inválida volta silenciosamente para hoje (V-03).
   */
  async collectDay(dateIso: string): Promise<CgeHistoryDay> {
    const cgeDate = isoDateToCgeDate(dateIso)
    const fetchedAt = this.nowFn().toISOString()
    let returnedDate: string | null = null

    try {
      const rawHtml = await this.deps.pages.fetchFloodingsPage(cgeDate)
      returnedDate = parseCgeFloodingPageDate(rawHtml)
      if (returnedDate !== cgeDate) {
        throw new Error(`CGE devolveu a data ${returnedDate ?? 'desconhecida'} em vez de ${cgeDate}`)
      }
      const observations = toCgeFloodingObservations(dateIso, parseCgeFloodingPointsHtml(rawHtml))
      return await this.deps.repository.saveDay({
        referenceDate: dateIso,
        fetchedAt,
        returnedDate,
        rawHtml,
        observations,
      })
    } catch (error) {
      return this.deps.repository.saveDayError({
        referenceDate: dateIso,
        fetchedAt,
        returnedDate,
        errorMessage: toErrorMessage(error),
      })
    }
  }
}

export interface CollectCgeHistoryTaskDependencies extends CollectCgeHistoryDependencies {
  delayMs?: number
  sleepFn?: (ms: number) => Promise<void>
  /**
   * Passo seguinte sobre os dias coletados com sucesso (ex.: localizar as ocorrências, B-14).
   * Uma falha aqui fica registrada na mensagem, sem perder a coleta.
   */
  afterCollect?: (range: { from: string; to: string }) => Promise<string | null>
}

/** Tarefa do coletor da temporada: mantém D-1 e os dias recentes em dia (B-13). */
export class CollectCgeHistoryTask implements CollectorTask {
  readonly source = 'cge-history'

  private readonly service: CollectCgeHistoryService
  private readonly delayMs: number
  private readonly sleepFn: (ms: number) => Promise<void>

  constructor(private readonly deps: CollectCgeHistoryTaskDependencies) {
    this.service = new CollectCgeHistoryService(deps)
    this.delayMs = deps.delayMs ?? CGE_HISTORY_DELAY_MS
    this.sleepFn = deps.sleepFn ?? ((ms) => sleep(ms))
  }

  async execute(now: Date): Promise<CollectorResult> {
    const today = getSaoPauloTodayIso(now)
    const existing = await this.deps.repository.listDays({
      from: addDaysIso(today, -CGE_HISTORY_LOOKBACK_DAYS),
      to: addDaysIso(today, -1),
    })
    const dates = selectRecentDaysToRecollect(now, existing)

    const failures: string[] = []
    let occurrences = 0
    for (const [index, date] of dates.entries()) {
      if (index > 0) {
        await this.sleepFn(this.delayMs)
      }
      const day = await this.service.collectDay(date)
      if (day.status === 'ok') {
        occurrences += day.pointsCount
      } else {
        failures.push(`${date}: ${day.errorMessage ?? 'erro'}`)
      }
    }

    if (dates.length > 0 && failures.length === dates.length) {
      throw new Error(`Histórico do CGE: todas as coletas falharam (${failures.join('; ')})`)
    }

    const collected = dates.length - failures.length
    let followUp: string | null = null
    const firstDate = dates[0]
    const lastDate = dates[dates.length - 1]
    if (collected > 0 && firstDate && lastDate && this.deps.afterCollect) {
      try {
        followUp = await this.deps.afterCollect({ from: firstDate, to: lastDate })
      } catch (error) {
        followUp = `falha no passo seguinte: ${toErrorMessage(error)}`
      }
    }

    return {
      itemsCount: occurrences,
      message:
        dates.length === 0
          ? 'Histórico do CGE: dias recentes já com cópia final'
          : `Histórico do CGE: ${collected} dia(s) coletado(s) (${dates.join(', ')}), ${occurrences} ocorrências${failures.length > 0 ? `; falhas: ${failures.join('; ')}` : ''}${followUp ? `; ${followUp}` : ''}`,
    }
  }
}
