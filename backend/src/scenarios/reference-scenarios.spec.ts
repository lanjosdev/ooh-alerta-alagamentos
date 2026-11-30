import { describe, expect, it } from 'vitest'
import { buildBaseline, findRegressions, readBaseline } from './reference-baseline.js'
import { REFERENCE_SCENARIOS } from './reference-scenarios.js'
import { runReferenceScenarios } from './run-reference-scenarios.js'

/**
 * Teste de regressão do B-35: o motor atual, rodado via replay sobre dias reais, não pode
 * piorar falso alarme, alerta perdido nem cansaço de alerta em relação à baseline versionada.
 * Ao fechar uma etapa que melhora as métricas, regravar a baseline com
 * `npm run scenarios:report -- --update-baseline`.
 */
describe('cenários de referência (B-35)', () => {
  it('cobre as três categorias de dias com fixture gravada', () => {
    const categories = new Set(REFERENCE_SCENARIOS.map((scenario) => scenario.category))
    expect(categories).toEqual(new Set(['alagamento', 'chuva-sem-ocorrencia', 'seco']))
  })

  it('não piora falso alarme, alerta perdido e cansaço de alerta em relação à baseline', async () => {
    const baseline = readBaseline()
    expect(baseline, 'baseline ausente: rode npm run scenarios:report -- --update-baseline').not.toBeNull()
    if (!baseline) {
      return
    }

    const current = buildBaseline(await runReferenceScenarios(REFERENCE_SCENARIOS))

    expect(current.scenarios.map((scenario) => scenario.date)).toEqual(
      baseline.scenarios.map((scenario) => scenario.date),
    )
    expect(findRegressions(baseline, current)).toEqual([])
  }, 120_000)
})
