import type {
  FloodingMonitorProvider,
  FloodingPoint,
  StationRainfall,
} from '../flooding-monitor-provider.js'
import { CgeSpPagesClient } from './cge-sp-pages.js'
import { parseCgeFloodingPointsHtml, parseCgeStationHtml } from './cge-sp-parser.js'
import { findCgeStationById } from './cge-sp-stations.js'

const DEFAULT_DELTA_WINDOW_MS = 15 * 60 * 1000

interface StationRainfallSample {
  timestampMs: number
  currentPeriodMm: number
}

export interface CgeSpFloodingProviderOptions {
  fetchFn?: typeof fetch
  timeoutMs?: number
  baseUrl?: string
  nowFn?: () => number
  deltaWindowMs?: number
}

export class CgeSpFloodingProvider implements FloodingMonitorProvider {
  readonly providerName = 'cge-sp'

  private readonly pages: CgeSpPagesClient
  private readonly nowFn: () => number
  private readonly deltaWindowMs: number
  private readonly stationHistory = new Map<string, StationRainfallSample[]>()

  constructor(options: CgeSpFloodingProviderOptions = {}) {
    this.pages = new CgeSpPagesClient({
      fetchFn: options.fetchFn,
      timeoutMs: options.timeoutMs,
      baseUrl: options.baseUrl,
    })
    this.nowFn = options.nowFn ?? (() => Date.now())
    this.deltaWindowMs = options.deltaWindowMs ?? DEFAULT_DELTA_WINDOW_MS
  }

  async getFloodingPoints(options?: { cgeDate?: string }): Promise<FloodingPoint[]> {
    const html = await this.pages.fetchFloodingsPage(options?.cgeDate)
    return parseCgeFloodingPointsHtml(html)
  }

  async getStationRainfall(stationId: string): Promise<StationRainfall | null> {
    const html = await this.pages.fetchStationPage(stationId)
    const stationName = findCgeStationById(stationId)?.name ?? null
    const parsed = parseCgeStationHtml(html, stationId, stationName)
    if (!parsed) {
      return null
    }

    return {
      ...parsed,
      recentDeltaMm: this.computeRecentDeltaMm(stationId, parsed.currentPeriodMm),
    }
  }

  private computeRecentDeltaMm(stationId: string, currentPeriodMm: number | null): number | null {
    if (currentPeriodMm === null) {
      return null
    }

    const nowMs = this.nowFn()
    const previousSamples = this.stationHistory.get(stationId) ?? []
    const recentSamples = previousSamples.filter(
      (entry) => nowMs - entry.timestampMs <= this.deltaWindowMs,
    )

    if (recentSamples.length === 0) {
      this.stationHistory.set(stationId, [{ timestampMs: nowMs, currentPeriodMm }])
      return null
    }

    const baseline = recentSamples[0]
    if (currentPeriodMm < baseline.currentPeriodMm) {
      this.stationHistory.set(stationId, [{ timestampMs: nowMs, currentPeriodMm }])
      return null
    }

    const delta = Math.round((currentPeriodMm - baseline.currentPeriodMm) * 100) / 100
    recentSamples.push({ timestampMs: nowMs, currentPeriodMm })
    this.stationHistory.set(stationId, recentSamples)
    return delta
  }
}
