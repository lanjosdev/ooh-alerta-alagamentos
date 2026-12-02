import { describe, expect, it } from 'vitest'
import type { CgeHistoryOccurrence } from '../../repositories/cge-history-repository.js'
import type { StoredOccurrenceLocation } from '../../repositories/cge-occurrence-location-repository.js'
import type { OohAsset } from '../../repositories/ooh-asset-repository.js'
import { readCuratedPointsV2 } from '../../repositories/seed/curated-points-v2.js'
import type { StoredSigrcOccurrence } from '../../repositories/sigrc-occurrence-repository.js'
import { aggregateFloodHistory } from './aggregate-flood-history.js'
import { PilotRoadIndex } from './locate-cge-occurrence.js'

// Ponto sintético com duas vias que se cruzam em (LON, LAT).
const LAT = -23.6
const LON = -46.6
const D = 0.002 // ~200 m

function asset(): OohAsset {
  const base = readCuratedPointsV2()[0]
  if (!base) {
    throw new Error('seed vazio')
  }
  return {
    ...base,
    id: 'p1',
    zone: 'Zona Sul',
    latitude: LAT,
    longitude: LON,
    roads: [
      {
        osmId: '1',
        streetName: 'Rua Alfa Beta',
        highway: 'residential',
        isPrimaryCorridor: true,
        coordinates: [
          [LON - D, LAT],
          [LON + D, LAT],
        ],
        segmentId: '1:0',
        role: 'alvo',
        distanceMeters: 0,
        inFrame: true,
        susceptibility: null,
      },
      {
        osmId: '2',
        streetName: 'Rua Gama Delta',
        highway: 'residential',
        isPrimaryCorridor: false,
        coordinates: [
          [LON, LAT - D],
          [LON, LAT + D],
        ],
        segmentId: '2:0',
        role: 'vizinho',
        distanceMeters: 0,
        inFrame: true,
        susceptibility: null,
      },
    ],
  }
}

function occurrence(key: string, date: string, street: string, passable = true): CgeHistoryOccurrence {
  return {
    occurrenceKey: key,
    referenceDate: date,
    zone: 'Zona Sul',
    neighborhood: 'Santo Amaro',
    street,
    direction: null,
    reference: 'R GAMA DELTA',
    timeWindow: 'De 10:00 a 11:00',
    windowStart: '10:00',
    windowEnd: '11:00',
    status: passable ? 'inativo-transitavel' : 'inativo-intransitavel',
    passable,
    fetchedAt: '2026-04-01T12:00:00.000Z',
  }
}

function location(key: string, quality: 'trecho' | 'aproximada'): StoredOccurrenceLocation {
  return {
    occurrenceKey: key,
    quality,
    method: quality === 'trecho' ? 'cruzamento' : null,
    latitude: quality === 'trecho' ? LAT : null,
    longitude: quality === 'trecho' ? LON + 0.0005 : null,
    pointIds: ['p1'],
    reason: quality === 'trecho' ? null : 'referencia-numero',
    locatorVersion: 1,
    pointsFingerprint: 'f',
    locatedAt: '2026-04-01T12:00:00.000Z',
  }
}

function sigrc(id: string, date: string, lon: number, lat: number): StoredSigrcOccurrence {
  return {
    layer: 'risco_ocorrencia_alagamento',
    id,
    occurrenceDate: `${date}Z`,
    occurrenceType: 'ALAGAMENTO',
    subprefecture: null,
    district: null,
    loadDate: null,
    sourceSystem: 'SIGRC',
    longitude: lon,
    latitude: lat,
    properties: {},
    firstSeenAt: '2026-04-01T12:00:00.000Z',
    lastSeenAt: '2026-04-01T12:00:00.000Z',
  }
}

describe('aggregateFloodHistory (B-15)', () => {
  const result = aggregateFloodHistory({
    referenceDate: '2026-03-31',
    index: new PilotRoadIndex([asset()]),
    occurrences: [
      occurrence('a', '2026-01-17', 'R ALFA BETA', false),
      // Mesmo dia e trecho, outro registro (ex.: outro sentido): conta uma vez.
      occurrence('a2', '2026-01-17', 'R ALFA BETA'),
      occurrence('b', '2026-01-27', 'R ALFA BETA'),
      occurrence('c', '2022-01-10', 'R ALFA BETA'),
      // Fora dos 5 anos.
      occurrence('d', '2020-01-10', 'R ALFA BETA'),
      occurrence('e', '2026-02-02', 'R ALFA BETA'),
    ],
    locations: [
      location('a', 'trecho'),
      location('a2', 'trecho'),
      location('b', 'trecho'),
      location('c', 'trecho'),
      location('d', 'trecho'),
      location('e', 'aproximada'),
    ],
    sigrc: [
      // Mesmo dia de uma ocorrência CGE, no mesmo trecho: não soma de novo.
      sigrc('s1', '2026-01-17', LON + 0.0008, LAT + 0.0001),
      // Só SIGRC.
      sigrc('s2', '2025-06-10', LON + 0.0008, LAT - 0.0001),
      // Longe de qualquer via (> 30 m).
      sigrc('s3', '2025-06-11', LON + 0.0008, LAT + 0.001),
    ],
  })

  function segment(period: string) {
    return result.segments.find((row) => row.segmentId === '1:0' && row.period === period)
  }

  it('conta dias com alagamento no trecho da própria via, sem duplicar CGE e SIGRC', () => {
    expect(segment('5y')).toEqual({
      pointId: 'p1',
      segmentId: '1:0',
      period: '5y',
      floodDays: 4,
      impassableDays: 1,
      cgeDays: 3,
      sigrcDays: 2,
      lastDate: '2026-01-27',
    })
    expect(result.segments.some((row) => row.segmentId === '2:0')).toBe(false)
  })

  it('acumula por período a partir da data de referência', () => {
    expect(segment('6m')?.floodDays).toBe(2)
    expect(segment('1y')?.floodDays).toBe(3)
    expect(segment('2y')?.floodDays).toBe(3)
    expect(segment('3y')?.floodDays).toBe(3)
  })

  it('guarda as aproximadas por via e a qualidade por ponto', () => {
    expect(result.streets.find((row) => row.period === '5y')).toMatchObject({
      pointId: 'p1',
      street: 'R ALFA BETA',
      floodDays: 1,
      lastDate: '2026-02-02',
    })
    expect(result.quality.find((row) => row.period === '5y')).toEqual({
      pointId: 'p1',
      period: '5y',
      trecho: 4,
      aproximada: 1,
    })
  })
})
