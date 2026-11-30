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
export const REFERENCE_SCENARIOS: readonly ReferenceScenario[] = [
  {
    date: '2026-01-07',
    category: 'alagamento',
    description: '24 pontos CGE; próximas: 1 na Marginal Tietê (Lapa) e 1 na Radial Leste',
  },
  {
    date: '2026-01-13',
    category: 'alagamento',
    description: '33 pontos CGE; próximas: 1 na Roberto Marinho, 1 na Marginal Tietê e 2 na Radial Leste',
  },
  {
    date: '2026-01-17',
    category: 'alagamento',
    description: '15 pontos CGE; próxima: 1 na Av. do Estado (as da Av. das Nações Unidas ficam em outra zona)',
  },
  {
    date: '2026-01-27',
    category: 'alagamento',
    description: '18 pontos CGE; próximas: 1 na Marginal Pinheiros e 1 na 23 de Maio',
  },
  {
    date: '2026-02-03',
    category: 'chuva-sem-ocorrencia',
    description: '27 mm na Sé; 12 pontos CGE na cidade, nenhum nas vias dos pontos curados',
  },
  {
    date: '2026-02-10',
    category: 'chuva-sem-ocorrencia',
    description: '29 mm na Sé; nenhum ponto registrado pelo CGE',
  },
  {
    date: '2026-03-01',
    category: 'seco',
    description: 'Sem chuva e sem ocorrências',
  },
  {
    date: '2026-03-16',
    category: 'seco',
    description: 'Sem chuva e sem ocorrências',
  },
]
