import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MemoryCache } from '../../lib/cache.js'
import type { CemadenStation } from '../../providers/cemaden/cemaden-stations.js'
import type { CgeStation } from '../../providers/cge-sp/cge-sp-stations.js'
import type {
  FloodingMonitorProvider,
  StationRainfall,
} from '../../providers/flooding-monitor-provider.js'
import {
  createSqliteRepositories,
  type StorageRepositories,
} from '../../repositories/sqlite/sqlite-repositories.js'
import { openStorageDatabase } from '../../storage/sqlite-database.js'
import { CityEvidenceRoutine } from './city-evidence-routine.js'
import { EvidenceStabilityTracker } from './evidence-stability-tracker.js'

const MIN = 60_000
const START_MS = Date.parse('2026-12-10T18:00:00Z')

// Duas estações do CGE a ~3 km uma da outra.
const CGE_STATIONS: CgeStation[] = [
  { id: 'A', name: 'Estação A', zone: 'Zona Oeste', latitude: -23.56, longitude: -46.7 },
  { id: 'B', name: 'Estação B', zone: 'Zona Oeste', latitude: -23.57, longitude: -46.675 },
]
// Uma estação do CGE longe (> 20 km) dos postos do CEMADEN abaixo.
const FAR_CGE: CgeStation[] = [
  { id: 'C', name: 'Estação C', zone: 'Zona Leste', latitude: -23.55, longitude: -46.45 },
]
// Dois postos do CEMADEN a ~3 km um do outro, longe da estação C.
const POSTS: CemadenStation[] = [
  { id: 'P1', code: 'P1', name: 'Posto 1', latitude: -23.6, longitude: -46.72 },
  { id: 'P2', code: 'P2', name: 'Posto 2', latitude: -23.61, longitude: -46.695 },
]

const NEAR_A = { lat: -23.565, lon: -46.708 }
const NEAR_P1 = { lat: -23.605, lon: -46.725 }

function createHarness(db: DatabaseSync, options: { cge?: CgeStation[]; posts?: CemadenStation[] } = {}) {
  let nowMs = START_MS
  const repositories: StorageRepositories = createSqliteRepositories(db)
  const accumulated: Record<string, number> = {}
  const provider: FloodingMonitorProvider = {
    providerName: 'cge-sp',
    getFloodingPoints: async () => [],
    getStationRainfall: async (stationId: string): Promise<StationRainfall> => ({
      stationId,
      stationName: stationId,
      currentPeriodMm: accumulated[stationId] ?? 0,
      previousPeriodMm: null,
      recentDeltaMm: null,
      resetTime: null,
      temperatureC: null,
      humidityPercent: null,
    }),
  }
  const now = () => new Date(nowMs)

  /** Uma instância da rotina (um "processo" do backend) sobre o mesmo armazenamento. */
  function createRoutine() {
    return new CityEvidenceRoutine({
      floodingMonitorProvider: provider,
      cache: new MemoryCache(() => nowMs),
      tracker: new EvidenceStabilityTracker(),
      cacheTtlSeconds: 1,
      intervalSeconds: 300,
      stations: options.cge ?? CGE_STATIONS,
      stationRequestSpacingMs: 0,
      stateRepository: repositories.evidenceStates,
      cemadenReadings: options.posts ? repositories.cemadenReadings : undefined,
      cemadenStations: options.posts,
      nowFn: now,
    })
  }

  function rain(mmByStation: Record<string, number>) {
    for (const [id, mm] of Object.entries(mmByStation)) {
      accumulated[id] = (accumulated[id] ?? 0) + mm
    }
  }

  /** Medições de 10 min do CEMADEN gravadas "pelo coletor", `minutesAgo` antes de agora. */
  async function cemaden(entries: Array<{ post: string; minutesAgo: number; mm: number }>) {
    await repositories.cemadenReadings.saveReadings(
      entries.map((entry) => ({
        stationId: entry.post,
        measuredAt: new Date(nowMs - entry.minutesAgo * MIN).toISOString(),
        fetchedAt: new Date(nowMs).toISOString(),
        lastValueMm: entry.mm,
        acc1hMm: null,
        acc3hMm: null,
        acc6hMm: null,
        acc12hMm: null,
        acc24hMm: null,
        acc48hMm: null,
        acc72hMm: null,
        acc96hMm: null,
      })),
    )
  }

  function advance(minutes: number) {
    nowMs += minutes * MIN
  }

  return { repositories, createRoutine, rain, cemaden, advance, now }
}

describe('CityEvidenceRoutine — estado gravado e retomada (B-47, B-06; PR 4E)', () => {
  let db: DatabaseSync

  beforeEach(() => {
    db = openStorageDatabase(':memory:')
  })

  afterEach(() => {
    db.close()
  })

  /** Primeira execução: 4 ciclos de chuva forte (24 mm/h) em A e B, até o nível estável subir. */
  async function confirmStrongRain(harness: ReturnType<typeof createHarness>) {
    const routine = harness.createRoutine()
    await routine.runCycle()
    for (let i = 0; i < 3; i += 1) {
      harness.advance(5)
      harness.rain({ A: 2, B: 2 })
      await routine.runCycle()
    }
    expect(routine.getLocalObservation(NEAR_A.lat, NEAR_A.lon, harness.now())?.stableLevel).toBe(1)
  }

  it('grava o estado a cada ciclo e, reiniciado dentro de 1 ciclo, retoma sem reconfirmar', async () => {
    const harness = createHarness(db)
    await confirmStrongRain(harness)

    harness.advance(2)
    harness.rain({ A: 0.8, B: 0.8 })
    const restarted = harness.createRoutine()
    const summary = await restarted.runCycle()

    expect(summary.startKind).toBe('retomada')
    expect(restarted.getLocalObservation(NEAR_A.lat, NEAR_A.lon, harness.now())).toMatchObject({
      stationId: 'A',
      network: 'cge',
      stableLevel: 1,
    })
    // O tempo sem chuva também continua: a estação choveu agora, não "começou a ler" agora.
    expect(restarted.getDryMinutes(NEAR_A.lat, NEAR_A.lon, harness.now())).toBe(0)

    const runs = await harness.repositories.evidenceStates.listRuns()
    expect(runs.map((run) => run.startKind)).toEqual([
      'inicio_limpo',
      'continuo',
      'continuo',
      'continuo',
      'retomada',
    ])
    expect(runs[0]?.gapMinutes).toBeNull()
    expect(runs[4]).toMatchObject({ status: 'ok', gapMinutes: 2, stationsRead: 2, stationsFailed: 0 })
  })

  it('estado mais velho que 1 ciclo é descartado: as evidências precisam ser confirmadas de novo', async () => {
    const harness = createHarness(db)
    await confirmStrongRain(harness)

    harness.advance(20)
    harness.rain({ A: 8, B: 8 })
    const restarted = harness.createRoutine()
    const summary = await restarted.runCycle()

    expect(summary.startKind).toBe('inicio_limpo')
    // Sem histórico, a estação não tem intensidade ainda: nada de observação forte.
    expect(restarted.getLocalObservation(NEAR_A.lat, NEAR_A.lon, harness.now())?.stableLevel).toBe(0)
    const lastRun = await harness.repositories.evidenceStates.lastRun()
    // A lacuna fica registrada no primeiro ciclo depois do reinício.
    expect(lastRun).toMatchObject({ startKind: 'inicio_limpo', gapMinutes: 20, status: 'ok' })
  })
})

describe('CityEvidenceRoutine — CEMADEN lido do coletor (B-48; PR 4E)', () => {
  let db: DatabaseSync

  beforeEach(() => {
    db = openStorageDatabase(':memory:')
  })

  afterEach(() => {
    db.close()
  })

  it('posto com chuva forte forma a observação local, confirmada como a do CGE', async () => {
    const harness = createHarness(db, { cge: FAR_CGE, posts: POSTS })
    // 4 mm a cada 10 min nos dois postos (24 mm/h), medições até 10 min atrás.
    await harness.cemaden(
      [40, 30, 20, 10].flatMap((minutesAgo) => [
        { post: 'P1', minutesAgo, mm: 4 },
        { post: 'P2', minutesAgo, mm: 4 },
      ]),
    )
    const routine = harness.createRoutine()
    const summary = await routine.runCycle()

    expect(summary.cemadenPostsRead).toBe(2)
    expect(routine.hasActiveCemadenWithin(NEAR_P1.lat, NEAR_P1.lon, harness.now())).toBe(true)
    // Janela de 30 min terminada 10 min antes do ciclo: 3 medições de 4 mm → 24 mm/h.
    expect(routine.getLocalObservation(NEAR_P1.lat, NEAR_P1.lon, harness.now())).toMatchObject({
      stationId: 'cemaden:P1',
      stationName: 'Posto 1',
      network: 'cemaden',
      intensityMmPerHour: 24,
      quarantined: false,
      stableLevel: 0,
    })

    for (let i = 0; i < 2; i += 1) {
      harness.advance(5)
      await harness.cemaden([
        { post: 'P1', minutesAgo: 0, mm: 4 },
        { post: 'P2', minutesAgo: 0, mm: 4 },
      ])
      await routine.runCycle()
    }
    expect(routine.getLocalObservation(NEAR_P1.lat, NEAR_P1.lon, harness.now())?.stableLevel).toBe(1)
  })

  it('medição ausente vale como "sem chuva": o posto só manda a cada 10 min quando chove', async () => {
    const harness = createHarness(db, { cge: FAR_CGE, posts: POSTS })
    await harness.cemaden(
      [30, 20, 10].flatMap((minutesAgo) => [
        { post: 'P1', minutesAgo, mm: 4 },
        { post: 'P2', minutesAgo, mm: 4 },
      ]),
    )
    const routine = harness.createRoutine()
    await routine.runCycle()
    expect(
      routine.getLocalObservation(NEAR_P1.lat, NEAR_P1.lon, harness.now())?.effectiveMmPerHour,
    ).toBeGreaterThanOrEqual(15)

    // A chuva parou: nenhuma medição nova por 45 min (o batimento sem chuva é de 1 h).
    for (let i = 0; i < 9; i += 1) {
      harness.advance(5)
      await routine.runCycle()
    }
    const observation = routine.getLocalObservation(NEAR_P1.lat, NEAR_P1.lon, harness.now())
    expect(observation?.intensityMmPerHour).toBe(0)
    expect(observation?.effectiveMmPerHour).toBeLessThan(15)
  })

  it('posto parado sai pela idade da leitura, e sem o coletor o CEMADEN fica ausente', async () => {
    const harness = createHarness(db, { cge: FAR_CGE, posts: POSTS })
    await harness.cemaden([{ post: 'P1', minutesAgo: 80, mm: 0 }])
    const routine = harness.createRoutine()
    const summary = await routine.runCycle()

    expect(summary.cemadenPostsRead).toBe(0)
    expect(routine.hasActiveCemadenWithin(NEAR_P1.lat, NEAR_P1.lon, harness.now())).toBe(false)
    expect(routine.getLocalObservation(NEAR_P1.lat, NEAR_P1.lon, harness.now())).toBeNull()

    // Sem o repositório do CEMADEN (coletor fora), a rotina nem considera os postos.
    const withoutCemaden = createHarness(db, { cge: FAR_CGE }).createRoutine()
    await withoutCemaden.runCycle()
    expect(withoutCemaden.hasActiveCemadenWithin(NEAR_P1.lat, NEAR_P1.lon, harness.now())).toBe(false)
  })

  it('uma medição implausível com os vizinhos secos fica em quarentena', async () => {
    const harness = createHarness(db, { cge: FAR_CGE, posts: POSTS })
    await harness.cemaden([
      { post: 'P1', minutesAgo: 10, mm: 30 },
      { post: 'P2', minutesAgo: 10, mm: 0 },
    ])
    const routine = harness.createRoutine()
    const summary = await routine.runCycle()

    expect(summary.quarantinedStations).toEqual(['cemaden:P1'])
    expect(routine.getLocalObservation(NEAR_P1.lat, NEAR_P1.lon, harness.now())).toMatchObject({
      stationId: 'cemaden:P1',
      quarantined: true,
      stableLevel: 0,
    })
  })
})
