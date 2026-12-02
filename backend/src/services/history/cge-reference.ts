/**
 * Tipo do campo "Referência" de uma ocorrência do CGE (B-14). Na amostra de duas temporadas
 * (docs/08 §4.1): ~87% é outra via (cruzamento), ~7% "altura do nº" e o resto texto livre.
 */
export type CgeReferenceKind = 'via' | 'numero' | 'meio' | 'texto' | 'vazia'

const NUMBER_PATTERN = /^\s*\d{1,5}\s*$|ALTURA|\bALT\b\.?|\bN[º°O]?\.?\s*\d|NUMERO/
const MIDDLE_PATTERN = /MEIO DO MESMO|MEIO DA MESMA/
const STREET_PREFIX_PATTERN =
  /^(R|RUA|AV|AVENIDA|AL|ALAMEDA|PC|PCA|PA|PRACA|PTE|PONTE|VD|VIADUTO|TN|TUN|TUNEL|EST|ESTRADA|TV|TRAVESSA|LG|LGO|LARGO|VIA|MARG|MARGINAL|ROD|RODOVIA|AC|ACESSO|CV|COMPLEXO|ALCA|PQ|PARQUE)\b\.?/

/** Classifica a referência sem depender de geometria. */
export function classifyCgeReference(reference: string | null): CgeReferenceKind {
  const text = (reference ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toUpperCase()
    .trim()
  if (!text) {
    return 'vazia'
  }
  if (NUMBER_PATTERN.test(text)) {
    return 'numero'
  }
  if (MIDDLE_PATTERN.test(text)) {
    return 'meio'
  }
  if (STREET_PREFIX_PATTERN.test(text)) {
    return 'via'
  }
  return 'texto'
}
