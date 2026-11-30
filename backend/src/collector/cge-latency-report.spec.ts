import { describe, expect, it } from 'vitest'
import type { TrackedCgeOccurrence } from '../repositories/cge-flooding-snapshot-repository.js'
import { buildCgeLatencyReport, isContinuouslyCovered } from './cge-latency-report.js'

function runsEvery5Minutes(fromIso: string, count: number): string[] {
  const start = Date.parse(fromIso)
  return Array.from({ length: count }, (_, index) => new Date(start + index * 5 * 60_000).toISOString())
}

function buildOccurrence(overrides: Partial<TrackedCgeOccurrence> = {}): TrackedCgeOccurrence {
  return {
    occurrenceKey: 'k1',
    referenceDate: '2026-12-01',
    zone: 'Zona Sul',
    neighborhood: 'Moema',
    street: 'AV IBIRAPUERA',
    direction: null,
    reference: null,
    // 14:30 em São Paulo (UTC-3) = 17:30Z
    windowStart: '14:30',
    windowEnd: '15:10',
    timeWindowFirst: 'Desde 14:30',
    timeWindowLast: 'De 14:30 a 15:10',
    statusFirst: 'ativo-transitavel',
    statusLast: 'inativo-transitavel',
    firstSeenAt: '2026-12-01T17:50:00.000Z',
    lastSeenAt: '2026-12-01T19:00:00.000Z',
    firstInactiveAt: '2026-12-01T18:40:00.000Z',
    ...overrides,
  }
}

describe('isContinuouslyCovered', () => {
  const runs = [0, 5, 10, 30, 35].map((minute) => minute * 60_000)

  it('exige coleta antes do início e nenhuma lacuna até o fim', () => {
    expect(isContinuouslyCovered(runs, 1 * 60_000, 10 * 60_000, 15 * 60_000)).toBe(true)
    expect(isContinuouslyCovered(runs, 1 * 60_000, 35 * 60_000, 15 * 60_000)).toBe(false)
    expect(isContinuouslyCovered(runs, -60 * 60_000, 5 * 60_000, 15 * 60_000)).toBe(false)
  })
})

describe('buildCgeLatencyReport', () => {
  it('mede o atraso de registro e de encerramento com coleta contínua', () => {
    const runs = runsEvery5Minutes('2026-12-01T17:00:00.000Z', 30)
    const report = buildCgeLatencyReport([buildOccurrence()], runs, 15)

    expect(report.entries[0]).toMatchObject({
      registrationDelayMinutes: 20,
      closingDelayMinutes: 30,
      registrationMeasurable: true,
      closingMeasurable: true,
    })
    expect(report.registration).toEqual({ count: 1, medianMinutes: 20, p90Minutes: 20, maxMinutes: 20 })
    expect(report.closing?.medianMinutes).toBe(30)
  })

  it('exclui das estatísticas as ocorrências com lacuna de coleta', () => {
    const runs = ['2026-12-01T17:50:00.000Z', '2026-12-01T18:40:00.000Z']
    const report = buildCgeLatencyReport([buildOccurrence()], runs, 15)

    expect(report.entries[0].registrationMeasurable).toBe(false)
    expect(report.registration).toBeNull()
    expect(report.closing).toBeNull()
  })
})
