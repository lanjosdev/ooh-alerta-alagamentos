import { describe, expect, it } from 'vitest'
import { MemoryCache } from '../../lib/cache.js'
import type { CgeStation } from '../../providers/cge-sp/cge-sp-stations.js'
import type {
  FloodingMonitorProvider,
  StationRainfall,
} from '../../providers/flooding-monitor-provider.js'
import { findProbableSegments } from '../segments/probable-segments.js'
import { CityEvidenceRoutine } from './city-evidence-routine.js'
import { EvidenceStabilityTracker } from './evidence-stability-tracker.js'

const MIN = 60_000
const START_MS = Date.parse('2026-12-10T18:00:00Z')

// Duas estações a ~3 km uma da outra e uma terceira longe (> 10 km).
const STATIONS: CgeStation[] = [
  { id: 'A', name: 'Estação A', zone: 'Zona Oeste', latitude: -23.56, longitude: -46.7 },
  { id: 'B', name: 'Estação B', zone: 'Zona Oeste', latitude: -23.57, longitude: -46.675 },
  { id: 'C', name: 'Estação C', zone: 'Zona Leste', latitude: -23.55, longitude: -46.45 },
]

function createHarness() {
  let nowMs = START_MS
  const accumulated: Record<string, number> = { A: 0, B: 0, C: 0 }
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
  const routine = new CityEvidenceRoutine({
    floodingMonitorProvider: provider,
    // TTL de 1 s: cada ciclo de 5 min lê a estação de novo
    cache: new MemoryCache(() => nowMs),
    tracker: new EvidenceStabilityTracker(),
    cacheTtlSeconds: 1,
    intervalSeconds: 300,
    stations: STATIONS,
    stationRequestSpacingMs: 0,
    nowFn: now,
  })

  /** Avança 5 min somando a chuva do ciclo (mm) por estação e roda um ciclo. */
  async function cycle(rainMm: Partial<Record<string, number>>) {
    nowMs += 5 * MIN
    for (const [id, mm] of Object.entries(rainMm)) {
      accumulated[id] = (accumulated[id] ?? 0) + (mm ?? 0)
    }
    return routine.runCycle()
  }

  function advance(ms: number) {
    nowMs += ms
  }

  return { routine, cycle, now, advance }
}

// Ponto a ~1 km da estação A (dentro do raio máximo de 4 km)
const NEAR_A = { lat: -23.565, lon: -46.708 }

describe('CityEvidenceRoutine (B-47 v1, B-46)', () => {
  it('forma observação local por intensidade recente, confirmada por ciclos consecutivos', async () => {
    const { routine, cycle, now } = createHarness()
    await routine.runCycle()
    await cycle({ A: 2, B: 2 }) // 24 mm/h nas duas: chuva forte plausível
    let observation = routine.getLocalObservation(NEAR_A.lat, NEAR_A.lon, now())
    expect(observation).toMatchObject({ stationId: 'A', quarantined: false, stableLevel: 0 })
    expect(observation?.effectiveMmPerHour).toBeGreaterThanOrEqual(15)

    await cycle({ A: 2, B: 2 })
    await cycle({ A: 2, B: 2 }) // 10 min sustentados
    observation = routine.getLocalObservation(NEAR_A.lat, NEAR_A.lon, now())
    expect(observation?.stableLevel).toBe(1)
  })

  it('garoa acumulada não forma observação: conta a intensidade, não o acumulado', async () => {
    const { routine, cycle, now } = createHarness()
    await routine.runCycle()
    for (let i = 0; i < 6; i += 1) {
      await cycle({ A: 0.3, B: 0.3 }) // 3,6 mm/h
    }
    const observation = routine.getLocalObservation(NEAR_A.lat, NEAR_A.lon, now())
    expect(observation?.effectiveMmPerHour).toBeLessThan(15)
    expect(observation?.stableLevel).toBe(0)
  })

  it('põe em quarentena um salto isolado e implausível, sem formar observação', async () => {
    const { routine, cycle, now } = createHarness()
    await routine.runCycle()
    const summary = await cycle({ A: 30 }) // 30 mm em 5 min, vizinha B seca
    expect(summary.quarantinedStations).toEqual(['A'])
    expect(routine.getLocalObservation(NEAR_A.lat, NEAR_A.lon, now())?.quarantined).toBe(true)

    // O eco do salto na janela não confirma: sem chuva nova, segue em quarentena
    await cycle({})
    await cycle({})
    expect(routine.getLocalObservation(NEAR_A.lat, NEAR_A.lon, now())?.stableLevel).toBe(0)
  })

  it('libera a quarentena quando uma vizinha confirma a chuva', async () => {
    const { routine, cycle, now } = createHarness()
    await routine.runCycle()
    await cycle({ A: 30 })
    const summary = await cycle({ A: 2, B: 3 })
    expect(summary.quarantinedStations).toEqual([])
    expect(routine.getLocalObservation(NEAR_A.lat, NEAR_A.lon, now())?.quarantined).toBe(false)
  })

  it('não há observação local sem estação no raio máximo ou com leitura velha', async () => {
    const { routine, cycle, now, advance } = createHarness()
    await routine.runCycle()
    await cycle({ A: 1 })
    // Ponto a mais de 4 km de qualquer estação
    expect(routine.getLocalObservation(-23.68, -46.58, now())).toBeNull()
    expect(routine.getLocalObservation(NEAR_A.lat, NEAR_A.lon, now())).not.toBeNull()
    advance(20 * MIN)
    expect(routine.getLocalObservation(NEAR_A.lat, NEAR_A.lon, now())).toBeNull()
  })

  it('avalia os pontos conhecidos ao fim do ciclo e segue se uma estação falhar', async () => {
    let warmed = 0
    const provider: FloodingMonitorProvider = {
      providerName: 'cge-sp',
      getFloodingPoints: async () => [],
      getStationRainfall: async (stationId: string) => {
        if (stationId === 'B') {
          throw new Error('timeout')
        }
        return null
      },
    }
    const routine = new CityEvidenceRoutine({
      floodingMonitorProvider: provider,
      cache: new MemoryCache(),
      tracker: new EvidenceStabilityTracker(),
      cacheTtlSeconds: 1,
      stations: STATIONS,
      stationRequestSpacingMs: 0,
      warmKnownLocations: async () => {
        warmed += 1
      },
    })
    const summary = await routine.runCycle()
    expect(summary).toMatchObject({ stationsRead: 2, stationsFailed: 1 })
    expect(warmed).toBe(1)
  })
})

describe('CityEvidenceRoutine — validade (B-44) e provável (B-23)', () => {
  it('sem leitura ainda: não sabe há quanto tempo está sem chuva (null)', () => {
    const { routine, now } = createHarness()
    expect(routine.getDryMinutes(NEAR_A.lat, NEAR_A.lon, now())).toBeNull()
  })

  it('conta o tempo sem chuva desde a última leitura chuvosa (ou desde o início da rotina)', async () => {
    const { routine, cycle, now } = createHarness()
    await routine.runCycle()
    await cycle({})
    await cycle({})
    expect(routine.getDryMinutes(NEAR_A.lat, NEAR_A.lon, now())).toBe(10)

    await cycle({ A: 2, B: 2 })
    expect(routine.getDryMinutes(NEAR_A.lat, NEAR_A.lon, now())).toBe(0)
    for (let i = 0; i < 24; i += 1) {
      await cycle({})
    }
    expect(routine.getDryMinutes(NEAR_A.lat, NEAR_A.lon, now())).toBeGreaterThanOrEqual(60)
  })

  it('sem estação a até 4 km, usa a mais próxima só para o tempo sem chuva', async () => {
    const { routine, cycle, now } = createHarness()
    await routine.runCycle()
    await cycle({})
    expect(routine.getLocalObservation(-23.68, -46.58, now())).toBeNull()
    expect(routine.getDryMinutes(-23.68, -46.58, now())).toBe(5)
  })

  it('o provável expira sem renovação: some quando a observação da estação deixa de valer', async () => {
    const { routine, cycle, now } = createHarness()
    const chronicSegments = [
      {
        segmentId: 'cronico:0',
        streetName: 'R. CRONICA',
        latitude: NEAR_A.lat,
        longitude: NEAR_A.lon,
        distanceMeters: 120,
        onTarget: true,
        floodDays5y: 6,
      },
    ]
    const probableNow = () => findProbableSegments({ chronicSegments, reader: routine, now: now() })

    await routine.runCycle()
    expect(probableNow()).toEqual([])
    await cycle({ A: 2, B: 2 })
    expect(probableNow()).toEqual([]) // ainda não confirmada (10 min)
    await cycle({ A: 2, B: 2 })
    await cycle({ A: 2, B: 2 })
    expect(probableNow()).toHaveLength(1)

    // Chuva para: o provável segue pela permanência e expira sem nova leitura forte
    await cycle({})
    expect(probableNow()).toHaveLength(1)
    let cycles = 1
    while (probableNow().length > 0 && cycles < 30) {
      await cycle({})
      cycles += 1
    }
    expect(probableNow()).toEqual([])
    expect(cycles).toBeGreaterThanOrEqual(6) // pelo menos os 30 min de permanência
    expect(cycles).toBeLessThan(30)
  })
})
