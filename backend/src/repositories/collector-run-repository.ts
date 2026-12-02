export const COLLECTOR_SOURCES = [
  'cge-floodings',
  'cge-stations',
  'sigrc-occurrences',
  'inmet-alerts',
  'issued-forecasts',
  'cemaden-stations',
  'cge-history',
] as const

export type CollectorSource = (typeof COLLECTOR_SOURCES)[number]
export type CollectorRunStatus = 'ok' | 'error'

export interface CollectorRunRecord {
  source: CollectorSource
  startedAt: string
  finishedAt: string
  status: CollectorRunStatus
  itemsCount: number | null
  message: string | null
}

export interface CollectorRun extends CollectorRunRecord {
  id: number
}

/** Intervalo sem nenhuma coleta bem-sucedida de uma fonte (máquina desligada, fonte fora do ar etc.). */
export interface CollectorGap {
  source: CollectorSource
  fromAt: string
  toAt: string
  gapMinutes: number
}

export interface CollectorRunRepository {
  record(run: CollectorRunRecord): Promise<void>
  listBySource(
    source: CollectorSource,
    options?: { since?: string; until?: string },
  ): Promise<CollectorRun[]>
  /**
   * Períodos sem coleta bem-sucedida maiores que `maxIntervalMinutes`, entre execuções `ok`
   * consecutivas (e até `until`, quando informado). Nunca inventa dados: só aponta as lacunas.
   */
  findGaps(
    source: CollectorSource,
    maxIntervalMinutes: number,
    options?: { since?: string; until?: string },
  ): Promise<CollectorGap[]>
}
