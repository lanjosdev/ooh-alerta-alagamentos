/** Períodos acumulados da base histórica (docs/08 §4.2), contados para trás a partir da referência. */
export const HISTORY_PERIODS = ['6m', '1y', '2y', '3y', '5y'] as const

export type HistoryPeriod = (typeof HISTORY_PERIODS)[number]

/** Dias de cada período (inclui o dia de referência). */
export const HISTORY_PERIOD_DAYS: Record<HistoryPeriod, number> = {
  '6m': 183,
  '1y': 365,
  '2y': 730,
  '3y': 1_095,
  '5y': 1_826,
}

/** Dias com alagamento num trecho (unidade dia-trecho: CGE e SIGRC no mesmo dia contam uma vez). */
export interface SegmentFloodHistory {
  pointId: string
  segmentId: string
  period: HistoryPeriod
  floodDays: number
  /** Dias com ocorrência CGE intransitável no trecho. */
  impassableDays: number
  cgeDays: number
  sigrcDays: number
  /** Último dia com alagamento (YYYY-MM-DD). */
  lastDate: string
}

/** Dias com ocorrência aproximada (sem posição) numa via da área do ponto. */
export interface StreetFloodHistory {
  pointId: string
  street: string
  period: HistoryPeriod
  floodDays: number
  impassableDays: number
  lastDate: string
}

/** Ocorrências CGE do período na área do ponto, por qualidade da localização. */
export interface PointHistoryQuality {
  pointId: string
  period: HistoryPeriod
  trecho: number
  aproximada: number
}

export interface HistoryAggregation {
  computedAt: string
  /** Dia final dos períodos (YYYY-MM-DD). */
  referenceDate: string
  /** Primeiro e último dia com cópia do CGE dentro dos 5 anos. */
  coverageFrom: string | null
  coverageTo: string | null
  /** Dias dos 5 anos sem cópia ok do CGE (lacunas da coleta, não "sem alagamento"). */
  missingDays: number
  locatorVersion: number
  pointsFingerprint: string
}

export interface FloodHistorySnapshot {
  aggregation: HistoryAggregation
  segments: SegmentFloodHistory[]
  streets: StreetFloodHistory[]
  quality: PointHistoryQuality[]
}

export interface FloodHistoryFilter {
  period: HistoryPeriod
  pointId?: string
}

export interface FloodHistoryRepository {
  /** Substitui todos os agregados numa transação. */
  replaceAll(snapshot: FloodHistorySnapshot): Promise<void>
  getAggregation(): Promise<HistoryAggregation | null>
  listSegments(filter: FloodHistoryFilter): Promise<SegmentFloodHistory[]>
  listStreets(filter: FloodHistoryFilter): Promise<StreetFloodHistory[]>
  listQuality(filter: FloodHistoryFilter): Promise<PointHistoryQuality[]>
}
