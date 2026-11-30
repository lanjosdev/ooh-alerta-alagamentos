import type { TrackedCgeOccurrence } from '../repositories/cge-flooding-snapshot-repository.js'
import { formatSaoPauloIsoTimestamp } from '../utils/temporal.js'

export interface CgeLatencyEntry {
  occurrenceKey: string
  referenceDate: string
  neighborhood: string
  street: string
  windowStart: string | null
  windowEnd: string | null
  firstSeenAt: string
  firstInactiveAt: string | null
  /** Minutos entre o início oficial da janela e a primeira cópia em que a ocorrência apareceu. */
  registrationDelayMinutes: number | null
  /** Minutos entre o fim oficial da janela e a primeira cópia com status inativo. */
  closingDelayMinutes: number | null
  /** O coletor rodou sem lacunas do início da janela até a primeira aparição. */
  registrationMeasurable: boolean
  closingMeasurable: boolean
}

export interface DelayStatistics {
  count: number
  medianMinutes: number
  p90Minutes: number
  maxMinutes: number
}

export interface CgeLatencyReport {
  entries: CgeLatencyEntry[]
  registration: DelayStatistics | null
  closing: DelayStatistics | null
}

function toMs(iso: string): number {
  return Date.parse(iso)
}

function windowInstantMs(referenceDate: string, hm: string | null): number | null {
  if (!hm) {
    return null
  }
  const ms = toMs(formatSaoPauloIsoTimestamp(referenceDate, hm))
  return Number.isNaN(ms) ? null : ms
}

/**
 * Verdadeiro quando existe coleta bem-sucedida até `maxGapMs` antes de `fromMs` e nenhuma
 * lacuna maior que `maxGapMs` entre as coletas até `toMs`.
 */
export function isContinuouslyCovered(
  sortedRunMs: number[],
  fromMs: number,
  toMs: number,
  maxGapMs: number,
): boolean {
  const relevant = sortedRunMs.filter((runMs) => runMs <= toMs)
  const anchorIndex = relevant.findLastIndex((runMs) => runMs <= fromMs)
  if (anchorIndex < 0 || fromMs - relevant[anchorIndex] > maxGapMs) {
    return false
  }
  for (let index = anchorIndex + 1; index < relevant.length; index += 1) {
    if (relevant[index] - relevant[index - 1] > maxGapMs) {
      return false
    }
  }
  return toMs - relevant[relevant.length - 1] <= maxGapMs
}

function percentile(sortedValues: number[], fraction: number): number {
  const index = Math.min(sortedValues.length - 1, Math.ceil(fraction * sortedValues.length) - 1)
  return sortedValues[Math.max(0, index)]
}

function summarize(values: number[]): DelayStatistics | null {
  if (values.length === 0) {
    return null
  }
  const sorted = [...values].sort((a, b) => a - b)
  return {
    count: sorted.length,
    medianMinutes: percentile(sorted, 0.5),
    p90Minutes: percentile(sorted, 0.9),
    maxMinutes: sorted[sorted.length - 1],
  }
}

/**
 * Atraso de registro e de encerramento do CGE (V-01), a partir das cópias periódicas de
 * `alagamentos.jsp`. Só entram nas estatísticas as ocorrências cobertas por coleta contínua.
 */
export function buildCgeLatencyReport(
  occurrences: TrackedCgeOccurrence[],
  okRunStartedAt: string[],
  maxGapMinutes: number,
): CgeLatencyReport {
  const runMs = okRunStartedAt.map(toMs).sort((a, b) => a - b)
  const maxGapMs = maxGapMinutes * 60_000

  const entries = occurrences.map((occurrence): CgeLatencyEntry => {
    const firstSeenMs = toMs(occurrence.firstSeenAt)
    const startMs = windowInstantMs(occurrence.referenceDate, occurrence.windowStart)
    const endMs = windowInstantMs(occurrence.referenceDate, occurrence.windowEnd)
    const inactiveMs = occurrence.firstInactiveAt ? toMs(occurrence.firstInactiveAt) : null

    const registrationDelayMinutes =
      startMs === null ? null : Math.round((firstSeenMs - startMs) / 60_000)
    const closingDelayMinutes =
      endMs === null || inactiveMs === null ? null : Math.round((inactiveMs - endMs) / 60_000)

    return {
      occurrenceKey: occurrence.occurrenceKey,
      referenceDate: occurrence.referenceDate,
      neighborhood: occurrence.neighborhood,
      street: occurrence.street,
      windowStart: occurrence.windowStart,
      windowEnd: occurrence.windowEnd,
      firstSeenAt: occurrence.firstSeenAt,
      firstInactiveAt: occurrence.firstInactiveAt,
      registrationDelayMinutes,
      closingDelayMinutes,
      registrationMeasurable:
        startMs !== null && isContinuouslyCovered(runMs, startMs, firstSeenMs, maxGapMs),
      closingMeasurable:
        endMs !== null &&
        inactiveMs !== null &&
        isContinuouslyCovered(runMs, endMs, inactiveMs, maxGapMs),
    }
  })

  return {
    entries,
    registration: summarize(
      entries
        .filter((entry) => entry.registrationMeasurable && entry.registrationDelayMinutes !== null)
        .map((entry) => entry.registrationDelayMinutes ?? 0),
    ),
    closing: summarize(
      entries
        .filter((entry) => entry.closingMeasurable && entry.closingDelayMinutes !== null)
        .map((entry) => entry.closingDelayMinutes ?? 0),
    ),
  }
}
