import { describe, expect, it } from 'vitest'
import type { RoadFloodFeature, SegmentState } from '@/types/player'
import {
  countSegmentStates,
  formatBearing,
  formatDistanceMeters,
  formatFlag,
} from './sceneEvidence'

function feature(segmentState?: SegmentState): RoadFloodFeature {
  return {
    type: 'Feature',
    geometry: {
      type: 'LineString',
      coordinates: [
        [-46.6, -23.5],
        [-46.61, -23.51],
      ],
    },
    properties: {
      osmId: 'way/1',
      streetName: 'Rua Teste',
      highway: 'residential',
      isPrimaryCorridor: false,
      matchedCge: false,
      matchedCgeImpassable: false,
      inGeoSampaZone: false,
      riskIntensity: 0,
      segmentState,
    },
  }
}

describe('sceneEvidence (B-25)', () => {
  it('formata a distância em metros abaixo de 1 km e em km com vírgula acima', () => {
    expect(formatDistanceMeters(80)).toBe('80 m')
    expect(formatDistanceMeters(1180)).toBe('1,2 km')
    expect(formatDistanceMeters(null)).toBe('—')
  })

  it('formata o rumo com o ponto cardeal', () => {
    expect(formatBearing(0)).toBe('0° N')
    expect(formatBearing(92)).toBe('92° L')
    expect(formatBearing(225)).toBe('225° SO')
    expect(formatBearing(359)).toBe('359° N')
    expect(formatBearing(undefined)).toBe('—')
  })

  it('formata os indicadores booleanos, com traço quando não se aplica', () => {
    expect(formatFlag(true)).toBe('Sim')
    expect(formatFlag(false)).toBe('Não')
    expect(formatFlag(null)).toBe('—')
  })

  it('conta os trechos por estado na ordem de gravidade, ignorando payloads sem estado', () => {
    const counts = countSegmentStates([
      feature('risco_moderado'),
      feature('confirmado_intransitavel'),
      feature('risco_moderado'),
      feature('sem_risco'),
      feature(undefined),
    ])
    expect(counts).toEqual([
      { state: 'confirmado_intransitavel', count: 1 },
      { state: 'risco_moderado', count: 2 },
      { state: 'sem_risco', count: 1 },
    ])
  })
})
