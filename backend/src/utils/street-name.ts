import { expandStreetAliases } from './street-aliases.js'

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

const NUMBER_WORDS: Record<string, number> = {
  UM: 1,
  UMA: 1,
  DOIS: 2,
  DUAS: 2,
  TRES: 3,
  QUATRO: 4,
  CINCO: 5,
  SEIS: 6,
  SETE: 7,
  OITO: 8,
  NOVE: 9,
  DEZ: 10,
  ONZE: 11,
  DOZE: 12,
  TREZE: 13,
  CATORZE: 14,
  QUATORZE: 14,
  QUINZE: 15,
  DEZESSEIS: 16,
  DEZESSETE: 17,
  DEZOITO: 18,
  DEZENOVE: 19,
  VINTE: 20,
  TRINTA: 30,
  QUARENTA: 40,
  CINQUENTA: 50,
  SESSENTA: 60,
  SETENTA: 70,
  OITENTA: 80,
  NOVENTA: 90,
  CEM: 100,
  CENTO: 100,
  DUZENTOS: 200,
  DUZENTAS: 200,
  TREZENTOS: 300,
  TREZENTAS: 300,
  QUATROCENTOS: 400,
  QUATROCENTAS: 400,
  QUINHENTOS: 500,
  QUINHENTAS: 500,
  SEISCENTOS: 600,
  SEISCENTAS: 600,
  SETECENTOS: 700,
  SETECENTAS: 700,
  OITOCENTOS: 800,
  OITOCENTAS: 800,
  NOVECENTOS: 900,
  NOVECENTAS: 900,
}

const THOUSAND_WORD = 'MIL'
const NUMBER_CONNECTOR = 'E'

type NumberWordKind = 'units' | 'tens' | 'hundreds' | 'cem'

function classifyNumberWord(word: string, value: number): NumberWordKind {
  if (word === 'CEM') {
    return 'cem'
  }
  if (value >= 100) {
    return 'hundreds'
  }
  if (value >= 20) {
    return 'tens'
  }
  return 'units'
}

/** Classes de palavra que podem seguir cada classe dentro de um mesmo grupo de centenas. */
const ALLOWED_FOLLOWERS: Record<NumberWordKind | 'start', readonly NumberWordKind[]> = {
  start: ['units', 'tens', 'hundreds', 'cem'],
  hundreds: ['units', 'tens'],
  tens: ['units'],
  units: [],
  cem: [],
}

/**
 * Lê um cardinal por extenso (PT-BR, 1 a 9999) a partir de `start`, aceitando o conector `E`
 * ("DUZENTOS E VINTE E TRES", "MIL NOVECENTOS E TRINTA E DOIS"). Devolve o valor e quantos tokens
 * foram consumidos, ou `null` quando `tokens[start]` não inicia um número.
 */
function parseNumberWords(
  tokens: readonly string[],
  start: number,
): { value: number; consumed: number } | null {
  let thousands = 0
  let group = 0
  let previous: NumberWordKind | 'start' = 'start'
  let thousandsUsed = false
  let consumed = 0

  const accept = (word: string): boolean => {
    if (word === THOUSAND_WORD) {
      if (thousandsUsed || group > 9) {
        return false
      }
      thousands = (group === 0 ? 1 : group) * 1000
      group = 0
      previous = 'start'
      thousandsUsed = true
      return true
    }
    const value = NUMBER_WORDS[word]
    if (value === undefined) {
      return false
    }
    const kind = classifyNumberWord(word, value)
    if (!ALLOWED_FOLLOWERS[previous].includes(kind)) {
      return false
    }
    group += value
    previous = kind
    return true
  }

  if (!accept(tokens[start])) {
    return null
  }
  consumed = 1

  while (start + consumed < tokens.length) {
    const word = tokens[start + consumed]
    if (word === NUMBER_CONNECTOR) {
      const next = tokens[start + consumed + 1]
      if (next === undefined || next === THOUSAND_WORD || !accept(next)) {
        break
      }
      consumed += 2
      continue
    }
    if (!accept(word)) {
      break
    }
    consumed += 1
  }

  return { value: thousands + group, consumed }
}

/** Converte números por extenso em dígitos ("VINTE E TRES DE MAIO" → "23 DE MAIO"). */
function convertNumberWords(tokens: readonly string[]): string[] {
  const result: string[] = []
  let index = 0
  while (index < tokens.length) {
    const parsed = parseNumberWords(tokens, index)
    if (parsed && parsed.value > 0) {
      result.push(String(parsed.value))
      index += parsed.consumed
      continue
    }
    result.push(tokens[index])
    index += 1
  }
  return result
}

/**
 * Normaliza nomes de vias para matching CGE-SP ↔ OSM:
 * NFD + uppercase + remoção de títulos + expansão de prefixos (`AV` -> `AVENIDA`, etc.) +
 * números por extenso em dígitos (`VINTE E TRES` -> `23`).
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

  const tokens = convertNumberWords(
    cleaned
      .split(/\s+/)
      .filter((token) => token.length > 0 && !TITLE_STOPWORDS.has(token))
      .map((token) => TOKEN_EXPANSIONS[token] ?? token),
  )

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
 * Nomes normalizados e únicos das vias de uma cena (alvo e vizinhas) e dos apelidos do ponto,
 * expandidos pela tabela global de apelidos (`expandStreetAliases`, B-09).
 * É a mesma lista usada pelo motor (ocorrência próxima, B-05) e pelas métricas dos cenários (Y
 * provisório do docs/11 §8.1).
 */
export function collectSceneStreetNames(source: SceneStreetSource): string[] {
  const names = new Set<string>()
  for (const raw of [...source.roads.map((road) => road.streetName), ...(source.aliases ?? [])]) {
    for (const name of expandStreetAliases(raw)) {
      names.add(name)
    }
  }
  names.delete('')
  return [...names]
}
