export type ReferenceScenarioCategory = 'alagamento' | 'chuva-sem-ocorrencia' | 'seco'

export interface ReferenceScenario {
  /** Dia de replay (YYYY-MM-DD), com fixture em `__fixtures__/<date>/`. */
  date: string
  category: ReferenceScenarioCategory
  description: string
}

/**
 * Cenários de referência (B-35): dias reais rodados via replay como teste de regressão.
 * Escolhidos pela varredura `npm run scenarios:record -- --scan` (dez/2025–mar/2026).
 * A categoria "seco com aviso INMET" fica de fora até haver avisos coletados (o replay ignora o INMET).
 */
export const REFERENCE_SCENARIOS: readonly ReferenceScenario[] = []
