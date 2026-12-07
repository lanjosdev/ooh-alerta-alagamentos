import type { EvidenceOrigin, SceneDriverKind, SeverityLevel } from '../services/alerts/alert-types.js'
import type { SegmentState } from '../services/player/player-types.js'

/**
 * Monitoramento contínuo dos pontos salvos (B-39, migração v11). Os instantes vêm em ISO-8601;
 * as datas do resumo diário são as de São Paulo (`YYYY-MM-DD`).
 */

/**
 * Como a execução começou:
 * - `continuo`: a anterior foi a até 2 intervalos, no mesmo processo;
 * - `retomada`: primeira execução depois de reiniciar, com a anterior a até 2 intervalos (o
 *   estado de cada ponto é o último gravado);
 * - `inicio_limpo`: sem execução anterior, ou com lacuna maior que 2 intervalos (o estado anterior
 *   é descartado e cada ponto grava o seu estado de novo).
 */
export type MonitoringStartKind = 'continuo' | 'retomada' | 'inicio_limpo'

/** Por que a linha foi gravada: primeiro estado do ponto, mudança ou volta depois de uma lacuna. */
export type PointStateChangeReason = 'inicio' | 'mudanca' | 'retomada'

/** Resumo dos trechos na hora da mudança. */
export interface PointSegmentSummary {
  /** Trechos por estado do momento (só os que têm `segmentState`). */
  counts: Partial<Record<SegmentState, number>>
  /** Vias com trecho provável ou confirmado (as que elevam a cena), em ordem alfabética. */
  elevatingStreets: string[]
  /** Via citada pelo motivo da cena, quando há. */
  driverStreet: string | null
}

/** Estado de um ponto numa execução do monitoramento. */
export interface PointMonitoringState {
  severityLevel: SeverityLevel
  evidenceOrigin: EvidenceOrigin | null
  sceneDriverKind: SceneDriverKind
  segmentSummary: PointSegmentSummary
}

export interface PointStateChange extends PointMonitoringState {
  pointId: string
  at: string
  reason: PointStateChangeReason
}

/** Minutos de um ponto em cada nível num dia, alertas (entradas em ALERTA ou CRÍTICO) e o primeiro. */
export interface PointDailySummary {
  pointId: string
  date: string
  minutesByLevel: { normal: number; atencao: number; alerta: number; critico: number }
  alerts: number
  firstAlertAt: string | null
  maxSeverityLevel: SeverityLevel
}

/** Acréscimo de uma execução ao resumo do dia (somado ao que já existe). */
export interface PointDailyIncrement {
  pointId: string
  date: string
  /** Nível que valeu desde a execução anterior; null quando o período não é conhecido. */
  creditedLevel: SeverityLevel | null
  creditedMinutes: number
  currentLevel: SeverityLevel
  /** O ponto entrou em ALERTA ou CRÍTICO nesta execução. */
  enteredAlert: boolean
  /** Instante desta execução, se o ponto está em ALERTA ou CRÍTICO (guarda o primeiro do dia). */
  alertAt: string | null
}

export type MonitoringRunStatus = 'em_andamento' | 'ok' | 'erro'

export interface MonitoringRun {
  id: number
  startedAt: string
  finishedAt: string | null
  status: MonitoringRunStatus
  startKind: MonitoringStartKind
  /** Minutos desde a execução anterior quando houve reinício ou lacuna; null no contínuo. */
  gapMinutes: number | null
  pointsEvaluated: number | null
  pointsFailed: number | null
  changesWritten: number | null
  error: string | null
}

export interface PointMonitoringRepository {
  lastRun(): Promise<MonitoringRun | null>
  /** Última execução concluída antes do instante (para a lacuna no início da janela). */
  lastCompletedRunBefore(at: string): Promise<MonitoringRun | null>
  /** Execuções iniciadas em `[from, to]`, da mais antiga para a mais nova. */
  listRuns(filter: { from: string; to: string }): Promise<MonitoringRun[]>
  startRun(run: {
    startedAt: string
    startKind: MonitoringStartKind
    gapMinutes: number | null
  }): Promise<number>
  /** Grava as mudanças, soma o resumo do dia e fecha a execução numa transação só. */
  completeRun(
    runId: number,
    result: {
      finishedAt: string
      pointsEvaluated: number
      pointsFailed: number
      changes: PointStateChange[]
      daily: PointDailyIncrement[]
    },
  ): Promise<void>
  failRun(runId: number, result: { finishedAt: string; error: string }): Promise<void>
  /** Último estado gravado de cada ponto. */
  latestStates(): Promise<Map<string, PointStateChange>>
  /** Último estado do ponto gravado antes do instante (o estado no início da janela). */
  lastChangeBefore(pointId: string, at: string): Promise<PointStateChange | null>
  /** Mudanças do ponto em `[from, to]`, da mais antiga para a mais nova. */
  listChanges(pointId: string, filter: { from: string; to: string }): Promise<PointStateChange[]>
  /** Resumos do ponto entre as datas (inclusive). */
  listDailySummaries(
    pointId: string,
    filter: { fromDate: string; toDate: string },
  ): Promise<PointDailySummary[]>
}
