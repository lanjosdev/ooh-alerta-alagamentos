export const SIGRC_LAYERS = ['risco_ocorrencia_alagamento', 'risco_ocorrencia_inundacao'] as const

export type SigrcLayer = (typeof SIGRC_LAYERS)[number]

/** Ocorrência da Defesa Civil (origem SIGRC) publicada no GeoSampa WFS. */
export interface SigrcOccurrence {
  layer: SigrcLayer
  /** `cd_identificador` da camada — chave de deduplicação junto com a camada. */
  id: string
  occurrenceDate: string | null
  occurrenceType: string | null
  subprefecture: string | null
  district: string | null
  loadDate: string | null
  sourceSystem: string | null
  longitude: number | null
  latitude: number | null
  properties: Record<string, unknown>
}

export interface StoredSigrcOccurrence extends SigrcOccurrence {
  firstSeenAt: string
  lastSeenAt: string
}

export interface SigrcSnapshotSummary {
  layer: SigrcLayer
  fetchedAt: string
  numberMatched: number | null
  featuresCount: number
  newCount: number
  contentHash: string
}

export interface SaveSigrcSnapshotInput {
  layer: SigrcLayer
  fetchedAt: string
  numberMatched: number | null
  occurrences: SigrcOccurrence[]
}

export interface SigrcOccurrenceRepository {
  /** Registra a cópia e faz upsert das ocorrências por (`layer`, `id`), acumulando sem duplicar. */
  saveSnapshot(input: SaveSigrcSnapshotInput): Promise<SigrcSnapshotSummary>
  listOccurrences(filter?: { layer?: SigrcLayer }): Promise<StoredSigrcOccurrence[]>
  listSnapshots(filter?: { layer?: SigrcLayer }): Promise<SigrcSnapshotSummary[]>
}
