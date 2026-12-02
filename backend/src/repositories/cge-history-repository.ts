import type { FloodingPointStatus } from '../providers/flooding-monitor-provider.js'
import type { CgeFloodingObservation } from './cge-flooding-snapshot-repository.js'

/** Situação da cópia de um dia do histórico do CGE (`dataBusca`). */
export type CgeHistoryDayStatus = 'ok' | 'erro'

/** Cópia de um dia de `alagamentos.jsp?dataBusca=` (B-13). */
export interface CgeHistoryDay {
  /** Dia pedido (YYYY-MM-DD). */
  referenceDate: string
  fetchedAt: string
  status: CgeHistoryDayStatus
  /** Data que a página devolveu (DD/MM/AAAA); uma data inválida volta para hoje (V-03). */
  returnedDate: string | null
  pointsCount: number
  contentHash: string | null
  errorMessage: string | null
}

/** Ocorrência de um dia do histórico, com a mesma chave do coletor ao vivo. */
export interface CgeHistoryOccurrence {
  occurrenceKey: string
  referenceDate: string
  zone: string
  neighborhood: string
  street: string
  direction: string | null
  reference: string | null
  timeWindow: string | null
  windowStart: string | null
  windowEnd: string | null
  status: FloodingPointStatus
  passable: boolean
  fetchedAt: string
}

export interface SaveCgeHistoryDayInput {
  referenceDate: string
  fetchedAt: string
  returnedDate: string | null
  rawHtml: string
  observations: CgeFloodingObservation[]
}

export interface SaveCgeHistoryDayErrorInput {
  referenceDate: string
  fetchedAt: string
  returnedDate: string | null
  errorMessage: string
}

export interface CgeHistoryRange {
  /** Primeiro dia (YYYY-MM-DD), inclusive. */
  from?: string
  /** Último dia (YYYY-MM-DD), inclusive. */
  to?: string
}

export interface CgeHistoryRepository {
  /** Grava a cópia de um dia e substitui as ocorrências daquele dia (recoleta). */
  saveDay(input: SaveCgeHistoryDayInput): Promise<CgeHistoryDay>
  /**
   * Registra a falha de uma coleta. Um dia que já tem cópia `ok` não perde os dados: a falha de
   * uma recoleta só fica no log.
   */
  saveDayError(input: SaveCgeHistoryDayErrorInput): Promise<CgeHistoryDay>
  getDay(referenceDate: string): Promise<CgeHistoryDay | null>
  listDays(range?: CgeHistoryRange): Promise<CgeHistoryDay[]>
  listOccurrences(range?: CgeHistoryRange): Promise<CgeHistoryOccurrence[]>
  /** HTML bruto guardado do dia, para reprocessar se o parser mudar. */
  getRawHtml(referenceDate: string): Promise<string | null>
}
