import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'

/** Tabelas de dados da camada de armazenamento (lista fixa: nunca interpolar entrada externa). */
export const STORAGE_DATA_TABLES = [
  'collector_runs',
  'cge_flooding_snapshots',
  'cge_flooding_occurrences',
  'cge_flooding_status_changes',
  'station_readings',
  'sigrc_snapshots',
  'sigrc_occurrences',
  'inmet_alerts',
  'issued_forecasts',
  'cemaden_readings',
  'ooh_points',
  'ooh_point_revisions',
  'cge_history_days',
  'cge_history_occurrences',
  'cge_occurrence_locations',
  'segment_flood_history',
  'street_flood_history',
  'historical_weights',
  'evidence_states',
  'station_evidence_states',
  'evidence_routine_runs',
  'monitoring_runs',
  'point_state_changes',
  'point_daily_summaries',
] as const

export type StorageDataTable = (typeof STORAGE_DATA_TABLES)[number]

const countRowSchema = z.object({ total: z.number().int() })

export interface StorageTableCount {
  table: StorageDataTable
  total: number
}

export function getStorageTableCounts(db: DatabaseSync): StorageTableCount[] {
  return STORAGE_DATA_TABLES.map((table) => ({
    table,
    total: countRowSchema.parse(db.prepare(`SELECT COUNT(*) AS total FROM ${table}`).get()).total,
  }))
}
