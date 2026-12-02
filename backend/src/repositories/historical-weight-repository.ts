/** Peso histórico calculado (B-17), por ponto preparado ou por região monitorada. */
export interface HistoricalWeight {
  scope: 'ponto' | 'regiao'
  subjectId: string
  /** De 0,75 (sem registro, C11) a 1. Só desloca o `riskScore`, nunca o nível. */
  weight: number
  /** Dias que deram origem ao peso (dias-trecho no ponto; dias com ocorrência na região). */
  basisDays: number
  latitude: number
  longitude: number
  computedAt: string
}

export interface HistoricalWeightRepository {
  /** Substitui todos os pesos numa transação. */
  replaceAll(weights: readonly HistoricalWeight[]): Promise<void>
  listAll(): Promise<HistoricalWeight[]>
}
