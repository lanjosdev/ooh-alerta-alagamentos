import { describe, expect, it } from 'vitest'
import type { CgeHistoryOccurrence } from '../../repositories/cge-history-repository.js'
import type { StoredOccurrenceLocation } from '../../repositories/cge-occurrence-location-repository.js'
import type { OohAsset } from '../../repositories/ooh-asset-repository.js'
import { readCuratedPointsV2 } from '../../repositories/seed/curated-points-v2.js'
import { PilotRoadIndex } from '../history/locate-cge-occurrence.js'
import {
  computeSceneFloodDays,
  SegmentFloodDaysProvider,
  toSegmentPropensity,
  type FloodHistoryDataset,
} from './segment-propensity.js'

const LAT = -23.6
const LON = -46.6
const D = 0.002

function asset(id: string): OohAsset {
  const base = readCuratedPointsV2()[0]
  if (!base) {
    throw new Error('seed vazio')
  }
  return {
    ...base,
    id,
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
    ],
  }
}

function occurrence(key: string, date: string): CgeHistoryOccurrence {
  return {
    occurrenceKey: key,
    referenceDate: date,
    zone: 'Zona Sul',
    neighborhood: 'Santo Amaro',
    street: 'R ALFA BETA',
    direction: null,
    reference: 'R GAMA DELTA',
    timeWindow: 'De 10:00 a 11:00',
    windowStart: '10:00',
    windowEnd: '11:00',
    status: 'inativo-transitavel',
    passable: true,
    fetchedAt: '2026-04-01T12:00:00.000Z',
  }
}

/** Localizada para **outro** ponto (p-curado): a cena usa a posição, não a lista de pontos. */
function location(key: string, longitude: number): StoredOccurrenceLocation {
  return {
    occurrenceKey: key,
    quality: 'trecho',
    method: 'cruzamento',
    latitude: LAT,
    longitude,
    pointIds: ['p-curado'],
    reason: null,
    locatorVersion: 3,
    pointsFingerprint: 'f',
    locatedAt: '2026-04-01T12:00:00.000Z',
  }
}

const DATASET: FloodHistoryDataset = {
  occurrences: [
    occurrence('a', '2026-01-17'),
    occurrence('b', '2026-01-27'),
    occurrence('c', '2025-02-10'),
    occurrence('longe', '2026-01-20'),
  ],
  locations: [
    location('a', LON + 0.0005),
    location('b', LON + 0.0005),
    location('c', LON - 0.0005),
    // Fora da área das vias da cena.
    location('longe', LON + 0.05),
  ],
  sigrc: [],
}

describe('toSegmentPropensity (B-20, C11)', () => {
  it('crônico com ≥ 3 dias, não crônico com 1 ou 2, sem registro com 0', () => {
    expect(toSegmentPropensity(3, 'alto')).toEqual({ chronic: true, floodDays5y: 3, susceptibilityGrade: 'alto' })
    expect(toSegmentPropensity(2, null).chronic).toBe(false)
    // Falta de registro nunca vira "não crônico confirmado".
    expect(toSegmentPropensity(0, 'moderado').chronic).toBeNull()
  })
})

describe('computeSceneFloodDays (B-20)', () => {
  it('conta dias no trecho pela posição guardada, igual para ponto salvo e clique', () => {
    const saved = asset('ponto-salvo')
    const click = asset('clique:-23.60000,-46.60000')
    const forSaved = computeSceneFloodDays({
      asset: saved,
      index: new PilotRoadIndex([saved]),
      dataset: DATASET,
      referenceDate: '2026-03-31',
    })
    const forClick = computeSceneFloodDays({
      asset: click,
      index: new PilotRoadIndex([click]),
      dataset: DATASET,
      referenceDate: '2026-03-31',
    })
    expect(forSaved.get('1:0')).toBe(3)
    expect(forClick).toEqual(forSaved)
  })

  it('o histórico só vai até a data de referência', () => {
    const scene = asset('p1')
    const floodDays = computeSceneFloodDays({
      asset: scene,
      index: new PilotRoadIndex([scene]),
      dataset: DATASET,
      referenceDate: '2026-01-20',
    })
    expect(floodDays.get('1:0')).toBe(2)
  })

  it('sem base legível, a cena fica sem registro', async () => {
    const provider = new SegmentFloodDaysProvider(() => Promise.reject(new Error('banco fora')))
    const scene = asset('p1')
    await expect(provider.forScene(scene, new PilotRoadIndex([scene]), '2026-03-31')).resolves.toEqual(new Map())
  })
})
