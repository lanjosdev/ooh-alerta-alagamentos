import { describe, expect, it } from 'vitest'
import {
  BLUE_STEP_COLORS,
  RED_CONFIRMED_COLOR,
  RED_WIDTH_METERS,
} from '@/features/player/styles/mapStyles'
import type { LocatedFloodingPoint } from '@/types/alerts'
import type { RoadFloodFeature, SegmentState, SegmentSusceptibility } from '@/types/player'
import {
  buildFloodMarkers,
  buildSegmentVisuals,
  pathMidpoint,
  segmentVisualOf,
} from './segmentVisual'

const SEGMENT_PATH: Array<[number, number]> = [
  [-46.7, -23.6],
  [-46.698, -23.6],
]

const LOW_STRETCH: Array<[number, number]> = [
  [-46.6995, -23.6],
  [-46.699, -23.6],
]

function susceptibility(withLowStretch: boolean): SegmentSusceptibility {
  return {
    grade: 'alto',
    returnPeriods: [],
    maxDepthMeters: null,
    lowStretches: withLowStretch ? { type: 'MultiLineString', coordinates: [LOW_STRETCH] } : null,
    lowStretchesReturnPeriodYears: withLowStretch ? 5 : null,
  }
}

function feature(
  segmentState: SegmentState | undefined,
  overrides: Partial<RoadFloodFeature['properties']> = {},
): RoadFloodFeature {
  return {
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: SEGMENT_PATH },
    properties: {
      osmId: 'way/1',
      streetName: 'Rua Teste',
      highway: 'residential',
      isPrimaryCorridor: false,
      matchedCge: false,
      matchedCgeImpassable: false,
      inGeoSampaZone: false,
      riskIntensity: 0,
      segmentId: '1:0',
      segmentState,
      ...overrides,
    },
  }
}

function occurrence(position: [number, number] | null, segmentIds: string[]): LocatedFloodingPoint {
  return {
    zone: 'Sul',
    neighborhood: 'Brooklin',
    street: 'Rua Teste',
    direction: null,
    reference: null,
    timeWindow: 'Desde 15:38',
    status: 'ativo-intransitavel',
    active: true,
    passable: false,
    location: {
      quality: 'trecho',
      distanceMeters: 120,
      segmentIds,
      ceiling: 3,
      effect: 'eleva',
      validity: 'vigente',
      withinRadius: true,
      visible: true,
      position,
      bearingDegrees: 90,
    },
  }
}

describe('segmentVisualOf (B-27, B-22)', () => {
  it('desenha o risco e o provável em azul, em 3 degraus crescentes', () => {
    const steps = (['risco_moderado', 'risco_alto', 'provavel'] as const).map((state) =>
      segmentVisualOf(feature(state, { susceptibility: susceptibility(true) })),
    )
    expect(steps.map((visual) => visual?.kind)).toEqual(['azul', 'azul', 'azul'])
    expect(steps.map((visual) => (visual?.kind === 'azul' ? visual.step : null))).toEqual([1, 2, 3])
    const alphas = steps.map((visual) => visual?.color[3] ?? 0)
    expect(alphas[0]).toBeLessThan(alphas[1] ?? 0)
    expect(alphas[1]).toBeLessThan(alphas[2] ?? 0)
    expect(steps[0]?.color).toEqual(BLUE_STEP_COLORS[1])
  })

  it('pinta o risco só no trecho baixo e, sem recorte, o trecho inteiro', () => {
    expect(
      segmentVisualOf(feature('risco_alto', { susceptibility: susceptibility(true) }))?.paths,
    ).toEqual([LOW_STRETCH])
    expect(
      segmentVisualOf(feature('risco_moderado', { susceptibility: susceptibility(true) }))?.paths,
    ).toEqual([LOW_STRETCH])
    expect(
      segmentVisualOf(feature('risco_alto', { susceptibility: susceptibility(false) }))?.paths,
    ).toEqual([SEGMENT_PATH])
  })

  it('pinta o provável no trecho inteiro, mesmo com trecho baixo recortado', () => {
    expect(
      segmentVisualOf(feature('provavel', { susceptibility: susceptibility(true) }))?.paths,
    ).toEqual([SEGMENT_PATH])
    expect(segmentVisualOf(feature('provavel', { susceptibility: null }))?.paths).toEqual([
      SEGMENT_PATH,
    ])
  })

  it('desenha o confirmado em vermelho no trecho inteiro, mais largo que o provável', () => {
    const probable = segmentVisualOf(feature('provavel'))
    const passable = segmentVisualOf(
      feature('confirmado_transitavel', { susceptibility: susceptibility(true) }),
    )
    const blocked = segmentVisualOf(feature('confirmado_intransitavel'))

    expect(passable).toMatchObject({ kind: 'vermelho', blocked: false, paths: [SEGMENT_PATH] })
    expect(passable?.color).toEqual(RED_CONFIRMED_COLOR)
    expect(blocked).toMatchObject({ kind: 'vermelho', blocked: true })
    expect(passable?.widthMeters).toBeGreaterThan(probable?.widthMeters ?? Infinity)
    expect(blocked?.widthMeters).toBe(RED_WIDTH_METERS.intransitavel)
    expect(blocked?.widthMeters).toBeGreaterThan(passable?.widthMeters ?? Infinity)
  })

  it('não desenha o trecho sem risco', () => {
    expect(
      segmentVisualOf(feature('sem_risco', { susceptibility: susceptibility(true) })),
    ).toBeNull()
  })

  it('aceita a resposta anterior ao estado por trecho pelo riskIntensity', () => {
    expect(segmentVisualOf(feature(undefined))).toBeNull()
    expect(
      segmentVisualOf(feature(undefined, { riskIntensity: 1, matchedCgeImpassable: true })),
    ).toMatchObject({ kind: 'vermelho', blocked: true })
  })

  it('ordena a pintura do azul mais fraco ao vermelho intransitável', () => {
    const visuals = buildSegmentVisuals([
      feature('confirmado_intransitavel'),
      feature('provavel'),
      feature('sem_risco'),
      feature('risco_moderado'),
      feature('confirmado_transitavel'),
    ])
    expect(
      visuals.map((visual) =>
        visual.kind === 'azul' ? `azul-${visual.step}` : `vermelho-${visual.blocked}`,
      ),
    ).toEqual(['azul-1', 'azul-3', 'vermelho-false', 'vermelho-true'])
  })
})

describe('buildFloodMarkers', () => {
  const red = buildSegmentVisuals([feature('confirmado_intransitavel'), feature('provavel')])

  it('põe o marcador na posição da ocorrência no trecho', () => {
    expect(buildFloodMarkers(red, [occurrence([-46.6991, -23.6], ['1:0'])])).toEqual([
      { position: [-46.6991, -23.6], blocked: true, segmentId: '1:0' },
    ])
  })

  it('sem posição da ocorrência, usa o meio do trecho; o azul não tem marcador', () => {
    const markers = buildFloodMarkers(red, [occurrence(null, ['1:0'])])
    expect(markers).toHaveLength(1)
    expect(markers[0]?.position[0]).toBeCloseTo(-46.699, 6)
    expect(markers[0]?.position[1]).toBeCloseTo(-23.6, 6)
  })

  it('não usa ocorrência só técnica', () => {
    const technical = occurrence([-46.6999, -23.6], ['1:0'])
    technical.location.effect = 'tecnica'
    expect(buildFloodMarkers(red, [technical])[0]?.position[0]).toBeCloseTo(-46.699, 6)
  })
})

describe('pathMidpoint', () => {
  it('acha o meio pelo comprimento, não pelo índice', () => {
    const path: Array<[number, number]> = [
      [0, 0],
      [0.001, 0],
      [0.004, 0],
    ]
    const midpoint = pathMidpoint(path)
    expect(midpoint?.[0]).toBeCloseTo(0.002, 9)
  })

  it('devolve null num caminho vazio', () => {
    expect(pathMidpoint([])).toBeNull()
  })
})
