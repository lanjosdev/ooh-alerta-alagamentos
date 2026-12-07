import type { OohPointRepository, OohPointStatus } from '../../repositories/ooh-asset-repository.js'
import type {
  PointDailySummary,
  PointMonitoringRepository,
  PointStateChange,
} from '../../repositories/point-monitoring-repository.js'
import { BadRequestError, NotFoundError } from '../../utils/application-error.js'
import { getSaoPauloTodayIso } from '../../utils/temporal.js'
import { MONITORING_GAP_CYCLES } from './point-monitoring-routine.js'

/** Janela padrão: as últimas 24 h. */
const DEFAULT_WINDOW_MS = 24 * 60 * 60 * 1000
/** Janela máxima de uma consulta. */
const MAX_WINDOW_MS = 31 * 24 * 60 * 60 * 1000

export interface GetPointTimelineInput {
  id: string
  /** ISO-8601 com fuso; padrão `to` − 24 h. */
  from?: string
  /** ISO-8601 com fuso; padrão agora (nunca depois de agora). */
  to?: string
}

export interface MonitoringGap {
  from: string
  to: string
  minutes: number
}

export interface PointTimeline {
  pointId: string
  pointName: string
  status: OohPointStatus
  from: string
  to: string
  monitoring: { intervalSeconds: number; gapThresholdMinutes: number }
  /** Estado que valia no início da janela (última mudança antes de `from`). */
  stateAtStart: PointStateChange | null
  changes: PointStateChange[]
  /** Períodos sem monitoramento dentro da janela (sem execução por mais de 2 intervalos). */
  gaps: MonitoringGap[]
  dailySummaries: PointDailySummary[]
}

export interface GetPointTimelineDependencies {
  pointRepository: OohPointRepository
  monitoringRepository: PointMonitoringRepository
  intervalSeconds: number
  nowFn?: () => Date
}

function toGap(fromMs: number, toMs: number): MonitoringGap {
  return {
    from: new Date(fromMs).toISOString(),
    to: new Date(toMs).toISOString(),
    minutes: Math.round((toMs - fromMs) / 60_000),
  }
}

/**
 * Linha do tempo de um ponto salvo (B-39): mudanças de estado, lacunas sem monitoramento e resumos
 * diários. Pontos arquivados continuam consultáveis (o histórico fica).
 */
export class GetPointTimelineService {
  private readonly nowFn: () => Date

  constructor(private readonly deps: GetPointTimelineDependencies) {
    this.nowFn = deps.nowFn ?? (() => new Date())
  }

  async execute(input: GetPointTimelineInput): Promise<PointTimeline> {
    const nowMs = this.nowFn().getTime()
    const toMs = Math.min(input.to ? Date.parse(input.to) : nowMs, nowMs)
    const fromMs = input.from ? Date.parse(input.from) : toMs - DEFAULT_WINDOW_MS
    if (fromMs >= toMs) {
      throw new BadRequestError('Parâmetro `from` deve ser anterior a `to` (e ao momento atual)')
    }
    if (toMs - fromMs > MAX_WINDOW_MS) {
      throw new BadRequestError('Janela máxima da linha do tempo: 31 dias')
    }

    const record = await this.deps.pointRepository.findRecord(input.id)
    if (!record) {
      throw new NotFoundError(`Ponto '${input.id}' não encontrado`)
    }

    const from = new Date(fromMs).toISOString()
    const to = new Date(toMs).toISOString()
    const repository = this.deps.monitoringRepository
    const [stateAtStart, changes, gaps, dailySummaries] = await Promise.all([
      repository.lastChangeBefore(record.id, from),
      repository.listChanges(record.id, { from, to }),
      this.findGaps(fromMs, toMs),
      repository.listDailySummaries(record.id, {
        fromDate: getSaoPauloTodayIso(new Date(fromMs)),
        toDate: getSaoPauloTodayIso(new Date(toMs)),
      }),
    ])

    return {
      pointId: record.id,
      pointName: record.name,
      status: record.status,
      from,
      to,
      monitoring: {
        intervalSeconds: this.deps.intervalSeconds,
        gapThresholdMinutes: (this.deps.intervalSeconds * MONITORING_GAP_CYCLES) / 60,
      },
      stateAtStart,
      changes,
      gaps,
      dailySummaries,
    }
  }

  /** Lacunas: intervalos sem execução concluída maiores que 2 intervalos, recortados à janela. */
  private async findGaps(fromMs: number, toMs: number): Promise<MonitoringGap[]> {
    const thresholdMs = this.deps.intervalSeconds * 1000 * MONITORING_GAP_CYCLES
    const from = new Date(fromMs).toISOString()
    const [before, runs] = await Promise.all([
      this.deps.monitoringRepository.lastCompletedRunBefore(from),
      this.deps.monitoringRepository.listRuns({ from, to: new Date(toMs).toISOString() }),
    ])
    const times = runs.filter((run) => run.status === 'ok').map((run) => Date.parse(run.startedAt))

    const gaps: MonitoringGap[] = []
    let previousMs = before ? Date.parse(before.startedAt) : null
    for (const runMs of [...times, toMs]) {
      const sinceMs = previousMs ?? fromMs
      if (runMs - sinceMs > thresholdMs) {
        gaps.push(toGap(Math.max(sinceMs, fromMs), runMs))
      }
      previousMs = runMs
    }
    return gaps
  }
}
