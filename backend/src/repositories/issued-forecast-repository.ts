import type { RegionForecast } from '../providers/forecast-provider.js'

/** Previsão como foi emitida no momento da coleta (não a série histórica "colada"). */
export interface IssuedForecast {
  assetId: string
  latitude: number
  longitude: number
  issuedAt: string
  forecast: RegionForecast
}

export interface IssuedForecastRepository {
  /** Idempotente por (`assetId`, `issuedAt`). */
  saveForecast(input: IssuedForecast): Promise<void>
  listForecasts(filter?: {
    assetId?: string
    since?: string
    until?: string
  }): Promise<IssuedForecast[]>
}
