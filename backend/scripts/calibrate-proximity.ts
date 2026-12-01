/**
 * Calibração do raio de proximidade provisório (etapa 2, família DEC-22): roda os cenários de
 * referência com cada raio (no motor e no Y das métricas ao mesmo tempo) e compara com a baseline.
 * O valor adotado é o menor que não piora falso alarme, alerta perdido nem cansaço.
 *
 *   npm run scenarios:calibrate-proximity -- 150 300 500 750
 */
import { buildBaseline, findRegressions, readBaseline } from '../src/scenarios/reference-baseline.js'
import { REFERENCE_SCENARIOS } from '../src/scenarios/reference-scenarios.js'
import { runReferenceScenarios } from '../src/scenarios/run-reference-scenarios.js'

const DEFAULT_RADII = [0, 150, 300, 500, 750]

function writeLine(text: string): void {
  process.stdout.write(`${text}\n`)
}

async function main(): Promise<void> {
  const radii = process.argv.slice(2).map(Number).filter((value) => Number.isFinite(value))
  const baseline = readBaseline()
  writeLine('| Raio (m) | Ocorrências | Acertos | Perdidos | Falsos alarmes | Episódios | Passos em ATENÇÃO+ | Cansaço | Regressões |')
  writeLine('| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |')
  for (const radius of radii.length > 0 ? radii : DEFAULT_RADII) {
    const current = buildBaseline(
      await runReferenceScenarios(REFERENCE_SCENARIOS, { proximityRadiusMeters: radius }),
    )
    const totals = current.totals
    const regressions = baseline ? findRegressions(baseline, current) : []
    writeLine(
      `| ${radius} | ${totals.occurrences} | ${totals.hits} | ${totals.misses} | ${totals.falseAlarms} | ${totals.alertEpisodes} | ${totals.attentionOrAboveSteps} | ${totals.fatiguePercent}% | ${regressions.length === 0 ? 'nenhuma' : regressions.map((r) => `${r.scope} ${r.metric} ${r.baseline}→${r.current}`).join("; ")} |`,
    )
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`)
  process.exitCode = 1
})
