/**
 * - `ok`: página com a coluna de chuva lida.
 * - `sem-chuva`: página válida, mas sem a coluna de chuva (ex.: pluviômetro fora do ar).
 * - `sem-dados`: página sem a tabela de instrumentos (HTML guardado para diagnóstico).
 * - `erro`: falha de rede/HTTP.
 */
export type StationReadingStatus = 'ok' | 'sem-chuva' | 'sem-dados' | 'erro'

export interface StationReading {
  stationId: string
  fetchedAt: string
  status: StationReadingStatus
  currentPeriodMm: number | null
  previousPeriodMm: number | null
  resetTime: string | null
  temperatureC: number | null
  humidityPercent: number | null
  rawHtml: string | null
  errorMessage: string | null
}

export interface StationReadingRepository {
  saveReadings(readings: StationReading[]): Promise<void>
  listReadings(filter?: {
    stationId?: string
    since?: string
    until?: string
  }): Promise<StationReading[]>
}
