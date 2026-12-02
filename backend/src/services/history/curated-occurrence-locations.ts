import { normalizeStreetName } from '../../utils/street-name.js'

/**
 * Tabela curada de localização (DEC-19, B-14): pares via + referência do CGE que o cruzamento
 * automático não resolve e que se repetem no histórico. Versionada no repositório e revisada
 * pelo relatório `npm run history:locate-report` (pares recorrentes não resolvidos).
 *
 * Cada entrada diz como resolver o par:
 * - `referencia`: troca a referência do CGE pelo nome de uma via que existe no OSM e cruza a via
 *   da ocorrência (o cruzamento continua sendo calculado pela geometria do ponto);
 * - `coordenada`: posição fixa (lat/lon), conferida no mapa.
 */
export type CuratedOccurrenceResolution =
  | { kind: 'referencia'; referenceStreet: string }
  | { kind: 'coordenada'; latitude: number; longitude: number }

export interface CuratedOccurrenceLocation {
  /** Via como o CGE escreve (comparada depois de `normalizeStreetName`). */
  street: string
  /** Referência como o CGE escreve (comparada depois de `normalizeStreetName`). */
  reference: string
  resolution: CuratedOccurrenceResolution
  /** De onde veio a correção (conferência no mapa, fonte, data). */
  note: string
}

export const CURATED_OCCURRENCE_LOCATIONS: readonly CuratedOccurrenceLocation[] = []

function curatedKey(street: string, reference: string): string {
  return `${normalizeStreetName(street)}|${normalizeStreetName(reference)}`
}

/** Índice da tabela curada por via + referência normalizadas. */
export function buildCuratedLocationIndex(
  entries: readonly CuratedOccurrenceLocation[] = CURATED_OCCURRENCE_LOCATIONS,
): Map<string, CuratedOccurrenceLocation> {
  return new Map(entries.map((entry) => [curatedKey(entry.street, entry.reference), entry]))
}

export function findCuratedLocation(
  index: ReadonlyMap<string, CuratedOccurrenceLocation>,
  street: string,
  reference: string | null,
): CuratedOccurrenceLocation | null {
  if (!reference) {
    return null
  }
  return index.get(curatedKey(street, reference)) ?? null
}
