import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { PointMonitoringState } from '../../repositories/point-monitoring-repository.js'
import { SqliteOohAssetRepository } from '../../repositories/sqlite/sqlite-ooh-asset-repository.js'
import { SqlitePointMonitoringRepository } from '../../repositories/sqlite/sqlite-point-monitoring-repository.js'
import { openStorageDatabase } from '../../storage/sqlite-database.js'
import type { SeverityLevel } from '../alerts/alert-types.js'
import { GetPointTimelineService } from './get-point-timeline-service.js'
import { PointMonitoringRoutine } from './point-monitoring-routine.js'

// 15:00 em São Paulo: o dia do resumo é o mesmo em todas as execuções.
const T0 = Date.parse('2026-12-10T18:00:00.000Z')
const MIN = 60_000
const INTERVAL_SECONDS = 300

function state(
  severityLevel: SeverityLevel,
  evidenceOrigin: PointMonitoringState['evidenceOrigin'] = severityLevel === 0 ? null : 'previsao',
): PointMonitoringState {
  return {
    severityLevel,
    evidenceOrigin,
    sceneDriverKind: severityLevel === 0 ? 'sem_risco' : 'previsao',
    segmentSummary: { counts: { sem_risco: 4 }, elevatingStreets: [], driverStreet: null },
  }
}

describe('PointMonitoringRoutine (B-39)', () => {
  let db: DatabaseSync
  let repository: SqlitePointMonitoringRepository
  let nowMs: number
  let points: { id: string }[]
  let states: Map<string, PointMonitoringState | Error>

  function createRoutine(): PointMonitoringRoutine {
    return new PointMonitoringRoutine({
      repository,
      listPoints: async () => points,
      evaluatePoint: async (pointId) => {
        const current = states.get(pointId) ?? state(0)
        if (current instanceof Error) {
          throw current
        }
        return current
      },
      intervalSeconds: INTERVAL_SECONDS,
      nowFn: () => new Date(nowMs),
    })
  }

  function advance(minutes: number): void {
    nowMs += minutes * MIN
  }

  async function changesOf(pointId: string) {
    return repository.listChanges(pointId, {
      from: new Date(T0 - 60 * MIN).toISOString(),
      to: new Date(nowMs + MIN).toISOString(),
    })
  }

  async function dailyOf(pointId: string) {
    const [summary] = await repository.listDailySummaries(pointId, {
      fromDate: '2026-12-10',
      toDate: '2026-12-10',
    })
    return summary
  }

  beforeEach(() => {
    db = openStorageDatabase(':memory:')
    repository = new SqlitePointMonitoringRepository(db)
    nowMs = T0
    points = [{ id: 'ponto-a' }, { id: 'ponto-b' }]
    states = new Map()
  })

  afterEach(() => {
    db.close()
  })

  it('grava o estado inicial e depois só as mudanças de nível ou de origem', async () => {
    const routine = createRoutine()

    expect(await routine.runCycle()).toMatchObject({
      startKind: 'inicio_limpo',
      gapMinutes: null,
      pointsEvaluated: 2,
      changesWritten: 2,
    })

    advance(5)
    expect(await routine.runCycle()).toMatchObject({ startKind: 'continuo', changesWritten: 0 })

    advance(5)
    states.set('ponto-a', state(1))
    expect(await routine.runCycle()).toMatchObject({ changesWritten: 1 })

    // Mesmo nível, outra origem: também é mudança.
    advance(5)
    states.set('ponto-a', state(1, 'observacao'))
    expect(await routine.runCycle()).toMatchObject({ changesWritten: 1 })

    const changes = await changesOf('ponto-a')
    expect(changes.map((change) => [change.reason, change.severityLevel, change.evidenceOrigin])).toEqual([
      ['inicio', 0, null],
      ['mudanca', 1, 'previsao'],
      ['mudanca', 1, 'observacao'],
    ])
    expect(await changesOf('ponto-b')).toHaveLength(1)

    // Minutos creditados ao nível que valia desde a execução anterior.
    expect(await dailyOf('ponto-a')).toMatchObject({
      minutesByLevel: { normal: 10, atencao: 5, alerta: 0, critico: 0 },
      alerts: 0,
      firstAlertAt: null,
      maxSeverityLevel: 1,
    })
  })

  it('conta cada entrada em ALERTA ou CRÍTICO e guarda o primeiro alerta do dia', async () => {
    const routine = createRoutine()
    await routine.runCycle()

    advance(5)
    states.set('ponto-a', state(2, 'provavel'))
    await routine.runCycle()
    const firstAlertAt = new Date(nowMs).toISOString()

    advance(5)
    states.set('ponto-a', state(3, 'confirmado'))
    await routine.runCycle()

    advance(5)
    states.set('ponto-a', state(1))
    await routine.runCycle()

    advance(5)
    states.set('ponto-a', state(2, 'provavel'))
    await routine.runCycle()

    expect(await dailyOf('ponto-a')).toMatchObject({
      minutesByLevel: { normal: 5, atencao: 5, alerta: 5, critico: 5 },
      alerts: 2,
      firstAlertAt,
      maxSeverityLevel: 3,
    })
  })

  it('ponto arquivado sai do monitoramento e ponto novo entra com `inicio`', async () => {
    const routine = createRoutine()
    await routine.runCycle()

    advance(5)
    points = [{ id: 'ponto-b' }, { id: 'ponto-c' }]
    states.set('ponto-a', state(3, 'confirmado'))
    expect(await routine.runCycle()).toMatchObject({ pointsEvaluated: 2, changesWritten: 1 })

    expect(await changesOf('ponto-a')).toHaveLength(1)
    expect((await changesOf('ponto-c')).map((change) => change.reason)).toEqual(['inicio'])
  })

  it('reinício a até 2 intervalos retoma o último estado gravado, sem regravar', async () => {
    await createRoutine().runCycle()

    advance(7)
    const restarted = createRoutine()
    expect(await restarted.runCycle()).toMatchObject({
      startKind: 'retomada',
      gapMinutes: 7,
      changesWritten: 0,
    })
    expect(await dailyOf('ponto-a')).toMatchObject({ minutesByLevel: { normal: 7 } })
  })

  it('depois de uma lacuna, cada ponto grava o estado de novo como `retomada`', async () => {
    await createRoutine().runCycle()

    advance(60)
    points = [...points, { id: 'ponto-c' }]
    const restarted = createRoutine()
    expect(await restarted.runCycle()).toMatchObject({
      startKind: 'inicio_limpo',
      gapMinutes: 60,
      changesWritten: 3,
    })
    expect((await changesOf('ponto-a')).map((change) => change.reason)).toEqual([
      'inicio',
      'retomada',
    ])
    expect((await changesOf('ponto-c')).map((change) => change.reason)).toEqual(['inicio'])
    // O período da lacuna não é creditado a nenhum nível.
    expect(await dailyOf('ponto-a')).toMatchObject({ minutesByLevel: { normal: 0 } })

    // No mesmo processo, um ciclo atrasado além de 2 intervalos também é lacuna.
    advance(15)
    expect(await restarted.runCycle()).toMatchObject({
      startKind: 'inicio_limpo',
      gapMinutes: 15,
      changesWritten: 3,
    })
  })

  it('roda só quando o intervalo próprio passou', async () => {
    const routine = createRoutine()
    expect(await routine.runIfDue()).not.toBeNull()
    advance(2)
    expect(await routine.runIfDue()).toBeNull()
    advance(3)
    expect(await routine.runIfDue()).toMatchObject({ startKind: 'continuo' })
  })

  it('ponto que falha na avaliação não interrompe os outros', async () => {
    states.set('ponto-a', new Error('cena indisponível'))
    expect(await createRoutine().runCycle()).toMatchObject({
      pointsEvaluated: 1,
      pointsFailed: 1,
      changesWritten: 1,
    })
    expect(await changesOf('ponto-a')).toHaveLength(0)
  })
})

describe('GetPointTimelineService (B-39)', () => {
  let db: DatabaseSync
  let repository: SqlitePointMonitoringRepository
  let nowMs: number
  let pointId: string

  beforeEach(async () => {
    db = openStorageDatabase(':memory:')
    repository = new SqlitePointMonitoringRepository(db)
    nowMs = T0
    const [first] = await new SqliteOohAssetRepository(db).listAll()
    pointId = first!.id
  })

  afterEach(() => {
    db.close()
  })

  function createService(): GetPointTimelineService {
    return new GetPointTimelineService({
      pointRepository: new SqliteOohAssetRepository(db),
      monitoringRepository: repository,
      intervalSeconds: INTERVAL_SECONDS,
      nowFn: () => new Date(nowMs),
    })
  }

  it('devolve mudanças, o estado no início da janela e as lacunas sem monitoramento', async () => {
    let levels: SeverityLevel[] = [0]
    const routine = new PointMonitoringRoutine({
      repository,
      listPoints: async () => [{ id: pointId }],
      evaluatePoint: async () => state(levels[0]!),
      intervalSeconds: INTERVAL_SECONDS,
      nowFn: () => new Date(nowMs),
    })

    await routine.runCycle() // 18:00, inicio
    nowMs += 5 * MIN
    levels = [2]
    await routine.runCycle() // 18:05, mudança
    nowMs += 40 * MIN
    await routine.runCycle() // 18:45, depois de lacuna: retomada
    nowMs += 5 * MIN // 18:50

    const timeline = await createService().execute({
      id: pointId,
      from: '2026-12-10T18:01:00.000Z',
    })

    expect(timeline.from).toBe('2026-12-10T18:01:00.000Z')
    expect(timeline.to).toBe('2026-12-10T18:50:00.000Z')
    expect(timeline.stateAtStart).toMatchObject({ reason: 'inicio', severityLevel: 0 })
    expect(timeline.changes.map((change) => [change.reason, change.severityLevel])).toEqual([
      ['mudanca', 2],
      ['retomada', 2],
    ])
    expect(timeline.gaps).toEqual([
      { from: '2026-12-10T18:05:00.000Z', to: '2026-12-10T18:45:00.000Z', minutes: 40 },
    ])
    expect(timeline.monitoring).toEqual({ intervalSeconds: 300, gapThresholdMinutes: 10 })
    expect(timeline.dailySummaries).toHaveLength(1)
  })

  it('sem execução nenhuma, a janela inteira é lacuna', async () => {
    const timeline = await createService().execute({ id: pointId })
    expect(timeline.gaps).toEqual([
      { from: '2026-12-09T18:00:00.000Z', to: '2026-12-10T18:00:00.000Z', minutes: 1440 },
    ])
    expect(timeline.changes).toEqual([])
  })

  it('valida a janela e o ponto', async () => {
    const service = createService()
    await expect(
      service.execute({ id: pointId, from: '2026-12-10T19:00:00.000Z' }),
    ).rejects.toMatchObject({ statusCode: 400 })
    await expect(
      service.execute({ id: pointId, from: '2026-10-01T00:00:00.000Z' }),
    ).rejects.toMatchObject({ statusCode: 400 })
    await expect(service.execute({ id: 'inexistente' })).rejects.toMatchObject({ statusCode: 404 })
  })
})
