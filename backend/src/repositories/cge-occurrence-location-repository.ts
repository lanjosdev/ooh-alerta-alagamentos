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

export interface CgeOccurrenceLocationRepository {
  /** Grava (ou substitui) as posições numa transação. */
  saveLocations(locations: readonly StoredOccurrenceLocation[]): Promise<void>
  listLocations(): Promise<StoredOccurrenceLocation[]>
}
