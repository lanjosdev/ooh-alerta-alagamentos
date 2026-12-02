import { expandStreetAliases } from './street-aliases.js'
import { normalizeStreetName } from './street-name.js'

/**
 * Casamento tolerante de nomes de via entre o CGE e o OSM (B-14). Fica separado de
 * `streetsMatch`, que o motor continua usando sem mudança até a etapa 4.
 *
 * Tolera o que a amostra de duas temporadas mostrou (docs/08 §4.1):
 * - títulos e preposições ("PTE ENG ARY TORRES" × "Ponte Engenheiro Ary Torres");
 * - erro de uma letra em palavras de 5 letras ou mais ("BETING" × "Bething");
 * - nomes alternativos separados por "-" ou "/" ("PTE DA CASA VERDE-JORN.WALTER ABRAHAO");
 * - siglas de tipo do CGE (PC, TN, VD, PTE, PA, CV, AC…) e tipos equivalentes (ponte/viaduto).
 */

/** Siglas de tipo usadas pelo CGE que `normalizeStreetName` não expande. */
const CGE_TYPE_PREFIXES: Record<string, string> = {
  PC: 'PRACA',
  PCA: 'PRACA',
  PA: 'PRACA',
  TN: 'TUNEL',
  LG: 'LARGO',
  LGO: 'LARGO',
  TV: 'TRAVESSA',
  CV: 'COMPLEXO',
  AC: 'ACESSO',
  PQ: 'PARQUE',
}

const STREET_TYPES = new Set([
  'RUA',
  'AVENIDA',
  'ALAMEDA',
  'PRACA',
  'LARGO',
  'PONTE',
  'VIADUTO',
  'TUNEL',
  'TRAVESSA',
  'ESTRADA',
  'COMPLEXO',
  'ACESSO',
  'PARQUE',
  'MARGINAL',
  'VIA',
  'PASSARELA',
  'RODOVIA',
  'PASSAGEM',
  'BECO',
  'VIELA',
])

/** Tipos que o CGE e o OSM usam de forma intercambiável para a mesma via. */
const EQUIVALENT_TYPE_GROUPS: readonly (readonly string[])[] = [
  ['PONTE', 'VIADUTO', 'COMPLEXO', 'TUNEL'],
  ['PRACA', 'LARGO'],
  ['MARGINAL', 'AVENIDA', 'VIA'],
]

const CONNECTORS = new Set(['DO', 'DA', 'DE', 'DOS', 'DAS', 'E', 'D', 'O', 'A'])

const TITLES = new Set(
  (
    'ENG ENGENHEIRO JORN JORNALISTA DR DOUTOR DRA PROF PROFESSOR PROFA PROFESSORA PRES PRESIDENTE ' +
    'BRIG BRIGADEIRO CEL CORONEL GAL GEN GENERAL MAL MARECHAL DEP DEPUTADO VER VEREADOR SEN SENADOR ' +
    'EMB EMBAIXADOR CD CDE CONDE MAJ MAJOR CAP CAPITAO TEN TENENTE PE PDE PADRE DONA STA STO SANTA ' +
    'SANTO SAO S MONSMONSENHOR ALM ALMIRANTE COM COMENDADOR DES DESEMBARGADOR GOV GOVERNADOR PREF ' +
    'PREFEITO MIN MINISTRO BARAO VISC VISCONDE MARQ MARQUES IRMA FREI DOM REG REGENTE INF INFANTE ' +
    'ARQ ARQUITETO JUIZ SGT SARGENTO SOLD SOLDADO CMTE COMANDANTE'
  ).split(' '),
)

/** Palavras significativas abaixo deste tamanho precisam ser iguais (sem tolerância de letra). */
const MIN_TYPO_TOKEN_LENGTH = 5
/** Um nome de uma palavra só casa se ela tiver pelo menos este tamanho. */
const MIN_SINGLE_TOKEN_LENGTH = 4

/** Nome de via decomposto para o casamento tolerante. */
export interface ParsedStreetName {
  /** Nome normalizado (`normalizeStreetName`). */
  normalized: string
  /** Tipo (RUA, AVENIDA, PONTE...), quando o nome começa por um. */
  type: string | null
  /** Palavras significativas, sem tipo, títulos e preposições. */
  tokens: string[]
  /** O nome tinha título (CEL, DOM, SANTA...), descartado em `tokens`. */
  hasTitle: boolean
}

function expandCgeTypePrefix(raw: string): string {
  const trimmed = raw.trim().toUpperCase()
  const match = /^([A-Z]+)\.?\s+(.*)$/.exec(trimmed)
  if (!match) {
    return trimmed
  }
  const [, prefix = '', rest = ''] = match
  const expansion = CGE_TYPE_PREFIXES[prefix]
  return expansion ? `${expansion} ${rest}` : trimmed
}

/** Decompõe um nome (já normalizado ou cru) em tipo e palavras significativas. */
export function parseStreetName(name: string): ParsedStreetName {
  const normalized = normalizeStreetName(expandCgeTypePrefix(name))
  const words = normalized.split(' ').filter(Boolean)
  let type: string | null = null
  if (words.length > 0 && STREET_TYPES.has(words[0] ?? '')) {
    type = words.shift() ?? null
  }
  const tokens = words.filter((word) => !CONNECTORS.has(word) && !TITLES.has(word))
  return { normalized, type, tokens, hasTitle: words.some((word) => TITLES.has(word)) }
}

/**
 * Variantes de um nome: o nome inteiro, os nomes alternativos separados por "-" ou "/" (herdando o
 * tipo do primeiro quando não têm o seu), sem texto entre parênteses, mais os apelidos globais
 * (B-09). O nome inteiro fica para nomes com hífen próprio ("AV MUSGO-DE-FLOR").
 */
export function streetNameVariants(raw: string): ParsedStreetName[] {
  const cleaned = expandCgeTypePrefix(raw.replace(/\(.*?\)/g, ' '))
  const parts = cleaned.split(/\s*[-/]\s*/).filter((part) => part.trim().length > 0)
  const firstType = parseStreetName(parts[0] ?? '').type
  const alternatives = parts.map((part, index) => {
    if (index === 0 || !firstType) {
      return part
    }
    return parseStreetName(part).type ? part : `${firstType} ${part}`
  })
  const names = parts.length > 1 ? [cleaned, ...alternatives] : alternatives

  const seen = new Set<string>()
  const variants: ParsedStreetName[] = []
  for (const name of names) {
    for (const alias of expandStreetAliases(normalizeStreetName(expandCgeTypePrefix(name)))) {
      if (alias && !seen.has(alias)) {
        seen.add(alias)
        variants.push(parseStreetName(alias))
      }
    }
  }
  return variants
}

/** Igualdade de palavras com tolerância de uma letra (troca, sobra ou falta) nas longas. */
export function tokensAlmostEqual(a: string, b: string): boolean {
  if (a === b) {
    return true
  }
  if (Math.min(a.length, b.length) < MIN_TYPO_TOKEN_LENGTH || Math.abs(a.length - b.length) > 1) {
    return false
  }
  let i = 0
  let j = 0
  let edits = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i += 1
      j += 1
      continue
    }
    edits += 1
    if (edits > 1) {
      return false
    }
    if (a.length > b.length) {
      i += 1
    } else if (b.length > a.length) {
      j += 1
    } else {
      i += 1
      j += 1
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1
}

function typesCompatible(a: string | null, b: string | null): boolean {
  if (!a || !b || a === b) {
    return true
  }
  return EQUIVALENT_TYPE_GROUPS.some((group) => group.includes(a) && group.includes(b))
}

/**
 * Dois nomes são a mesma via quando as palavras significativas do mais curto estão todas no mais
 * longo (com tolerância de uma letra). Nome de uma palavra só exige o mesmo tipo e no máximo duas
 * palavras no outro, para "R PIQUERI" não casar com a "Ponte do Piqueri" nem com uma avenida de
 * nome longo; tipos diferentes e não equivalentes exigem pelo menos duas palavras em comum.
 * Uma palavra contra duas exige a palavra idêntica e nenhum título nos dois nomes: sem isso,
 * "R MATEUS MASCARENHAS" casava com "Rua Dom Mateus" e "R CEL MARIO DE AZEVEDO" com
 * "Rua Tenente Azevedo" e "Rua Santa Maria" (achado ao tirar a exigência de zona, v3).
 */
export function streetNamesMatchTolerant(a: ParsedStreetName, b: ParsedStreetName): boolean {
  if (a.normalized === b.normalized) {
    return true
  }
  const [shorter, longer] = a.tokens.length <= b.tokens.length ? [a, b] : [b, a]
  if (shorter.tokens.length === 0) {
    return false
  }
  const allPresent = shorter.tokens.every((token) =>
    longer.tokens.some((other) => tokensAlmostEqual(token, other)),
  )
  if (!allPresent) {
    return false
  }
  if (shorter.tokens.length === 1) {
    if (a.type !== b.type || (shorter.tokens[0]?.length ?? 0) < MIN_SINGLE_TOKEN_LENGTH) {
      return false
    }
    if (longer.tokens.length === 1) {
      return true
    }
    return (
      longer.tokens.length === 2 &&
      !a.hasTitle &&
      !b.hasTitle &&
      longer.tokens.includes(shorter.tokens[0] ?? '')
    )
  }
  return typesCompatible(a.type, b.type) || shorter.tokens.length >= 2
}

/** Algum par de variantes casa. */
export function anyVariantMatches(
  left: readonly ParsedStreetName[],
  right: readonly ParsedStreetName[],
): boolean {
  return left.some((a) => right.some((b) => streetNamesMatchTolerant(a, b)))
}
