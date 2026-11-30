/**
 * Leitura de um pluviômetro do CEMADEN guardada pelo coletor da temporada (B-48).
 * Uma linha por medição: o mesmo `measuredAt` lido de novo (posto parado ou ciclo mais curto
 * que o do CEMADEN) não duplica.
 */
export interface CemadenReading {
  stationId: string
  /** Horário da medição publicado pelo CEMADEN (ISO-8601, UTC). */
  measuredAt: string
  /** Horário da coleta (ISO-8601). */
  fetchedAt: string
  /** Chuva da última leitura (janela de 10 min), em mm. */
  lastValueMm: number | null
  acc1hMm: number | null
  acc3hMm: number | null
  acc6hMm: number | null
  acc12hMm: number | null
  acc24hMm: number | null
  acc48hMm: number | null
  acc72hMm: number | null
  acc96hMm: number | null
}

export interface CemadenReadingRepository {
  /** Guarda as leituras novas e devolve quantas eram inéditas. */
  saveReadings(readings: CemadenReading[]): Promise<{ newCount: number }>
  listReadings(filter?: {
    stationId?: string
    since?: string
    until?: string
  }): Promise<CemadenReading[]>
}
