import { beforeAll, describe, expect, it } from 'vitest'
import type { FloodingPoint } from '../../providers/flooding-monitor-provider.js'
import type { OohAsset } from '../../repositories/ooh-asset-repository.js'
import { readCuratedPointsV2 } from '../../repositories/seed/curated-points-v2.js'
import { locateLiveOccurrence, locateLiveOccurrences, neighborhoodMatches } from './locate-live-occurrences.js'
import { staticPointNeighborhoods } from './point-neighborhoods.js'
import { SceneOccurrenceScopeBuilder } from './scene-occurrence-scope.js'

let assets: readonly OohAsset[]

beforeAll(() => {
  assets = readCuratedPointsV2()
})

function assetById(id: string): OohAsset {
  const asset = assets.find((item) => item.id === id)
  if (!asset) {
    throw new Error(`ponto ${id} ausente`)
  }
  return asset
}

function occurrence(overrides: Partial<FloodingPoint>): FloodingPoint {
  return {
    zone: 'Zona Leste',
    neighborhood: 'Mooca',
    street: 'AV ALCANTARA MACHADO',
    direction: null,
    reference: 'AV SALIM FARAH MALUF',
    timeWindow: 'Desde 18:00',
    status: 'ativo-intransitavel',
    active: true,
    passable: false,
    ...overrides,
  }
}

const builder = new SceneOccurrenceScopeBuilder({
  pointNeighborhoods: staticPointNeighborhoods(
    new Map([
      ['av-radial-leste', ['Mooca', 'Vila Maria/ Vila Guilherme']],
      ['av-23-de-maio-jaceguai', ['Sé', 'Vila Mariana']],
    ]),
  ),
})

describe('locateLiveOccurrence (B-18/B-19, teto por localização da DEC-11)', () => {
  it('no trecho a até 300 m: eleva até CRÍTICO (intransitável) ou ALERTA (transitável)', async () => {
    const scope = await builder.build(assetById('av-radial-leste'))
    const impassable = locateLiveOccurrence(occurrence({}), scope)
    expect(impassable).toMatchObject({ quality: 'trecho', effect: 'eleva', ceiling: 3 })
    expect(impassable.distanceMeters).toBeLessThanOrEqual(300)
    expect(impassable.segmentIds).toHaveLength(1)

    const passable = locateLiveOccurrence(occurrence({ passable: true, status: 'ativo-transitavel' }), scope)
    expect(passable).toMatchObject({ quality: 'trecho', effect: 'eleva', ceiling: 2 })
  })

  it('no trecho fora do raio: ATENÇÃO se visível no quadro, aba técnica se não', async () => {
    const scope = await builder.build(assetById('av-radial-leste'))
    // Os dois casos do 13/01 que eram falso alarme pelo nome da via.
    const visible = locateLiveOccurrence(occurrence({ reference: 'R SILVA JARDIM' }), scope)
    expect(visible).toMatchObject({ quality: 'trecho', effect: 'atencao', ceiling: 1 })
    expect(visible.distanceMeters).toBeGreaterThan(1_000)

    const outOfFrame = locateLiveOccurrence(
      occurrence({ street: 'R MELO FREIRE', reference: 'R APUCARANA' }),
      scope,
    )
    expect(outOfFrame).toMatchObject({ quality: 'trecho', effect: 'tecnica', ceiling: 0 })
  })

  it('aproximada (sem posição) no bairro do ponto ou num limítrofe: só ATENÇÃO; em outro bairro: técnica', async () => {
    const scope = await builder.build(assetById('av-radial-leste'))
    const byNumber = { reference: 'ALTURA DO N. 1000' }
    expect(locateLiveOccurrence(occurrence(byNumber), scope)).toMatchObject({
      quality: 'aproximada',
      distanceMeters: null,
      segmentIds: [],
      effect: 'atencao',
      ceiling: 1,
    })
    expect(
      locateLiveOccurrence(occurrence({ ...byNumber, neighborhood: 'Vila Maria/ Vila Guilherme' }), scope).effect,
    ).toBe('atencao')
    expect(locateLiveOccurrence(occurrence({ ...byNumber, neighborhood: 'Penha' }), scope)).toMatchObject({
      quality: 'aproximada',
      effect: 'tecnica',
      ceiling: 0,
    })
  })

  it('fora do piloto (outra parte da mesma via ou via fora da área) só vai para a aba técnica', async () => {
    const scope = await builder.build(assetById('av-23-de-maio-jaceguai'))
    // 27/01: 23 de Maio × Pça. do Piques era falso alarme pelo nome.
    const located = locateLiveOccurrences(
      [
        occurrence({ zone: 'Centro', neighborhood: 'Sé', street: 'AV VINTE E TRES DE MAIO', reference: 'PC DO PIQUES' }),
        occurrence({ zone: 'Centro', neighborhood: 'Sé', street: 'R INEXISTENTE DO TESTE', reference: null }),
      ],
      scope,
    )
    expect(located).toEqual([])
  })

  it('não usa a zona do CGE como filtro: o cruzamento resolvido vale mesmo em outra zona (v3)', async () => {
    const scope = await builder.build(assetById('av-do-estado'))
    // Batista Pereira × Av. do Estado aparece no CGE ora em Centro, ora em Zona Sudeste.
    for (const zone of ['Centro', 'Zona Sudeste']) {
      const location = locateLiveOccurrence(
        occurrence({ zone, neighborhood: 'Ipiranga', street: 'AV DO ESTADO', reference: 'R PRES BATISTA PEREIRA' }),
        scope,
      )
      expect(location).toMatchObject({ quality: 'trecho', effect: 'eleva', ceiling: 3 })
    }
  })

  it('clique na mesma posição de um ponto salvo localiza igual (mesma área da cena)', async () => {
    const saved = assetById('av-radial-leste')
    const click: OohAsset = { ...saved, id: `clique:${saved.latitude},${saved.longitude}`, aliases: [] }
    const points = [
      occurrence({}),
      occurrence({ reference: 'R SILVA JARDIM' }),
      occurrence({ street: 'R MELO FREIRE', reference: 'R APUCARANA' }),
    ]
    const fromSaved = locateLiveOccurrences(points, await builder.build(saved))
    const fromClick = locateLiveOccurrences(points, await builder.build(click))
    expect(fromClick.map((point) => point.location)).toEqual(fromSaved.map((point) => point.location))
  })

  it('sem preparação, casa só pelo nome das vias a até o raio e trata como aproximada', async () => {
    const saved = assetById('av-radial-leste')
    const unprepared: OohAsset = {
      ...saved,
      id: 'clique:sem-preparacao',
      roads: saved.roads.map(({ segmentId: _segmentId, ...road }) => road),
      preparation: undefined,
    }
    const scope = await builder.build(unprepared)
    expect(scope.roadIndex.allPoints()).toHaveLength(0)
    expect(locateLiveOccurrence(occurrence({}), scope)).toMatchObject({
      quality: 'aproximada',
      effect: 'atencao',
      segmentIds: [],
    })
  })
})

describe('neighborhoodMatches', () => {
  it('compara tolerante a acentos, caixa e barras', () => {
    expect(neighborhoodMatches('Sé', ['Sé / Centro'])).toBe(true)
    expect(neighborhoodMatches('VILA MARIA/ VILA GUILHERME', ['Vila Maria / Guilherme'])).toBe(true)
    expect(neighborhoodMatches('Penha', ['Mooca'])).toBe(false)
    expect(neighborhoodMatches('', ['Mooca'])).toBe(false)
  })
})
