import { describe, expect, it } from 'vitest'
import type { CuratedRoadSegment, OohAsset } from '../../repositories/ooh-asset-repository.js'
import type { StationObservation } from '../alerts/alert-types.js'
import type { CityEvidenceReader } from '../evidence/city-evidence-routine.js'
import {
  PROVISIONAL_STABILITY_POLICIES,
  PROVISIONAL_VALIDITY_THRESHOLDS,
} from '../evidence/provisional-evidence-thresholds.js'
import { collectChronicSegments, findProbableSegments, type ChronicSegment } from './probable-segments.js'

const LAT = -23.56
const LON = -46.7
// ~0,001° de latitude ≈ 111 m
const NORTH = (meters: number) => LAT + meters / 111_000

function road(segmentId: string, streetName: string, northMeters: number): CuratedRoadSegment {
  const lat = NORTH(northMeters)
  return {
    osmId: segmentId,
    streetName,
    highway: 'primary',
    isPrimaryCorridor: false,
    coordinates: [
      [LON - 0.002, lat],
      [LON, lat],
      [LON + 0.002, lat],
    ],
    segmentId,
  }
}

const ASSET: OohAsset = {
  id: 'ponto',
  name: 'Ponto',
  corridorName: 'Av. Alvo',
  neighborhood: 'Pinheiros',
  zone: 'Zona Oeste',
  latitude: LAT,
  longitude: LON,
  camera: { center: [LON, LAT], zoom: 16, bearing: 0, bounds: [[LON - 0.01, LAT - 0.01], [LON + 0.01, LAT + 0.01]] },
  aliases: [],
  roads: [
    road('alvo:0', 'AV ALVO', 50),
    road('vizinha:0', 'R VIZINHA', 200),
    road('longe:0', 'R LONGE', 800),
    road('suscetivel:0', 'R SUSCETIVEL', 100),
    road('pouco:0', 'R POUCO', 100),
  ],
}

const FLOOD_DAYS = new Map([
  ['alvo:0', 3],
  ['vizinha:0', 9],
  ['longe:0', 5],
  ['pouco:0', 2],
])

function observation(overrides: Partial<StationObservation> = {}): StationObservation {
  return {
    stationId: 'A',
    stationName: 'Estação A',
    network: 'cge',
    distanceMeters: 1000,
    intensityMmPerHour: 24,
    effectiveMmPerHour: 24,
    quarantined: false,
    stableLevel: 1,
    readAt: '2026-12-10T15:00:00-03:00',
    ...overrides,
  }
}

function reader(result: StationObservation | null): CityEvidenceReader {
  return { getLocalObservation: () => result }
}

function chronic(): ChronicSegment[] {
  return collectChronicSegments({
    asset: ASSET,
    segmentFloodDays: FLOOD_DAYS,
    targetSegmentIds: new Set(['alvo:0']),
  })
}

describe('collectChronicSegments (B-23)', () => {
  it('só trechos crônicos (≥ 3 dias em 5 anos); só suscetível ou pouco histórico ficam de fora', () => {
    const segments = chronic()
    expect(segments.map((segment) => segment.segmentId).sort()).toEqual(['alvo:0', 'longe:0', 'vizinha:0'])
    expect(segments.find((segment) => segment.segmentId === 'alvo:0')).toMatchObject({
      onTarget: true,
      floodDays5y: 3,
    })
  })

  it('mede a distância do local até o trecho', () => {
    const vizinha = chronic().find((segment) => segment.segmentId === 'vizinha:0')
    expect(vizinha?.distanceMeters).toBeGreaterThan(190)
    expect(vizinha?.distanceMeters).toBeLessThan(210)
  })
})

describe('findProbableSegments (B-23)', () => {
  const now = new Date('2026-12-10T18:00:00Z')

  it('crônico + observação local ativa: provável; a até o raio marca withinRadius', () => {
    const probable = findProbableSegments({ chronicSegments: chronic(), reader: reader(observation()), now })
    const byId = Object.fromEntries(probable.map((segment) => [segment.segmentId, segment]))
    expect(Object.keys(byId).sort()).toEqual(['alvo:0', 'longe:0', 'vizinha:0'])
    expect(byId['alvo:0']).toMatchObject({ withinRadius: true, onTarget: true, stationId: 'A' })
    expect(byId['vizinha:0']?.withinRadius).toBe(true)
    expect(byId['longe:0']?.withinRadius).toBe(false)
  })

  it('observação sem estação a até 4 km (null) não forma provável', () => {
    expect(findProbableSegments({ chronicSegments: chronic(), reader: reader(null), now })).toEqual([])
  })

  it('leitura em quarentena não forma provável', () => {
    const quarantined = reader(observation({ quarantined: true }))
    expect(findProbableSegments({ chronicSegments: chronic(), reader: quarantined, now })).toEqual([])
  })

  it('chuva ainda não confirmada (nível estável 0) não forma provável', () => {
    const pending = reader(observation({ stableLevel: 0 }))
    expect(findProbableSegments({ chronicSegments: chronic(), reader: pending, now })).toEqual([])
  })

  it('a validade do provável é a permanência da estação (DEC-22)', () => {
    expect(PROVISIONAL_VALIDITY_THRESHOLDS.probableHoldMinutes).toBe(
      PROVISIONAL_STABILITY_POLICIES.station.holdMinutes,
    )
  })
})
