import { describe, expect, it } from 'vitest'
import type { FloodingPoint } from '../../providers/flooding-monitor-provider.js'
import { decideSceneLevel } from './decide-scene-level.js'
import { locateRegionOccurrences } from './locate-live-occurrences.js'

function makePoint(overrides: Partial<FloodingPoint> = {}): FloodingPoint {
  return {
    zone: 'Centro',
    neighborhood: 'SÉ',
    street: 'R XAVIER DE TOLEDO',
    direction: 'AMBOS',
    reference: null,
    timeWindow: 'Desde 16:00',
    status: 'ativo-intransitavel',
    active: true,
    passable: false,
    ...overrides,
  }
}

describe('locateRegionOccurrences (B-45, regiões pelo mesmo motor)', () => {
  it('ocorrência no bairro da região é aproximada, teto ATENÇÃO, tolerante a acento e a "Sé / Centro"', () => {
    const located = locateRegionOccurrences(
      [makePoint(), makePoint({ neighborhood: 'Bela Vista', street: 'AV NOVE DE JULHO' })],
      ['Sé / Centro'],
    )
    expect(located).toHaveLength(1)
    expect(located[0]).toMatchObject({
      street: 'R XAVIER DE TOLEDO',
      location: { quality: 'aproximada', distanceMeters: null, ceiling: 1, effect: 'atencao', validity: 'vigente', withinRadius: null, visible: null, position: null, bearingDegrees: null },
    })
  })

  it('não usa a zona do CGE: o bairro decide (B-19)', () => {
    expect(locateRegionOccurrences([makePoint({ zone: 'Zona Sul' })], ['Sé'])).toHaveLength(1)
  })

  it('sem bairro, nenhuma ocorrência', () => {
    expect(locateRegionOccurrences([makePoint()], [])).toEqual([])
  })

  it('intransitável no bairro não passa de ATENÇÃO: a região nunca chega a CRÍTICO por ocorrência', () => {
    const [entry] = locateRegionOccurrences([makePoint()], ['Sé'])
    if (!entry) {
      throw new Error('ocorrência esperada')
    }
    const { location, ...point } = entry
    const decision = decideSceneLevel({
      signals: { model: false, localObservation: false },
      occurrences: [
        {
          point,
          effect: location.effect,
          ceiling: location.ceiling,
          quality: 'aproximada',
          distanceMeters: null,
          segmentIds: [],
          withinRadius: null,
        },
      ],
    })
    expect(decision).toMatchObject({
      level: 1,
      origin: 'confirmado',
      driver: { kind: 'ocorrencia_aproximada', streetName: 'R XAVIER DE TOLEDO', neighborhood: 'SÉ' },
    })
  })
})
