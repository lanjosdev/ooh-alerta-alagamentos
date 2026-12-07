import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { runInTransaction } from '../../storage/sqlite-database.js'
import type {
  MonitoringRun,
  PointDailyIncrement,
  PointDailySummary,
  PointMonitoringRepository,
  PointStateChange,
} from '../point-monitoring-repository.js'

const severityLevelSchema = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)])

const runRowSchema = z.object({
  id: z.number().int(),
  started_at: z.string(),
  finished_at: z.string().nullable(),
  status: z.enum(['em_andamento', 'ok', 'erro']),
  start_kind: z.enum(['continuo', 'retomada', 'inicio_limpo']),
  gap_minutes: z.number().int().nullable(),
  points_evaluated: z.number().int().nullable(),
  points_failed: z.number().int().nullable(),
  changes_written: z.number().int().nullable(),
  error: z.string().nullable(),
})

const segmentSummarySchema = z.object({
  counts: z.partialRecord(
    z.enum([
      'sem_risco',
      'risco_moderado',
      'risco_alto',
      'provavel',
      'confirmado_transitavel',
      'confirmado_intransitavel',
    ]),
    z.number().int(),
  ),
  elevatingStreets: z.array(z.string()),
  driverStreet: z.string().nullable(),
})

const changeRowSchema = z.object({
  point_id: z.string(),
  at: z.string(),
  severity_level: severityLevelSchema,
  evidence_origin: z.enum(['previsao', 'observacao', 'provavel', 'confirmado']).nullable(),
  scene_driver_kind: z.enum([
    'ocorrencia',
    'ocorrencia_fora_do_raio',
    'ocorrencia_aproximada',
    'provavel',
    'chuva_intensa',
    'chuva_agora',
    'previsao',
    'sem_risco',
  ]),
  segment_summary_json: z.string(),
  reason: z.enum(['inicio', 'mudanca', 'retomada']),
})

const dailyRowSchema = z.object({
  point_id: z.string(),
  date: z.string(),
  minutes_normal: z.number().int(),
  minutes_atencao: z.number().int(),
  minutes_alerta: z.number().int(),
  minutes_critico: z.number().int(),
  alerts: z.number().int(),
  first_alert_at: z.string().nullable(),
  max_severity_level: severityLevelSchema,
})

const idRowSchema = z.object({ id: z.number().int() })

function toRun(row: unknown): MonitoringRun {
  const parsed = runRowSchema.parse(row)
  return {
    id: parsed.id,
    startedAt: parsed.started_at,
    finishedAt: parsed.finished_at,
    status: parsed.status,
    startKind: parsed.start_kind,
    gapMinutes: parsed.gap_minutes,
    pointsEvaluated: parsed.points_evaluated,
    pointsFailed: parsed.points_failed,
    changesWritten: parsed.changes_written,
    error: parsed.error,
  }
}

function toChange(row: unknown): PointStateChange {
  const parsed = changeRowSchema.parse(row)
  return {
    pointId: parsed.point_id,
    at: parsed.at,
    severityLevel: parsed.severity_level,
    evidenceOrigin: parsed.evidence_origin,
    sceneDriverKind: parsed.scene_driver_kind,
    segmentSummary: segmentSummarySchema.parse(JSON.parse(parsed.segment_summary_json)),
    reason: parsed.reason,
  }
}

function toDaily(row: unknown): PointDailySummary {
  const parsed = dailyRowSchema.parse(row)
  return {
    pointId: parsed.point_id,
    date: parsed.date,
    minutesByLevel: {
      normal: parsed.minutes_normal,
      atencao: parsed.minutes_atencao,
      alerta: parsed.minutes_alerta,
      critico: parsed.minutes_critico,
    },
    alerts: parsed.alerts,
    firstAlertAt: parsed.first_alert_at,
    maxSeverityLevel: parsed.max_severity_level,
  }
}

const CHANGE_COLUMNS =
  'point_id, at, severity_level, evidence_origin, scene_driver_kind, segment_summary_json, reason'

/** Minutos por nível na ordem das colunas (NORMAL, ATENÇÃO, ALERTA, CRÍTICO). */
function creditedMinutes(increment: PointDailyIncrement): [number, number, number, number] {
  const minutes: [number, number, number, number] = [0, 0, 0, 0]
  if (increment.creditedLevel !== null) {
    minutes[increment.creditedLevel] = Math.max(0, Math.round(increment.creditedMinutes))
  }
  return minutes
}

/** Monitoramento dos pontos no SQLite (B-39, migração v11). */
export class SqlitePointMonitoringRepository implements PointMonitoringRepository {
  constructor(private readonly db: DatabaseSync) {}

  async lastRun(): Promise<MonitoringRun | null> {
    const row = this.db
      .prepare('SELECT * FROM monitoring_runs ORDER BY started_at DESC, id DESC LIMIT 1')
      .get()
    return row === undefined ? null : toRun(row)
  }

  async lastCompletedRunBefore(at: string): Promise<MonitoringRun | null> {
    const row = this.db
      .prepare(
        `SELECT * FROM monitoring_runs WHERE status = 'ok' AND started_at < ?
         ORDER BY started_at DESC, id DESC LIMIT 1`,
      )
      .get(at)
    return row === undefined ? null : toRun(row)
  }

  async listRuns(filter: { from: string; to: string }): Promise<MonitoringRun[]> {
    return this.db
      .prepare(
        'SELECT * FROM monitoring_runs WHERE started_at >= ? AND started_at <= ? ORDER BY started_at, id',
      )
      .all(filter.from, filter.to)
      .map(toRun)
  }

  async startRun(run: {
    startedAt: string
    startKind: MonitoringRun['startKind']
    gapMinutes: number | null
  }): Promise<number> {
    const row = this.db
      .prepare(
        `INSERT INTO monitoring_runs (started_at, status, start_kind, gap_minutes)
         VALUES (?, 'em_andamento', ?, ?) RETURNING id`,
      )
      .get(run.startedAt, run.startKind, run.gapMinutes)
    return idRowSchema.parse(row).id
  }

  async completeRun(
    runId: number,
    result: {
      finishedAt: string
      pointsEvaluated: number
      pointsFailed: number
      changes: PointStateChange[]
      daily: PointDailyIncrement[]
    },
  ): Promise<void> {
    const insertChange = this.db.prepare(
      `INSERT INTO point_state_changes (${CHANGE_COLUMNS}, run_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    const upsertDaily = this.db.prepare(
      `INSERT INTO point_daily_summaries (point_id, date, minutes_normal, minutes_atencao,
         minutes_alerta, minutes_critico, alerts, first_alert_at, max_severity_level, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (point_id, date) DO UPDATE SET
         minutes_normal = minutes_normal + excluded.minutes_normal,
         minutes_atencao = minutes_atencao + excluded.minutes_atencao,
         minutes_alerta = minutes_alerta + excluded.minutes_alerta,
         minutes_critico = minutes_critico + excluded.minutes_critico,
         alerts = alerts + excluded.alerts,
         first_alert_at = COALESCE(first_alert_at, excluded.first_alert_at),
         max_severity_level = MAX(max_severity_level, excluded.max_severity_level),
         updated_at = excluded.updated_at`,
    )
    const updateRun = this.db.prepare(
      `UPDATE monitoring_runs
       SET finished_at = ?, status = 'ok', points_evaluated = ?, points_failed = ?, changes_written = ?
       WHERE id = ?`,
    )

    runInTransaction(this.db, () => {
      for (const change of result.changes) {
        insertChange.run(
          change.pointId,
          change.at,
          change.severityLevel,
          change.evidenceOrigin,
          change.sceneDriverKind,
          JSON.stringify(change.segmentSummary),
          change.reason,
          runId,
        )
      }
      for (const increment of result.daily) {
        const [normal, atencao, alerta, critico] = creditedMinutes(increment)
        upsertDaily.run(
          increment.pointId,
          increment.date,
          normal,
          atencao,
          alerta,
          critico,
          increment.enteredAlert ? 1 : 0,
          increment.alertAt,
          increment.currentLevel,
          result.finishedAt,
        )
      }
      updateRun.run(
        result.finishedAt,
        result.pointsEvaluated,
        result.pointsFailed,
        result.changes.length,
        runId,
      )
    })
  }

  async failRun(runId: number, result: { finishedAt: string; error: string }): Promise<void> {
    this.db
      .prepare(`UPDATE monitoring_runs SET finished_at = ?, status = 'erro', error = ? WHERE id = ?`)
      .run(result.finishedAt, result.error, runId)
  }

  async latestStates(): Promise<Map<string, PointStateChange>> {
    const rows = this.db
      .prepare(
        `SELECT ${CHANGE_COLUMNS} FROM point_state_changes AS c
         WHERE c.id = (SELECT MAX(id) FROM point_state_changes WHERE point_id = c.point_id)`,
      )
      .all()
    return new Map(rows.map(toChange).map((change) => [change.pointId, change]))
  }

  async lastChangeBefore(pointId: string, at: string): Promise<PointStateChange | null> {
    const row = this.db
      .prepare(
        `SELECT ${CHANGE_COLUMNS} FROM point_state_changes WHERE point_id = ? AND at < ?
         ORDER BY at DESC, id DESC LIMIT 1`,
      )
      .get(pointId, at)
    return row === undefined ? null : toChange(row)
  }

  async listChanges(
    pointId: string,
    filter: { from: string; to: string },
  ): Promise<PointStateChange[]> {
    return this.db
      .prepare(
        `SELECT ${CHANGE_COLUMNS} FROM point_state_changes WHERE point_id = ? AND at >= ? AND at <= ?
         ORDER BY at, id`,
      )
      .all(pointId, filter.from, filter.to)
      .map(toChange)
  }

  async listDailySummaries(
    pointId: string,
    filter: { fromDate: string; toDate: string },
  ): Promise<PointDailySummary[]> {
    return this.db
      .prepare(
        `SELECT * FROM point_daily_summaries WHERE point_id = ? AND date >= ? AND date <= ?
         ORDER BY date`,
      )
      .all(pointId, filter.fromDate, filter.toDate)
      .map(toDaily)
  }
}
