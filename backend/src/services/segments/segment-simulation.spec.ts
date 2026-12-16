import { describe, expect, it } from 'vitest'
import { PilotRoadIndex } from '../history/locate-cge-occurrence.js'
import type { SceneOccurrenceScope } from './locate-live-occurrences.js'
import type { SceneSegment } from './probable-segments.js'
import { buildSegmentSimulation, isSegmentSimulation } from './segment-simulation.js'

function makeSegment(overrides: Partial<SceneSegment> & { segmentId: string }): SceneSegment {
  return {
    streetName: 'Avenida Alvo',
    latitude: -23.55,
    longitude: -46.63,
    distanceMeters: 100,
    onTarget: true,
    floodDays5y: 0,
    visible: true,
    ...overrides,
  }
}

function makeScope(sceneSegments: SceneSegment[]): SceneOccurrenceScope {
  return {
    latitude: -23.55,
    longitude: -46.63,
    roadIndex: new PilotRoadIndex([]),
    neighborhoods: [],
    fallbackStreetNames: [],
    visibleSegmentIds: new Set(sceneSegments.filter((s) => s.visible).map((s) => s.segmentId)),
    radiusMeters: 300,
    sceneSegments,
  }
}

const SEGMENTS: SceneSegment[] = [
  makeSegment({ segmentId: 'alvo-perto', distanceMeters: 40 }),
  makeSegment({ segmentId: 'alvo-cronico', distanceMeters: 220, floodDays5y: 5 }),
  makeSegment({ segmentId: 'alvo-longe', distanceMeters: 900 }),
  makeSegment({ segmentId: 'viz-perto', streetName: 'Rua Vizinha', onTarget: false, distanceMeters: 80 }),
  makeSegment({
    segmentId: 'viz-cronica',
    streetName: 'Rua Crônica',
    onTarget: false,
    distanceMeters: 260,
    floodDays5y: 3,
  }),
  makeSegment({
    segmentId: 'viz-fora',
    streetName: 'Rua Distante',
    onTarget: false,
    distanceMeters: 1180,
  }),
  makeSegment({
    segmentId: 'viz-invisivel',
    streetName: 'Rua Escondida',
    onTarget: false,
    distanceMeters: 700,
    visible: false,
  }),
]

function simulate(mode: Parameters<typeof buildSegmentSimulation>[0]['mode'], segments = SEGMENTS) {
  return buildSegmentSimulation({ mode, scope: makeScope(segments), startedAt: '15:38', zone: 'Sul' })
}

describe('buildSegmentSimulation (B-45)', () => {
  it('reconhece só os modos por trecho', () => {
    expect(isSegmentSimulation('probable-target')).toBe(true)
    expect(isSegmentSimulation('confirmed-neighbor-outside-radius')).toBe(true)
    expect(isSegmentSimulation('critical')).toBe(false)
    expect(isSegmentSimulation(undefined)).toBe(false)
  })

  it('probable-target: provável no trecho crônico da via alvo a até o raio, sem ocorrência', () => {
    const result = simulate('probable-target')
    expect(result?.segment.segmentId).toBe('alvo-cronico')
    expect(result?.locatedPoints).toEqual([])
    expect(result?.probableSegments).toEqual([
      {
        segmentId: 'alvo-cronico',
        streetName: 'Avenida Alvo',
        distanceMeters: 220,
        withinRadius: true,
        onTarget: true,
        floodDays5y: 5,
        stationId: 'simulacao',
      },
    ])
  })

  it('probable-neighbor: só vizinha crônica a até o raio, mesmo havendo outra mais perto', () => {
    const result = simulate('probable-neighbor')
    expect(result?.segment.segmentId).toBe('viz-cronica')
    expect(result?.probableSegments[0]).toMatchObject({ onTarget: false, withinRadius: true })
  })

  it('provável sem trecho crônico (sem base histórica) não tem trecho que sirva', () => {
    const withoutHistory = SEGMENTS.map((segment) => ({ ...segment, floodDays5y: 0 }))
    expect(simulate('probable-target', withoutHistory)).toBeNull()
    expect(simulate('probable-neighbor', withoutHistory)).toBeNull()
    expect(simulate('confirmed-impassable-target', withoutHistory)?.segment.segmentId).toBe('alvo-perto')
  })

  it('confirmed-impassable-target: intransitável no trecho da via alvo, teto CRÍTICO e eleva', () => {
    const result = simulate('confirmed-impassable-target')
    expect(result?.probableSegments).toEqual([])
    expect(result?.locatedPoints).toHaveLength(1)
    expect(result?.locatedPoints[0]).toMatchObject({
      street: 'Avenida Alvo',
      zone: 'Sul',
      timeWindow: 'Desde 15:38',
      status: 'ativo-intransitavel',
      passable: false,
      location: {
        quality: 'trecho',
        distanceMeters: 220,
        segmentIds: ['alvo-cronico'],
        ceiling: 3,
        effect: 'eleva',
        validity: 'vigente',
      },
    })
  })

  it('confirmed-neighbor-outside-radius: vizinha visível fora do raio, teto ATENÇÃO', () => {
    const result = simulate('confirmed-neighbor-outside-radius')
    expect(result?.segment.segmentId).toBe('viz-fora')
    expect(result?.locatedPoints[0]?.location).toMatchObject({
      distanceMeters: 1180,
      ceiling: 1,
      effect: 'atencao',
    })
  })

  it('sem trecho que sirva, devolve null', () => {
    const onlyTarget = SEGMENTS.filter((segment) => segment.onTarget)
    expect(simulate('probable-neighbor', onlyTarget)).toBeNull()
    expect(simulate('confirmed-neighbor-outside-radius', onlyTarget)).toBeNull()
    expect(simulate('probable-target', [])).toBeNull()
  })

  it('reconhece os modos novos da etapa 5 (B-25)', () => {
    expect(isSegmentSimulation('confirmed-passable-target')).toBe(true)
    expect(isSegmentSimulation('confirmed-impassable-neighbor')).toBe(true)
    expect(isSegmentSimulation('probable-target-with-outside-occurrence')).toBe(true)
  })

  it('confirmed-passable-target: transitável na via alvo, teto ALERTA, com posição e rumo', () => {
    const result = simulate('confirmed-passable-target')
    expect(result?.segment.segmentId).toBe('alvo-cronico')
    expect(result?.locatedPoints[0]).toMatchObject({
      status: 'ativo-transitavel',
      passable: true,
      location: {
        ceiling: 2,
        effect: 'eleva',
        withinRadius: true,
        visible: true,
        position: [-46.63, -23.55],
      },
    })
    expect(result?.locatedPoints[0]?.location.bearingDegrees).toEqual(expect.any(Number))
  })

  it('confirmed-impassable-neighbor: intransitável na vizinha a até o raio, teto CRÍTICO', () => {
    const result = simulate('confirmed-impassable-neighbor')
    expect(result?.segment.segmentId).toBe('viz-cronica')
    expect(result?.locatedPoints[0]).toMatchObject({
      street: 'Rua Crônica',
      passable: false,
      location: { ceiling: 3, effect: 'eleva', withinRadius: true },
    })
  })

  it('confirmed-neighbor-outside-radius: marca a ocorrência como fora do raio', () => {
    expect(simulate('confirmed-neighbor-outside-radius')?.locatedPoints[0]?.location).toMatchObject({
      withinRadius: false,
      visible: true,
    })
  })

  it('probable-target-with-outside-occurrence: provável na via alvo e intransitável visível fora do raio', () => {
    const result = simulate('probable-target-with-outside-occurrence')
    expect(result?.segment.segmentId).toBe('alvo-cronico')
    expect(result?.probableSegments).toEqual([
      expect.objectContaining({ segmentId: 'alvo-cronico', onTarget: true, withinRadius: true }),
    ])
    expect(result?.locatedPoints).toHaveLength(1)
    expect(result?.locatedPoints[0]).toMatchObject({
      street: 'Rua Distante',
      passable: false,
      location: { ceiling: 1, effect: 'atencao', withinRadius: false, visible: true },
    })
  })

  it('probable-target-with-outside-occurrence sem um dos dois trechos devolve null', () => {
    const withoutOutside = SEGMENTS.filter((segment) => segment.segmentId !== 'viz-fora')
    const withoutChronic = SEGMENTS.map((segment) => ({ ...segment, floodDays5y: 0 }))
    expect(simulate('probable-target-with-outside-occurrence', withoutOutside)).toBeNull()
    expect(simulate('probable-target-with-outside-occurrence', withoutChronic)).toBeNull()
  })
})
