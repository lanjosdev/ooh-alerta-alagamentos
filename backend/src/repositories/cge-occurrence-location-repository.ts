import type {
  OccurrenceLocation,
  OccurrenceLocationMethod,
  OccurrenceLocationQuality,
  OccurrenceLocationReason,
} from '../services/history/locate-cge-occurrence.js'

export type {
  OccurrenceLocationMethod,
  OccurrenceLocationQuality,
  OccurrenceLocationReason,
}

/** Posição guardada de uma ocorrência histórica do CGE (B-14). */
export interface StoredOccurrenceLocation extends OccurrenceLocation {
  occurrenceKey: string
  locatorVersion: number
  /** Pontos (id e revisão) usados na localização; mudou, a localização é refeita. */
  pointsFingerprint: string
  locatedAt: string
}

/** Bairro do CGE com ocorrências localizadas no trecho na área de um ponto (DEC-11). */
export interface PointCgeNeighborhood {
  pointId: string
  neighborhood: string
  occurrences: number
}

export interface CgeOccurrenceLocationRepository {
  /** Grava (ou substitui) as posições numa transação. */
  saveLocations(locations: readonly StoredOccurrenceLocation[]): Promise<void>
  listLocations(): Promise<StoredOccurrenceLocation[]>
  /**
   * Bairros do CGE por ponto, contando só as ocorrências no trecho desde `sinceDate`
   * (YYYY-MM-DD) e com pelo menos `minOccurrences`, da mais frequente para a menos.
   */
  listPointNeighborhoods(params: { sinceDate: string; minOccurrences: number }): Promise<PointCgeNeighborhood[]>
}
