import { describe, expect, it } from 'vitest'
import { buildBaseline, findRegressions } from './reference-baseline.js'
import type { ScenarioRunResult } from './run-reference-scenarios.js'
import type { ScenarioAssetMetrics } from './scenario-metrics.js'

function metrics(overrides: Partial<ScenarioAssetMetrics> = {}): ScenarioAssetMetrics {
  return {
    assetId: 'a',
    cgeMonitored: true,
    steps: 96,
    attentionOrAboveSteps: 10,
    fatiguePercent: 10.4,
    alertEpisodes: 1,
    occurrences: 1,
    hits: 1,
    misses: 0,
    falseAlarms: 0,
    leadTimesMinutes: [0],
    ...overrides,
  }
}

function result(date: string, items: ScenarioAssetMetrics[]): ScenarioRunResult {
  return { scenario: { date, category: 'alagamento', description: '' }, metrics: items, positionedMetrics: [] }
}

describe('findRegressions', () => {
  it('aponta piora no total e no dia, e ignora melhoras', () => {
    const baseline = buildBaseline([result('2026-01-15', [metrics()]), result('2026-02-01', [metrics()])])
    const current = buildBaseline([
      result('2026-01-15', [metrics({ falseAlarms: 1, attentionOrAboveSteps: 5 })]),
      result('2026-02-01', [metrics({ misses: 0, attentionOrAboveSteps: 2 })]),
    ])

    expect(findRegressions(baseline, current)).toEqual([
      { scope: 'total', metric: 'falseAlarms', baseline: 0, current: 1 },
      { scope: '2026-01-15', metric: 'falseAlarms', baseline: 0, current: 1 },
    ])
  })

  it('não aponta nada quando as métricas são iguais', () => {
    const baseline = buildBaseline([result('2026-01-15', [metrics()])])
    expect(findRegressions(baseline, baseline)).toEqual([])
  })
})
