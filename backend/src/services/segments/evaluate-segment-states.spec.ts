import { describe, expect, it } from 'vitest'
import type { SegmentSusceptibility } from '../../repositories/ooh-asset-repository.js'
import type { RoadFloodFeature, RoadFloodFeatureProperties } from '../player/player-types.js'
import { evaluateSegmentStates } from './evaluate-segment-states.js'

function susceptibility(grade: 'alto' | 'moderado'): SegmentSusceptibility {
  return {
    grade,
    returnPeriods: [],
    maxDepthMeters: null,
    lowStretches: null,
    lowStretchesReturnPeriodYears: null,
  }
}

function feature(properties: Partial<RoadFloodFeatureProperties>): RoadFloodFeature {
  return {
    type: 'Feature',
    geometry: {
      type: 'LineString',
      coordinates: [
        [-46.6, -23.6],
        [-46.59, -23.6],
      ],
    },
    properties: {
      osmId: '1',
      streetName: 'Rua A',
      highway: 'residential',
      isPrimaryCorridor: false,
      matchedCge: false,
      matchedCgeImpassable: false,
      inGeoSampaZone: false,
      riskIntensity: 0,
      ...properties,
    },
  }
}

const ROADS = {
  type: 'FeatureCollection' as const,
  features: [
    feature({ segmentId: 'suscetivel-moderado', susceptibility: susceptibility('moderado'), inGeoSampaZone: true }),
    feature({ segmentId: 'suscetivel-alto', susceptibility: susceptibility('alto'), inGeoSampaZone: true }),
    feature({ segmentId: 'cronico', susceptibility: null }),
    feature({ segmentId: 'pouco-historico', susceptibility: null }),
    feature({ segmentId: 'nada', susceptibility: null }),
    feature({ segmentId: 'confirmado', matchedCge: true, matchedCgeImpassable: true, riskIntensity: 1 }),
    feature({}),
  ],
}

const FLOOD_DAYS = new Map([
  ['cronico', 7],
  ['pouco-historico', 2],
  ['suscetivel-moderado', 4],
])

function stateById(model: boolean): Record<string, RoadFloodFeatureProperties> {
  const result = evaluateSegmentStates({
    roads: ROADS,
    signals: { model, localObservation: false },
    segmentFloodDays: FLOOD_DAYS,
  })
  return Object.fromEntries(
    result.features.map((item) => [item.properties.segmentId ?? 'sem-trecho', item.properties]),
  )
}

describe('evaluateSegmentStates (B-20, docs/11 §2)', () => {
  it('com modelo: risco nos trechos suscetíveis ou crônicos, com o grau do docs/11 §2.1', () => {
    const states = stateById(true)
    // Crônico prevalece sobre a mancha de 25/100 anos.
    expect(states['suscetivel-moderado']).toMatchObject({ segmentState: 'risco_alto', evidenceOrigin: 'previsao' })
    expect(states['suscetivel-alto']?.segmentState).toBe('risco_alto')
    expect(states.cronico?.segmentState).toBe('risco_alto')
    // 2 dias não faz crônico; sem mancha, sem risco.
    expect(states['pouco-historico']?.segmentState).toBe('sem_risco')
    expect(states.nada).toMatchObject({ segmentState: 'sem_risco', evidenceOrigin: null })
  })

  it('sem modelo, nenhum trecho fica em risco', () => {
    const states = stateById(false)
    expect(states['suscetivel-alto']?.segmentState).toBe('sem_risco')
    expect(states.cronico?.segmentState).toBe('sem_risco')
  })

  it('confirmado vem da ocorrência posicionada, com ou sem modelo', () => {
    expect(stateById(false).confirmado).toMatchObject({
      segmentState: 'confirmado_intransitavel',
      evidenceOrigin: 'confirmado',
      riskIntensity: 1,
    })
  })

  it('propensão separada do estado; sem registro fica null (C11)', () => {
    const states = stateById(false)
    expect(states.cronico?.propensity).toEqual({ chronic: true, floodDays5y: 7, susceptibilityGrade: null })
    expect(states['pouco-historico']?.propensity?.chronic).toBe(false)
    expect(states.nada?.propensity).toEqual({ chronic: null, floodDays5y: 0, susceptibilityGrade: null })
    expect(states['sem-trecho']?.propensity).toBeNull()
  })

  it('risco nunca acende a mancha (só o confirmado tem riskIntensity)', () => {
    const states = stateById(true)
    expect(states['suscetivel-alto']?.riskIntensity).toBe(0)
  })
})

describe('evaluateSegmentStates — provável (B-23)', () => {
  function states(probableSegmentIds: string[]): Record<string, RoadFloodFeatureProperties> {
    const result = evaluateSegmentStates({
      roads: ROADS,
      signals: { model: true, localObservation: true },
      segmentFloodDays: FLOOD_DAYS,
      probableSegmentIds: new Set(probableSegmentIds),
    })
    return Object.fromEntries(
      result.features.map((item) => [item.properties.segmentId ?? 'sem-trecho', item.properties]),
    )
  }

  it('trecho crônico com observação ativa fica provável, sem mancha (DEC-15)', () => {
    expect(states(['cronico']).cronico).toMatchObject({
      segmentState: 'provavel',
      evidenceOrigin: 'provavel',
      riskIntensity: 0,
    })
  })

  it('trecho só suscetível ou com pouco histórico não fica provável', () => {
    const result = states(['suscetivel-alto', 'pouco-historico'])
    expect(result['suscetivel-alto']?.segmentState).toBe('risco_alto')
    expect(result['pouco-historico']?.segmentState).toBe('sem_risco')
  })

  it('o confirmado prevalece sobre o provável no mesmo trecho', () => {
    expect(states(['confirmado']).confirmado?.segmentState).toBe('confirmado_intransitavel')
  })
})
