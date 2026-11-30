import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import {
  PROVISIONAL_PROXIMITY_RULE,
  PROVISIONAL_SCENARIO_THRESHOLDS,
  type ScenarioThresholds,
} from './provisional-thresholds.js'
import type { ScenarioRunResult } from './run-reference-scenarios.js'
import { sumScenarioMetrics, type ScenarioTotals } from './scenario-metrics.js'

export const REFERENCE_BASELINE_PATH = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'reference-baseline.json',
)

const totalsSchema = z.object({
  steps: z.number(),
  attentionOrAboveSteps: z.number(),
  fatiguePercent: z.number(),
  alertEpisodes: z.number(),
  occurrences: z.number(),
  hits: z.number(),
  misses: z.number(),
  falseAlarms: z.number(),
})

const assetMetricsSchema = z.object({
  assetId: z.string(),
  cgeMonitored: z.boolean(),
  steps: z.number(),
  attentionOrAboveSteps: z.number(),
  fatiguePercent: z.number(),
  alertEpisodes: z.number(),
  occurrences: z.number(),
  hits: z.number(),
  misses: z.number(),
  falseAlarms: z.number(),
  leadTimesMinutes: z.array(z.number()),
})

const baselineSchema = z.object({
  description: z.string(),
  thresholds: z.record(z.string(), z.union([z.number(), z.string()])),
  proximityRule: z.string(),
  totals: totalsSchema,
  scenarios: z.array(
    z.object({
      date: z.string(),
      category: z.string(),
      totals: totalsSchema,
      metrics: z.array(assetMetricsSchema),
    }),
  ),
})

export type ReferenceBaseline = z.infer<typeof baselineSchema>

/** Métricas que não podem piorar entre etapas (docs/11 §8). */
export const NON_REGRESSION_METRICS = ['falseAlarms', 'misses', 'attentionOrAboveSteps'] as const

export interface MetricRegression {
  scope: string
  metric: (typeof NON_REGRESSION_METRICS)[number]
  baseline: number
  current: number
}

export function buildBaseline(
  results: ScenarioRunResult[],
  thresholds: ScenarioThresholds = PROVISIONAL_SCENARIO_THRESHOLDS,
): ReferenceBaseline {
  return {
    description:
      'Baseline dos cenários de referência (B-35). Valores provisórios (DEC-22). Regravar com `npm run scenarios:report -- --update-baseline` ao fechar uma etapa.',
    thresholds: { ...thresholds },
    proximityRule: PROVISIONAL_PROXIMITY_RULE,
    totals: sumScenarioMetrics(results.flatMap((result) => result.metrics)),
    scenarios: results.map((result) => ({
      date: result.scenario.date,
      category: result.scenario.category,
      totals: sumScenarioMetrics(result.metrics),
      metrics: result.metrics,
    })),
  }
}

export function readBaseline(file: string = REFERENCE_BASELINE_PATH): ReferenceBaseline | null {
  if (!existsSync(file)) {
    return null
  }
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
  return baselineSchema.parse(parsed)
}

export function writeBaseline(baseline: ReferenceBaseline, file: string = REFERENCE_BASELINE_PATH): void {
  writeFileSync(file, `${JSON.stringify(baseline, null, 2)}\n`, 'utf8')
}

function compareTotals(scope: string, baseline: ScenarioTotals, current: ScenarioTotals): MetricRegression[] {
  return NON_REGRESSION_METRICS.filter((metric) => current[metric] > baseline[metric]).map((metric) => ({
    scope,
    metric,
    baseline: baseline[metric],
    current: current[metric],
  }))
}

/**
 * Regra de regressão: falso alarme, alerta perdido e cansaço de alerta não pioram — no total e
 * em cada dia de cenário presente na baseline.
 */
export function findRegressions(baseline: ReferenceBaseline, current: ReferenceBaseline): MetricRegression[] {
  const regressions = compareTotals('total', baseline.totals, current.totals)
  for (const baselineScenario of baseline.scenarios) {
    const currentScenario = current.scenarios.find((item) => item.date === baselineScenario.date)
    if (currentScenario) {
      regressions.push(...compareTotals(baselineScenario.date, baselineScenario.totals, currentScenario.totals))
    }
  }
  return regressions
}
