import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { runInTransaction } from '../../storage/sqlite-database.js'
import type {
  EvidenceRoutineRun,
  EvidenceStateRepository,
  EvidenceStateSnapshot,
  StabilityStateRecord,
  StationStateRecord,
} from '../evidence-state-repository.js'

const stabilityRowSchema = z.object({
  evidence_key: z.string(),
  stable_level: z.number().int(),
  rising_level: z.number().int().nullable(),
  rising_since: z.string(),
  last_at_or_above_stable: z.string(),
  last_observed: z.string(),
  updated_at: z.string(),
})

const samplesSchema = z.array(z.object({ atMs: z.number(), valueMm: z.number() }))

const stationRowSchema = z.object({
  station_key: z.string(),
  network: z.enum(['cge', 'cemaden']),
  samples_json: z.string(),
  intensity_mm_per_hour: z.number().nullable(),
  effective_mm_per_hour: z.number().nullable(),
  effective_at: z.string().nullable(),
  strong_last_cycle: z.number().int(),
  quarantined: z.number().int(),
  stable_level: z.union([z.literal(0), z.literal(1)]),
  last_read_at: z.string().nullable(),
  first_read_at: z.string().nullable(),
  last_rain_at: z.string().nullable(),
  updated_at: z.string(),
})

const runRowSchema = z.object({
  id: z.number().int(),
  started_at: z.string(),
  finished_at: z.string().nullable(),
  status: z.enum(['em_andamento', 'ok', 'erro']),
  start_kind: z.enum(['continuo', 'retomada', 'inicio_limpo']),
  gap_minutes: z.number().int().nullable(),
  stations_read: z.number().int().nullable(),
  stations_failed: z.number().int().nullable(),
  cemaden_posts_read: z.number().int().nullable(),
  error: z.string().nullable(),
})

const idRowSchema = z.object({ id: z.number().int() })

function toIso(ms: number): string {
  return new Date(ms).toISOString()
}

function toIsoOrNull(ms: number | null): string | null {
  return ms === null ? null : toIso(ms)
}

function toMs(iso: string): number {
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) {
    throw new Error(`Instante inválido no estado das evidências: ${iso}`)
  }
  return ms
}

function toMsOrNull(iso: string | null): number | null {
  return iso === null ? null : toMs(iso)
}

/** Classe da evidência pela chave (`forecast:*`, `inmet:*`, `station:*`). */
function kindOf(key: string): 'forecast' | 'inmet' | 'station' {
  const prefix = key.split(':', 1)[0]
  if (prefix === 'forecast' || prefix === 'inmet' || prefix === 'station') {
    return prefix
  }
  throw new Error(`Chave de evidência sem classe conhecida: ${key}`)
}

function toRun(row: unknown): EvidenceRoutineRun {
  const parsed = runRowSchema.parse(row)
  return {
    id: parsed.id,
    startedAt: parsed.started_at,
    finishedAt: parsed.finished_at,
    status: parsed.status,
    startKind: parsed.start_kind,
    gapMinutes: parsed.gap_minutes,
    stationsRead: parsed.stations_read,
    stationsFailed: parsed.stations_failed,
    cemadenPostsRead: parsed.cemaden_posts_read,
    error: parsed.error,
  }
}

export class SqliteEvidenceStateRepository implements EvidenceStateRepository {
  constructor(private readonly db: DatabaseSync) {}

  async loadSnapshot(): Promise<EvidenceStateSnapshot | null> {
    const stabilityRows = this.db
      .prepare('SELECT * FROM evidence_states ORDER BY evidence_key')
      .all()
      .map((row) => stabilityRowSchema.parse(row))
    const stationRows = this.db
      .prepare('SELECT * FROM station_evidence_states ORDER BY station_key')
      .all()
      .map((row) => stationRowSchema.parse(row))
    const updatedAt = [...stabilityRows, ...stationRows].map((row) => toMs(row.updated_at))
    if (updatedAt.length === 0) {
      return null
    }

    const stability: StabilityStateRecord[] = stabilityRows.map((row) => ({
      key: row.evidence_key,
      stableLevel: row.stable_level,
      risingLevel: row.rising_level,
      risingSinceMs: toMs(row.rising_since),
      lastAtOrAboveStableMs: toMs(row.last_at_or_above_stable),
      lastObservedMs: toMs(row.last_observed),
    }))
    const stations: StationStateRecord[] = stationRows.map((row) => ({
      key: row.station_key,
      network: row.network,
      samples: samplesSchema.parse(JSON.parse(row.samples_json)),
      intensityMmPerHour: row.intensity_mm_per_hour,
      effectiveMmPerHour: row.effective_mm_per_hour,
      effectiveAtMs: toMsOrNull(row.effective_at),
      strongLastCycle: row.strong_last_cycle === 1,
      quarantined: row.quarantined === 1,
      stableLevel: row.stable_level,
      lastReadAtMs: toMsOrNull(row.last_read_at),
      firstReadAtMs: toMsOrNull(row.first_read_at),
      lastRainAtMs: toMsOrNull(row.last_rain_at),
    }))
    // O estado é gravado inteiro a cada ciclo: a linha mais antiga diz quando ele foi gravado.
    return { savedAtMs: Math.min(...updatedAt), stability, stations }
  }

  async startRun(run: {
    startedAt: string
    startKind: EvidenceRoutineRun['startKind']
    gapMinutes: number | null
  }): Promise<number> {
    const row = this.db
      .prepare(
        `INSERT INTO evidence_routine_runs (started_at, status, start_kind, gap_minutes)
         VALUES (?, 'em_andamento', ?, ?) RETURNING id`,
      )
      .get(run.startedAt, run.startKind, run.gapMinutes)
    return idRowSchema.parse(row).id
  }

  async completeRun(
    runId: number,
    result: {
      finishedAt: string
      stationsRead: number
      stationsFailed: number
      cemadenPostsRead: number
    },
    snapshot: EvidenceStateSnapshot,
  ): Promise<void> {
    const savedAt = toIso(snapshot.savedAtMs)
    const insertStability = this.db.prepare(
      `INSERT INTO evidence_states (evidence_key, kind, stable_level, rising_level, rising_since,
         last_at_or_above_stable, last_observed, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    const insertStation = this.db.prepare(
      `INSERT INTO station_evidence_states (station_key, network, samples_json, intensity_mm_per_hour,
         effective_mm_per_hour, effective_at, strong_last_cycle, quarantined, stable_level,
         last_read_at, first_read_at, last_rain_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    const updateRun = this.db.prepare(
      `UPDATE evidence_routine_runs
       SET finished_at = ?, status = 'ok', stations_read = ?, stations_failed = ?, cemaden_posts_read = ?
       WHERE id = ?`,
    )

    runInTransaction(this.db, () => {
      this.db.exec('DELETE FROM evidence_states')
      this.db.exec('DELETE FROM station_evidence_states')
      for (const state of snapshot.stability) {
        insertStability.run(
          state.key,
          kindOf(state.key),
          state.stableLevel,
          state.risingLevel,
          toIso(state.risingSinceMs),
          toIso(state.lastAtOrAboveStableMs),
          toIso(state.lastObservedMs),
          savedAt,
        )
      }
      for (const state of snapshot.stations) {
        insertStation.run(
          state.key,
          state.network,
          JSON.stringify(state.samples),
          state.intensityMmPerHour,
          state.effectiveMmPerHour,
          toIsoOrNull(state.effectiveAtMs),
          state.strongLastCycle ? 1 : 0,
          state.quarantined ? 1 : 0,
          state.stableLevel,
          toIsoOrNull(state.lastReadAtMs),
          toIsoOrNull(state.firstReadAtMs),
          toIsoOrNull(state.lastRainAtMs),
          savedAt,
        )
      }
      updateRun.run(
        result.finishedAt,
        result.stationsRead,
        result.stationsFailed,
        result.cemadenPostsRead,
        runId,
      )
    })
  }

  async failRun(runId: number, result: { finishedAt: string; error: string }): Promise<void> {
    this.db
      .prepare(
        `UPDATE evidence_routine_runs SET finished_at = ?, status = 'erro', error = ? WHERE id = ?`,
      )
      .run(result.finishedAt, result.error, runId)
  }

  async lastRun(): Promise<EvidenceRoutineRun | null> {
    const row = this.db
      .prepare('SELECT * FROM evidence_routine_runs ORDER BY started_at DESC, id DESC LIMIT 1')
      .get()
    return row === undefined ? null : toRun(row)
  }

  async listRuns(filter: { since?: string } = {}): Promise<EvidenceRoutineRun[]> {
    const rows =
      filter.since === undefined
        ? this.db.prepare('SELECT * FROM evidence_routine_runs ORDER BY started_at, id').all()
        : this.db
            .prepare(
              'SELECT * FROM evidence_routine_runs WHERE started_at >= ? ORDER BY started_at, id',
            )
            .all(filter.since)
    return rows.map(toRun)
  }
}
