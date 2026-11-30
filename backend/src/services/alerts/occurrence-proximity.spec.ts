import { describe, expect, it } from 'vitest'
import type { FloodingPoint } from '../../providers/flooding-monitor-provider.js'
import { collectSceneStreetNames } from '../../utils/street-name.js'
import { selectNearbyOccurrences } from './occurrence-proximity.js'

function makePoint(overrides: Partial<FloodingPoint> = {}): FloodingPoint {
  return {
    zone: 'Zona Sul',
    neighborhood: 'Brooklin',
    street: 'AV JORNALISTA ROBERTO MARINHO',
    direction: 'AMBOS',
    reference: null,
    timeWindow: 'De 16:00 a 17:00',
    status: 'ativo-transitavel',
    active: true,
    passable: true,
    ...overrides,
  }
}

const streetNames = collectSceneStreetNames({
  roads: [{ streetName: 'Avenida Jornalista Roberto Marinho' }, { streetName: 'Rua Vieira de Morais' }],
  aliases: ['AVENIDA AGUAS ESPRAIADAS'],
})

describe('selectNearbyOccurrences', () => {
  it('considera próxima a ocorrência em via da cena ou apelido, na mesma zona', () => {
    const points = [
      makePoint(),
      makePoint({ street: 'R VIEIRA DE MORAIS' }),
      makePoint({ street: 'AV AGUAS ESPRAIADAS' }),
      makePoint({ street: 'AV SANTO AMARO' }),
    ]
    const nearby = selectNearbyOccurrences(points, { zone: 'Zona Sul', streetNames })
    expect(nearby.map((point) => point.street)).toEqual([
      'AV JORNALISTA ROBERTO MARINHO',
      'R VIEIRA DE MORAIS',
      'AV AGUAS ESPRAIADAS',
    ])
  })

  it('ignora a mesma via em outra zona (via longa) e ocorrência fora das vias da cena', () => {
    const nearby = selectNearbyOccurrences(
      [makePoint({ zone: 'Zona Oeste' }), makePoint({ street: 'AV SANTO AMARO' })],
      { zone: 'zona sul', streetNames },
    )
    expect(nearby).toEqual([])
  })

  it('casa por bairro nos feeds de região, tolerante a acento e a "Sé / Centro"', () => {
    const points = [
      makePoint({ zone: 'Centro', neighborhood: 'SÉ', street: 'R XAVIER DE TOLEDO' }),
      makePoint({ zone: 'Centro', neighborhood: 'Bela Vista', street: 'AV NOVE DE JULHO' }),
    ]
    const nearby = selectNearbyOccurrences(points, { zone: 'Centro', neighborhoods: ['Sé / Centro'] })
    expect(nearby.map((point) => point.street)).toEqual(['R XAVIER DE TOLEDO'])
  })

  it('sem zona, vias ou bairros, nenhuma ocorrência é próxima', () => {
    expect(selectNearbyOccurrences([makePoint()], { zone: null, streetNames })).toEqual([])
    expect(selectNearbyOccurrences([makePoint()], { zone: 'Zona Sul' })).toEqual([])
  })
})
