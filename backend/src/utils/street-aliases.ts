import { normalizeStreetName, streetsMatch } from './street-name.js'

/**
 * Tabela global de apelidos de vias (B-09, docs/09 §4 etapa 4): cada grupo reúne nomes que o OSM e o
 * CGE usam para o **mesmo corredor**. Parte dos `aliases` genéricos do catálogo curado
 * (`curated-ooh-geometries.ts`), sem os nomes específicos de um ponto (pontes, viadutos e
 * referências locais), que continuam nos `aliases` do ativo.
 *
 * Números por extenso, abreviações (`AV`, `PTE`...) e títulos (`JORNALISTA`, `SEN`...) já são
 * resolvidos por `normalizeStreetName`, então não precisam de entrada aqui.
 */
export const GLOBAL_STREET_ALIASES: ReadonlyArray<readonly string[]> = [
  // O singular não casa com o plural por contenção (o S fica no meio do nome).
  ['AVENIDA ROBERTO MARINHO', 'AVENIDA AGUAS ESPRAIADAS', 'AVENIDA AGUA ESPRAIADA'],
  ['MARGINAL PINHEIROS', 'AVENIDA DAS NACOES UNIDAS', 'AVENIDA MAGALHAES DE CASTRO'],
  [
    'MARGINAL TIETE',
    'AVENIDA EMBAIXADOR MACEDO SOARES',
    'AVENIDA OTAVIANO ALVES DE LIMA',
    'AVENIDA PRESIDENTE CASTELO BRANCO',
  ],
  ['AVENIDA RADIAL LESTE', 'RADIAL LESTE', 'AVENIDA ALCANTARA MACHADO', 'AVENIDA CONDE DE FRONTIN'],
]

// Calculado sob demanda: `street-name.ts` importa este módulo, e normalizar na carga cairia no
// ciclo de importação antes das constantes de `street-name.ts` existirem.
let normalizedGroups: ReadonlyArray<readonly string[]> | null = null

function getNormalizedGroups(): ReadonlyArray<readonly string[]> {
  normalizedGroups ??= GLOBAL_STREET_ALIASES.map((group) => [
    ...new Set(group.map(normalizeStreetName).filter((name) => name.length > 0)),
  ])
  return normalizedGroups
}

function findAliasGroup(normalizedName: string): readonly string[] | undefined {
  if (!normalizedName) {
    return undefined
  }
  return getNormalizedGroups().find((group) =>
    group.some((alias) => streetsMatch(alias, normalizedName)),
  )
}

// Memória da expansão por nome bruto: com o conjunto da DEC-10 a cena tem milhares de trechos e
// centenas de nomes, e o replay normaliza os mesmos nomes a cada passo.
const EXPANSION_MEMO_LIMIT = 20_000
const expandedByRawName = new Map<string, readonly string[]>()

/**
 * Expande um nome de via para todos os nomes equivalentes da tabela global (normalizados, sem
 * repetição). O próprio nome normalizado vem sempre primeiro; nome vazio devolve lista vazia.
 */
export function expandStreetAliases(name: string): string[] {
  const memoized = expandedByRawName.get(name)
  if (memoized) {
    return [...memoized]
  }
  const normalized = normalizeStreetName(name)
  const expanded = normalized ? [...new Set([normalized, ...(findAliasGroup(normalized) ?? [])])] : []
  if (expandedByRawName.size >= EXPANSION_MEMO_LIMIT) {
    expandedByRawName.clear()
  }
  expandedByRawName.set(name, expanded)
  return [...expanded]
}

/**
 * Chave estável do corredor de uma via: o primeiro nome do grupo de apelidos quando houver, ou o
 * próprio nome normalizado (que já remove `CENTRAL`, `EXPRESSA`, `LOCAL`, `PISTA`). Pistas do mesmo
 * corredor com nomes diferentes no OSM caem na mesma chave.
 */
export function resolveStreetCorridorKey(name: string): string {
  const normalized = normalizeStreetName(name)
  const group = findAliasGroup(normalized)
  return group?.[0] ?? normalized
}
