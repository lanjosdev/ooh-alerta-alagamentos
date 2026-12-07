import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openStorageDatabase } from '../../storage/sqlite-database.js'
import type { EvidenceStateSnapshot } from '../evidence-state-repository.js'
import { SqliteEvidenceStateRepository } from './sqlite-evidence-state-repository.js'

const T0 = Date.parse('2026-12-10T18:00:00.000Z')
const MIN = 60_000

function snapshot(savedAtMs: number, stableLevel: number): EvidenceStateSnapshot {
  return {
    savedAtMs,
    stability: [
      {
        key: 'forecast:-23.560:-46.700',
        stableLevel,
        risingLevel: null,
        risingSinceMs: savedAtMs - 10 * MIN,
        lastAtOrAboveStableMs: savedAtMs,
        lastObservedMs: savedAtMs,
      },
      {
        key: 'station:cemaden:3624',
        stableLevel: 0,
        risingLevel: 1,
        risingSinceMs: savedAtMs - 5 * MIN,
        lastAtOrAboveStableMs: savedAtMs,
        lastObservedMs: savedAtMs,
      },
    ],
    stations: [
      {
        key: 'cemaden:3624',
        network: 'cemaden',
        samples: [{ atMs: savedAtMs - 10 * MIN, valueMm: 4 }],
        intensityMmPerHour: 24,
        effectiveMmPerHour: 24,
        effectiveAtMs: savedAtMs,
        strongLastCycle: true,
        quarantined: false,
        stableLevel: 0,
        lastReadAtMs: savedAtMs - 10 * MIN,
        firstReadAtMs: savedAtMs - 10 * MIN,
        lastRainAtMs: savedAtMs,
      },
    ],
  }
}

describe('SqliteEvidenceStateRepository (migração v10)', () => {
  let db: DatabaseSync
  let repository: SqliteEvidenceStateRepository

  beforeEach(() => {
    db = openStorageDatabase(':memory:')
    repository = new SqliteEvidenceStateRepository(db)
  })

  afterEach(() => {
    db.close()
  })

  it('sem nada gravado, não há estado nem ciclo', async () => {
    expect(await repository.loadSnapshot()).toBeNull()
    expect(await repository.lastRun()).toBeNull()
  })

  it('fecha o ciclo e grava o estado numa transação; o ciclo seguinte substitui o estado', async () => {
    const first = await repository.startRun({
      startedAt: new Date(T0).toISOString(),
      startKind: 'inicio_limpo',
      gapMinutes: null,
    })
    await repository.completeRun(
      first,
      { finishedAt: new Date(T0).toISOString(), stationsRead: 28, stationsFailed: 1, cemadenPostsRead: 63 },
      snapshot(T0, 0),
    )
    expect(await repository.loadSnapshot()).toEqual(snapshot(T0, 0))

    const second = await repository.startRun({
      startedAt: new Date(T0 + 5 * MIN).toISOString(),
      startKind: 'continuo',
      gapMinutes: null,
    })
    expect(await repository.lastRun()).toMatchObject({ id: second, status: 'em_andamento', finishedAt: null })
    await repository.completeRun(
      second,
      {
        finishedAt: new Date(T0 + 5 * MIN).toISOString(),
        stationsRead: 28,
        stationsFailed: 0,
        cemadenPostsRead: 63,
      },
      snapshot(T0 + 5 * MIN, 1),
    )

    const loaded = await repository.loadSnapshot()
    expect(loaded?.savedAtMs).toBe(T0 + 5 * MIN)
    expect(loaded?.stability).toHaveLength(2)
    expect(loaded?.stability[0]?.stableLevel).toBe(1)
    const runs = await repository.listRuns()
    expect(runs).toHaveLength(2)
    expect(runs[0]).toMatchObject({
      status: 'ok',
      startKind: 'inicio_limpo',
      stationsRead: 28,
      stationsFailed: 1,
      cemadenPostsRead: 63,
    })
    expect(await repository.listRuns({ since: new Date(T0 + MIN).toISOString() })).toHaveLength(1)
  })

  it('registra a falha do ciclo sem tocar no estado gravado', async () => {
    const ok = await repository.startRun({
      startedAt: new Date(T0).toISOString(),
      startKind: 'inicio_limpo',
      gapMinutes: null,
    })
    await repository.completeRun(
      ok,
      { finishedAt: new Date(T0).toISOString(), stationsRead: 1, stationsFailed: 0, cemadenPostsRead: 0 },
      snapshot(T0, 1),
    )
    const failed = await repository.startRun({
      startedAt: new Date(T0 + 5 * MIN).toISOString(),
      startKind: 'continuo',
      gapMinutes: null,
    })
    await repository.failRun(failed, { finishedAt: new Date(T0 + 6 * MIN).toISOString(), error: 'boom' })

    expect(await repository.lastRun()).toMatchObject({ id: failed, status: 'erro', error: 'boom' })
    expect((await repository.loadSnapshot())?.savedAtMs).toBe(T0)
  })

  it('recusa evidência sem classe conhecida e desfaz a transação inteira', async () => {
    const run = await repository.startRun({
      startedAt: new Date(T0).toISOString(),
      startKind: 'inicio_limpo',
      gapMinutes: null,
    })
    const invalid = snapshot(T0, 0)
    invalid.stability.push({ ...invalid.stability[0], key: 'desconhecida:1' })

    await expect(
      repository.completeRun(
        run,
        { finishedAt: new Date(T0).toISOString(), stationsRead: 1, stationsFailed: 0, cemadenPostsRead: 0 },
        invalid,
      ),
    ).rejects.toThrow('Chave de evidência sem classe conhecida')
    expect(await repository.loadSnapshot()).toBeNull()
    expect(await repository.lastRun()).toMatchObject({ status: 'em_andamento' })
  })
})
