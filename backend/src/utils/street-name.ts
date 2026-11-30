const TITLE_STOPWORDS = new Set([
  'JORNALISTA',
  'PREF',
  'PREFEITO',
  'DR',
  'DOUTOR',
  'SEN',
  'SENADOR',
  'EMB',
  'EMBAIXADOR',
  'PRES',
  'PRESIDENTE',
])

const CGE_TRACK_SUFFIXES = new Set([
  'ASCB',
  'AC',
  'CB',
  'CENTRAL',
  'EXPRESSA',
  'LOCAL',
  'PISTA',
])

const TOKEN_EXPANSIONS: Record<string, string> = {
  AV: 'AVENIDA',
  R: 'RUA',
  PTE: 'PONTE',
  VD: 'VIADUTO',
  TRAV: 'TRAVESSA',
  MARG: 'MARGINAL',
  AL: 'ALAMEDA',
  EST: 'ESTRADA',
  PCA: 'PRACA',
  TUN: 'TUNEL',
  MARQ: 'MARQUES',
}

/**
 * Normaliza nomes de vias para matching CGE-SP ↔ OSM:
 * NFD + uppercase + remoção de títulos + expansão de prefixos (`AV` -> `AVENIDA`, etc.).
 */
export function normalizeStreetName(raw: string): string {
  const cleaned = raw
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .trim()

  if (!cleaned) {
    return ''
  }

  const tokens = cleaned
    .split(/\s+/)
    .filter((token) => token.length > 0 && !TITLE_STOPWORDS.has(token))
    .map((token) => TOKEN_EXPANSIONS[token] ?? token)

  while (tokens.length > 2 && CGE_TRACK_SUFFIXES.has(tokens[tokens.length - 1])) {
    tokens.pop()
  }

  return tokens.join(' ')
}

/** Casamento entre nomes de via já normalizados (igualdade ou contenção com ao menos 8 caracteres). */
export function streetsMatch(normalizedA: string, normalizedB: string): boolean {
  if (!normalizedA || !normalizedB) {
    return false
  }
  if (normalizedA === normalizedB) {
    return true
  }
  const shorter = normalizedA.length <= normalizedB.length ? normalizedA : normalizedB
  const longer = normalizedA.length <= normalizedB.length ? normalizedB : normalizedA
  return shorter.length >= 8 && longer.includes(shorter)
}

/** Entrada mínima para listar as vias de uma cena (curada ou OSM). */
export interface SceneStreetSource {
  roads: ReadonlyArray<{ streetName: string }>
  aliases?: readonly string[]
}

/**
 * Nomes normalizados e únicos das vias de uma cena (alvo e vizinhas) e dos apelidos do ponto.
 * É a mesma lista usada pelo motor (ocorrência próxima, B-05) e pelas métricas dos cenários (Y
 * provisório do docs/11 §8.1).
 */
export function collectSceneStreetNames(source: SceneStreetSource): string[] {
  const names = new Set<string>()
  for (const road of source.roads) {
    names.add(normalizeStreetName(road.streetName))
  }
  for (const alias of source.aliases ?? []) {
    names.add(normalizeStreetName(alias))
  }
  names.delete('')
  return [...names]
}
