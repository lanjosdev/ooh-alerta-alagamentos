import { describe, expect, it } from 'vitest'
import type { SeverityLevel } from '../services/alerts/alert-types.js'
import { PROVISIONAL_SCENARIO_THRESHOLDS } from './provisional-thresholds.js'
import { computeScenarioAssetMetrics, sumScenarioMetrics, type ScenarioStep } from './scenario-metrics.js'

function buildDay(levelsByHour: Record<number, SeverityLevel>): ScenarioStep[] {
  const steps: ScenarioStep[] = []
  for (let minute = 0; minute < 24 * 60; minute += 15) {
    steps.push({ minute, severityLevel: levelsByHour[Math.floor(minute / 60)] ?? 0 })
  }
  return steps
}

describe('computeScenarioAssetMetrics', () => {
  it('conta acerto com antecedência, alerta perdido e falso alarme', () => {
    const metrics = computeScenarioAssetMetrics({
      assetId: 'a',
      cgeMonitored: true,
      // ALERTA das 13h às 14h59 (antes da ocorrência das 14:30) e ALERTA às 20h sem ocorrência.
      steps: buildDay({ 13: 2, 14: 2, 15: 1, 20: 2 }),
      occurrences: [
        { street: 'AV X', startMinute: 14 * 60 + 30, endMinute: 15 * 60 + 10, impassable: false },
        { street: 'AV Y', startMinute: 17 * 60, endMinute: 17 * 60 + 40, impassable: true },
      ],
      thresholds: PROVISIONAL_SCENARIO_THRESHOLDS,
    })

    expect(metrics.hits).toBe(1)
    expect(metrics.leadTimesMinutes).toEqual([90])
    expect(metrics.misses).toBe(1)
    expect(metrics.alertEpisodes).toBe(2)
    expect(metrics.falseAlarms).toBe(1)
    expect(metrics.attentionOrAboveSteps).toBe(16)
    expect(metrics.fatiguePercent).toBe(16.7)
  })

  it('não conta falso alarme onde o CGE não monitora', () => {
    const metrics = computeScenarioAssetMetrics({
      assetId: 'b',
      cgeMonitored: false,
      steps: buildDay({ 20: 2 }),
      occurrences: [],
      thresholds: PROVISIONAL_SCENARIO_THRESHOLDS,
    })

    expect(metrics.alertEpisodes).toBe(1)
    expect(metrics.falseAlarms).toBe(0)
  })

  it('aceita o alerta no passo seguinte ao início oficial (antecedência negativa)', () => {
    const metrics = computeScenarioAssetMetrics({
      assetId: 'c',
      cgeMonitored: true,
      steps: buildDay({}).map((step) =>
        step.minute >= 14 * 60 + 30 && step.minute <= 15 * 60 ? { ...step, severityLevel: 3 } : step,
      ),
      occurrences: [{ street: 'AV X', startMinute: 14 * 60 + 20, endMinute: 15 * 60, impassable: true }],
      thresholds: PROVISIONAL_SCENARIO_THRESHOLDS,
    })

    expect(metrics.hits).toBe(1)
    expect(metrics.leadTimesMinutes).toEqual([-10])
    expect(metrics.falseAlarms).toBe(0)
  })
})

describe('sumScenarioMetrics', () => {
  it('soma os pontos e recalcula o cansaço total', () => {
    const base = computeScenarioAssetMetrics({
      assetId: 'a',
      cgeMonitored: true,
      steps: buildDay({ 0: 1 }),
      occurrences: [],
      thresholds: PROVISIONAL_SCENARIO_THRESHOLDS,
    })
    const totals = sumScenarioMetrics([base, { ...base, assetId: 'b', attentionOrAboveSteps: 0 }])

    expect(totals.steps).toBe(192)
    expect(totals.attentionOrAboveSteps).toBe(4)
    expect(totals.fatiguePercent).toBe(2.1)
  })
})
