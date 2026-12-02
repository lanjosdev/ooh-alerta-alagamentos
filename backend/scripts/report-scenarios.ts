/**
 * Cenários de referência (B-35): roda o replay de todos os dias do manifesto, imprime as métricas
 * do docs/11 §8 e compara com a baseline.
 *
 *   npm run scenarios:report
 *   npm run scenarios:report -- --update-baseline   # ao fechar uma etapa, conscientemente
 */
import { parseArgs } from 'node:util'
import {
  buildBaseline,
  findRegressions,
  readBaseline,
  REFERENCE_BASELINE_PATH,
  writeBaseline,
} from '../src/scenarios/reference-baseline.js'
import { REFERENCE_SCENARIOS } from '../src/scenarios/reference-scenarios.js'
import { runReferenceScenarios } from '../src/scenarios/run-reference-scenarios.js'
import { sumScenarioMetrics, type ScenarioTotals } from '../src/scenarios/scenario-metrics.js'

function writeLine(text = ''): void {
  process.stdout.write(`${text}\n`)
}

function formatTotals(totals: ScenarioTotals): string {
  return (
    `ocorrências ${totals.occurrences} · acertos ${totals.hits} · perdidos ${totals.misses}` +
    ` · falsos alarmes ${totals.falseAlarms} · episódios de alerta ${totals.alertEpisodes}` +
    ` · cansaço ${totals.fatiguePercent}%`
  )
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { 'update-baseline': { type: 'boolean', default: false } },
  })

  const results = await runReferenceScenarios(REFERENCE_SCENARIOS)
  const current = buildBaseline(results)

  for (const scenario of current.scenarios) {
    writeLine(`${scenario.date} [${scenario.category}] ${formatTotals(scenario.totals)}`)
    for (const metric of scenario.metrics) {
      const lead = metric.leadTimesMinutes.length > 0 ? ` · antecedência ${metric.leadTimesMinutes.join('/')} min` : ''
      writeLine(
        `    ${metric.assetId.padEnd(30)} ocorr ${metric.occurrences} · acerto ${metric.hits} · perdido ${metric.misses}` +
          ` · falso ${metric.falseAlarms} · cansaço ${metric.fatiguePercent}%${lead}`,
      )
    }
  }
  writeLine()
  writeLine(`TOTAL ${formatTotals(current.totals)}`)

  // Informativo (B-14): a régua da regressão continua no Y atual até a etapa 4 (docs/11 §8.1).
  const positioned = sumScenarioMetrics(results.flatMap((result) => result.positionedMetrics))
  writeLine(`Y por posição (informativo, ocorrência no trecho a até o raio): ${formatTotals(positioned)}`)

  const baseline = readBaseline()
  if (values['update-baseline']) {
    writeBaseline(current)
    writeLine(`Baseline regravada em ${REFERENCE_BASELINE_PATH}`)
    return
  }
  if (!baseline) {
    writeLine('Sem baseline: rode com --update-baseline para criá-la.')
    return
  }

  const regressions = findRegressions(baseline, current)
  writeLine(`Baseline: ${formatTotals(baseline.totals)}`)
  if (regressions.length === 0) {
    writeLine('Sem regressões em falso alarme, alerta perdido e cansaço de alerta.')
    return
  }
  for (const regression of regressions) {
    writeLine(`REGRESSÃO ${regression.scope}: ${regression.metric} ${regression.baseline} → ${regression.current}`)
  }
  process.exitCode = 1
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
})
