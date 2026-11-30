import type { FloodingPoint, FloodingPointStatus } from '../providers/flooding-monitor-provider.js'

/** Ponto da página `alagamentos.jsp` com a chave estável usada para acompanhá-lo entre cópias. */
export interface CgeFloodingObservation extends FloodingPoint {
  occurrenceKey: string
  /** Início da janela (`HH:MM`), quando o texto do CGE traz horário. */
  windowStart: string | null
  /** Fim da janela (`HH:MM`), só quando a ocorrência já tem horário de encerramento (`De X a Y`). */
  windowEnd: string | null
}

export interface SaveCgeFloodingSnapshotInput {
  fetchedAt: string
  /** Data (YYYY-MM-DD, fuso de São Paulo) a que a página se refere. */
  referenceDate: string
  rawHtml: string
  observations: CgeFloodingObservation[]
}

export interface CgeFloodingSnapshotResult {
  snapshotId: number
  /** `true` quando o HTML mudou em relação à cópia anterior (só então ele é guardado). */
  changed: boolean
  pointsCount: number
  activeCount: number
  newOccurrences: number
  statusChanges: number
}

/** Acompanhamento de uma ocorrência ao longo das cópias (base do V-01). */
export interface TrackedCgeOccurrence {
  occurrenceKey: string
  referenceDate: string
  zone: string
  neighborhood: string
  street: string
  direction: string | null
  reference: string | null
  windowStart: string | null
  windowEnd: string | null
  timeWindowFirst: string | null
  timeWindowLast: string | null
  statusFirst: FloodingPointStatus
  statusLast: FloodingPointStatus
  firstSeenAt: string
  lastSeenAt: string
  firstInactiveAt: string | null
}

export interface CgeFloodingStatusChange {
  occurrenceKey: string
  observedAt: string
  status: FloodingPointStatus
  timeWindow: string | null
}

export interface CgeFloodingSnapshotSummary {
  id: number
  fetchedAt: string
  referenceDate: string
  contentHash: string
  changed: boolean
  pointsCount: number
  activeCount: number
}

export interface CgeFloodingSnapshotRepository {
  saveSnapshot(input: SaveCgeFloodingSnapshotInput): Promise<CgeFloodingSnapshotResult>
  listSnapshots(filter?: { since?: string; until?: string }): Promise<CgeFloodingSnapshotSummary[]>
  /** HTML bruto guardado (só nas cópias em que o conteúdo mudou). */
  getRawHtml(snapshotId: number): Promise<string | null>
  listTrackedOccurrences(filter?: {
    referenceDateFrom?: string
    referenceDateTo?: string
  }): Promise<TrackedCgeOccurrence[]>
  listStatusChanges(occurrenceKey: string): Promise<CgeFloodingStatusChange[]>
}
