import { logger } from '../../lib/logger.js'
import type {
  MonitoringStartKind,
  PointDailyIncrement,
  PointMonitoringRepository,
  PointMonitoringState,
  PointStateChange,
  PointStateChangeReason,
} from '../../repositories/point-monitoring-repository.js'
import { getSaoPauloTodayIso } from '../../utils/temporal.js'

/** Sem execução por mais de 2 intervalos, o período conta como lacuna (sem monitoramento). */
export const MONITORING_GAP_CYCLES = 2

/** Folga para o atraso natural entre ciclos da rotina de evidências, que chama o monitoramento. */
const DUE_TOLERANCE_MS = 30_000

/** Nível a partir do qual o ponto está em alerta (ALERTA ou CRÍTICO). */
const ALERT_LEVEL = 2

export interface PointMonitoringRoutineOptions {
  repository: PointMonitoringRepository
  /** Pontos salvos não arquivados (o clique livre nunca é monitorado). */
  listPoints: () => Promise<readonly { id: string }[]>
  /** Avalia o ponto com o mesmo serviço da cena (preparação guardada, sem Overpass). */
  evaluatePoint: (pointId: string) => Promise<PointMonitoringState>
  intervalSeconds: number
  nowFn?: () => Date
}

export interface PointMonitoringCycleSummary {
  startedAt: string
  startKind: MonitoringStartKind
  gapMinutes: number | null
  pointsEvaluated: number
  pointsFailed: number
  changesWritten: number
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function hasChanged(previous: PointMonitoringState, current: PointMonitoringState): boolean {
  return (
    previous.severityLevel !== current.severityLevel ||
    previous.evidenceOrigin !== current.evidenceOrigin
  )
}

interface CycleStart {
  kind: MonitoringStartKind
  gapMinutes: number | null
  previousRunMs: number | null
  /** Estado de cada ponto que vale como anterior (vazio no início limpo). */
  states: Map<string, PointMonitoringState>
  /** Pontos que já têm estado gravado (voltam com `retomada`, não `inicio`). */
  knownPoints: Set<string>
}

/**
 * Monitoramento contínuo dos pontos salvos (B-39). Roda depois de cada ciclo da rotina de
 * evidências, no intervalo próprio, e avalia cada ponto não arquivado com o mesmo serviço da cena.
 * Grava só as mudanças de nível ou de origem (com o motivo e o resumo dos trechos), o resumo do dia
 * e a execução: os intervalos sem execução são os períodos sem monitoramento.
 */
export class PointMonitoringRoutine {
  private readonly intervalMs: number
  private readonly gapThresholdMs: number
  private readonly nowFn: () => Date
  private lastRunAtMs: number | null = null
  private states = new Map<string, PointMonitoringState>()
  private running = false

  constructor(private readonly options: PointMonitoringRoutineOptions) {
    this.intervalMs = options.intervalSeconds * 1000
    this.gapThresholdMs = this.intervalMs * MONITORING_GAP_CYCLES
    this.nowFn = options.nowFn ?? (() => new Date())
  }

  /** Roda se o intervalo próprio já passou desde a execução anterior (ou se é a primeira). */
  async runIfDue(): Promise<PointMonitoringCycleSummary | null> {
    if (this.running) {
      return null
    }
    const nowMs = this.nowFn().getTime()
    if (this.lastRunAtMs !== null && nowMs - this.lastRunAtMs < this.intervalMs - DUE_TOLERANCE_MS) {
      return null
    }
    return this.runCycle()
  }

  async runCycle(): Promise<PointMonitoringCycleSummary> {
    this.running = true
    try {
      return await this.executeCycle()
    } catch (error) {
      // Sem a execução gravada, a próxima recomeça do que está no armazenamento.
      this.lastRunAtMs = null
      this.states = new Map()
      throw error
    } finally {
      this.running = false
    }
  }

  private async executeCycle(): Promise<PointMonitoringCycleSummary> {
    const now = this.nowFn()
    const nowMs = now.getTime()
    const at = now.toISOString()
    const start = await this.resolveStart(nowMs)
    const runId = await this.options.repository.startRun({
      startedAt: at,
      startKind: start.kind,
      gapMinutes: start.gapMinutes,
    })
    this.lastRunAtMs = nowMs

    try {
      const date = getSaoPauloTodayIso(now)
      const elapsedMinutes =
        start.previousRunMs !== null && start.kind !== 'inicio_limpo'
          ? (nowMs - start.previousRunMs) / 60_000
          : 0
      const points = await this.options.listPoints()
      const nextStates = new Map<string, PointMonitoringState>()
      const changes: PointStateChange[] = []
      const daily: PointDailyIncrement[] = []
      let pointsFailed = 0

      for (const point of points) {
        const previous = start.states.get(point.id)
        let current: PointMonitoringState
        try {
          current = await this.options.evaluatePoint(point.id)
        } catch (error) {
          pointsFailed += 1
          if (previous) {
            nextStates.set(point.id, previous)
          }
          logger.warn({ pointId: point.id, err: toErrorMessage(error) }, 'Ponto não avaliado no monitoramento')
          continue
        }

        const reason: PointStateChangeReason | null = previous
          ? hasChanged(previous, current)
            ? 'mudanca'
            : null
          : start.knownPoints.has(point.id)
            ? 'retomada'
            : 'inicio'
        if (reason) {
          changes.push({ ...current, pointId: point.id, at, reason })
        }

        const inAlert = current.severityLevel >= ALERT_LEVEL
        daily.push({
          pointId: point.id,
          date,
          creditedLevel: previous ? previous.severityLevel : null,
          creditedMinutes: previous ? elapsedMinutes : 0,
          currentLevel: current.severityLevel,
          enteredAlert: inAlert && (!previous || previous.severityLevel < ALERT_LEVEL),
          alertAt: inAlert ? at : null,
        })
        nextStates.set(point.id, current)
      }

      const pointsEvaluated = points.length - pointsFailed
      await this.options.repository.completeRun(runId, {
        finishedAt: this.nowFn().toISOString(),
        pointsEvaluated,
        pointsFailed,
        changes,
        daily,
      })
      this.states = nextStates

      const summary: PointMonitoringCycleSummary = {
        startedAt: at,
        startKind: start.kind,
        gapMinutes: start.gapMinutes,
        pointsEvaluated,
        pointsFailed,
        changesWritten: changes.length,
      }
      logger.info(summary, 'Ciclo do monitoramento dos pontos concluído')
      return summary
    } catch (error) {
      await this.options.repository
        .failRun(runId, { finishedAt: this.nowFn().toISOString(), error: toErrorMessage(error) })
        .catch((persistError: unknown) => {
          logger.warn({ err: toErrorMessage(persistError) }, 'Falha do monitoramento não registrada')
        })
      throw error
    }
  }

  /**
   * Contínuo (mesmo processo, a até 2 intervalos), retomada (reinício a até 2 intervalos: vale o
   * último estado gravado) ou início limpo (sem anterior, ou lacuna: cada ponto grava o estado de novo).
   */
  private async resolveStart(nowMs: number): Promise<CycleStart> {
    if (this.lastRunAtMs !== null) {
      const elapsedMs = nowMs - this.lastRunAtMs
      if (elapsedMs <= this.gapThresholdMs) {
        return {
          kind: 'continuo',
          gapMinutes: null,
          previousRunMs: this.lastRunAtMs,
          states: this.states,
          knownPoints: new Set(this.states.keys()),
        }
      }
      return {
        kind: 'inicio_limpo',
        gapMinutes: Math.round(elapsedMs / 60_000),
        previousRunMs: this.lastRunAtMs,
        states: new Map(),
        knownPoints: new Set(this.states.keys()),
      }
    }

    const [previousRun, stored] = await Promise.all([
      this.options.repository.lastRun(),
      this.options.repository.latestStates(),
    ])
    const knownPoints = new Set(stored.keys())
    if (!previousRun) {
      return { kind: 'inicio_limpo', gapMinutes: null, previousRunMs: null, states: new Map(), knownPoints }
    }
    const previousRunMs = Date.parse(previousRun.startedAt)
    const gapMinutes = Math.round((nowMs - previousRunMs) / 60_000)
    if (nowMs - previousRunMs <= this.gapThresholdMs) {
      return {
        kind: 'retomada',
        gapMinutes,
        previousRunMs,
        states: new Map([...stored].map(([pointId, change]) => [pointId, change])),
        knownPoints,
      }
    }
    return { kind: 'inicio_limpo', gapMinutes, previousRunMs, states: new Map(), knownPoints }
  }
}
