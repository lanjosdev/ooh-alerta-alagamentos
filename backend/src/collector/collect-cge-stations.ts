import { setTimeout as sleep } from 'node:timers/promises'
import type { CgeSpPagesClient } from '../providers/cge-sp/cge-sp-pages.js'
import { parseCgeStationHtml, parseCgeStationListHtml } from '../providers/cge-sp/cge-sp-parser.js'
import { CGE_SP_STATIONS } from '../providers/cge-sp/cge-sp-stations.js'
import type {
  StationReading,
  StationReadingRepository,
} from '../repositories/station-reading-repository.js'
import type { CollectorResult, CollectorTask } from './collector-task.js'

const STATION_LIST_TTL_MS = 24 * 60 * 60 * 1000
const DEFAULT_DELAY_BETWEEN_STATIONS_MS = 500

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Converte o HTML de `estacao.jsp` em leitura, distinguindo página sem chuva e página sem dados. */
export function toStationReading(stationId: string, fetchedAt: string, html: string): StationReading {
  const parsed = parseCgeStationHtml(html, stationId)
  if (!parsed) {
    return {
      stationId,
      fetchedAt,
      status: 'sem-dados',
      currentPeriodMm: null,
      previousPeriodMm: null,
      resetTime: null,
      temperatureC: null,
      humidityPercent: null,
      rawHtml: html,
      errorMessage: null,
    }
  }

  return {
    stationId,
    fetchedAt,
    status: parsed.currentPeriodMm === null ? 'sem-chuva' : 'ok',
    currentPeriodMm: parsed.currentPeriodMm,
    previousPeriodMm: parsed.previousPeriodMm,
    resetTime: parsed.resetTime,
    temperatureC: parsed.temperatureC,
    humidityPercent: parsed.humidityPercent,
    rawHtml: null,
    errorMessage: null,
  }
}

export interface CollectCgeStationsDependencies {
  pages: Pick<CgeSpPagesClient, 'fetchStationPage' | 'fetchStationListPage'>
  repository: StationReadingRepository
  delayBetweenStationsMs?: number
  sleepFn?: (ms: number) => Promise<void>
}

/**
 * Leituras periódicas de todas as estações listadas pelo CGE (base do histórico de chuva
 * observada, V-09, e da calibração). A lista de postos é relida uma vez por dia; se falhar,
 * usa o catálogo da capital.
 */
export class CollectCgeStationsService implements CollectorTask {
  readonly source = 'cge-stations'

  private stationIds: string[] = []
  private stationListFetchedAtMs = 0
  private readonly delayMs: number
  private readonly sleepFn: (ms: number) => Promise<void>

  constructor(private readonly deps: CollectCgeStationsDependencies) {
    this.delayMs = deps.delayBetweenStationsMs ?? DEFAULT_DELAY_BETWEEN_STATIONS_MS
    this.sleepFn = deps.sleepFn ?? ((ms) => sleep(ms))
  }

  async execute(now: Date): Promise<CollectorResult> {
    const stationIds = await this.resolveStationIds(now)
    const fetchedAt = now.toISOString()
    const readings: StationReading[] = []

    for (const [index, stationId] of stationIds.entries()) {
      if (index > 0 && this.delayMs > 0) {
        await this.sleepFn(this.delayMs)
      }
      try {
        const html = await this.deps.pages.fetchStationPage(stationId)
        readings.push(toStationReading(stationId, fetchedAt, html))
      } catch (error) {
        readings.push({
          stationId,
          fetchedAt,
          status: 'erro',
          currentPeriodMm: null,
          previousPeriodMm: null,
          resetTime: null,
          temperatureC: null,
          humidityPercent: null,
          rawHtml: null,
          errorMessage: toErrorMessage(error),
        })
      }
    }

    await this.deps.repository.saveReadings(readings)

    const errors = readings.filter((reading) => reading.status === 'erro').length
    if (readings.length > 0 && errors === readings.length) {
      throw new Error(`Nenhuma estação respondeu (${errors} falhas)`)
    }

    const count = (status: StationReading['status']): number =>
      readings.filter((reading) => reading.status === status).length
    return {
      itemsCount: readings.length,
      message: `Estações: ${count('ok')} com chuva, ${count('sem-chuva')} sem coluna de chuva, ${count('sem-dados')} sem dados, ${errors} com erro`,
    }
  }

  private async resolveStationIds(now: Date): Promise<string[]> {
    const isFresh = now.getTime() - this.stationListFetchedAtMs < STATION_LIST_TTL_MS
    if (this.stationIds.length > 0 && isFresh) {
      return this.stationIds
    }

    try {
      const listed = parseCgeStationListHtml(await this.deps.pages.fetchStationListPage())
      if (listed.length > 0) {
        this.stationIds = listed.map((station) => station.id)
        this.stationListFetchedAtMs = now.getTime()
        return this.stationIds
      }
    } catch {
      // Sem a lista, segue com o catálogo da capital e tenta de novo no próximo ciclo.
    }

    return this.stationIds.length > 0 ? this.stationIds : CGE_SP_STATIONS.map((station) => station.id)
  }
}
