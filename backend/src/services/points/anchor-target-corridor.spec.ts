import { describe, expect, it } from 'vitest'
import { CURATED_OOH_GEOMETRIES } from '../../repositories/in-memory/curated-ooh-geometries.js'
import {
  type AnchorRoadSegment,
  anchorTargetCorridor,
  markTargetCorridor,
} from './anchor-target-corridor.js'

const LAT = -23.56
const LON = -46.65
const M_LAT = 1 / 111_320
const M_LON = 1 / (111_320 * Math.cos((LAT * Math.PI) / 180))

/** Linha leste-oeste a `northMeters` do ponto, de `fromMeters` a `toMeters` (eixo leste). */
function eastWest(
  streetName: string,
  northMeters: number,
  fromMeters = -300,
  toMeters = 300,
  highway = 'primary',
): AnchorRoadSegment {
  return {
    streetName,
    highway,
    coordinates: [
      [LON + fromMeters * M_LON, LAT + northMeters * M_LAT],
      [LON + toMeters * M_LON, LAT + northMeters * M_LAT],
    ],
  }
}

/** Linha norte-sul a `eastMeters` do ponto, de `fromMeters` a `toMeters` (eixo norte). */
function northSouth(
  streetName: string,
  eastMeters: number,
  fromMeters: number,
  toMeters: number,
  highway = 'residential',
): AnchorRoadSegment {
  return {
    streetName,
    highway,
    coordinates: [
      [LON + eastMeters * M_LON, LAT + fromMeters * M_LAT],
      [LON + eastMeters * M_LON, LAT + toMeters * M_LAT],
    ],
  }
}

describe('anchorTargetCorridor', () => {
  it('ignora alça sem nome, "Via sem nome" e service mais próximas que a avenida', () => {
    const segments = [
      eastWest('', 3, -20, 20, 'primary_link'),
      eastWest('Via sem nome', 5, -20, 20, 'trunk_link'),
      eastWest('Acesso Estacionamento', 8, -20, 20, 'service'),
      eastWest('Avenida Paulista', 18),
    ]

    const anchor = anchorTargetCorridor(segments, LAT, LON)

    expect(anchor).toMatchObject({
      corridorName: 'Avenida Paulista',
      corridorKey: 'AVENIDA PAULISTA',
      confidence: 'ok',
    })
    expect(anchor.distanceMeters).toBeCloseTo(18, 0)
    expect(markTargetCorridor(segments, anchor).map((s) => s.isPrimaryCorridor)).toEqual([
      false,
      false,
      false,
      true,
    ])
  })

  it('agrupa pistas paralelas e apelidos do mesmo corredor', () => {
    const segments = [
      eastWest('Marginal Pinheiros (Expressa)', 4),
      eastWest('Marginal Pinheiros (Local)', 25),
      eastWest('Avenida das Nações Unidas', 40),
      eastWest('Rua Paralela Qualquer', 60),
    ]

    const anchor = anchorTargetCorridor(segments, LAT, LON)

    expect(anchor.corridorName).toBe('Marginal Pinheiros (Expressa)')
    expect(anchor.candidates.map((c) => c.corridorKey)).toEqual([
      anchor.corridorKey,
      'RUA PARALELA QUALQUER',
    ])
    expect(markTargetCorridor(segments, anchor).map((s) => s.isPrimaryCorridor)).toEqual([
      true,
      true,
      true,
      false,
    ])
  })

  it('escolhe a avenida pela distância até a linha, não a transversal de vértice mais próximo', () => {
    // A avenida passa a 12 m, mas seus vértices estão a ~300 m; a transversal termina a 20 m.
    const segments = [eastWest('Avenida Brigadeiro Faria Lima', 12), northSouth('Rua Transversal', 0, -20, -200)]

    const anchor = anchorTargetCorridor(segments, LAT, LON)

    expect(anchor.corridorName).toBe('Avenida Brigadeiro Faria Lima')
    expect(anchor.candidates[1]).toMatchObject({ corridorKey: 'RUA TRANSVERSAL' })
  })

  it('casa nome por extenso e em dígitos como o mesmo corredor', () => {
    const segments = [eastWest('Avenida Vinte e Três de Maio', 6), eastWest('Av. 23 de Maio', 30)]
    const anchor = anchorTargetCorridor(segments, LAT, LON)
    expect(anchor.corridorKey).toBe('AVENIDA 23 DE MAIO')
    expect(markTargetCorridor(segments, anchor).every((s) => s.isPrimaryCorridor)).toBe(true)
  })

  it('marca encaixe incerto entre 30 m e 150 m', () => {
    const anchor = anchorTargetCorridor([eastWest('Avenida Paulista', 80)], LAT, LON)
    expect(anchor.confidence).toBe('incerto')
    expect(anchor.corridorName).toBe('Avenida Paulista')
  })

  it('devolve sem_via além de 150 m ou sem via com nome, sem marcar pistas', () => {
    const far = [eastWest('Avenida Distante', 200)]
    const anchor = anchorTargetCorridor(far, LAT, LON)
    expect(anchor).toMatchObject({
      corridorName: null,
      corridorKey: null,
      confidence: 'sem_via',
      candidates: [],
    })
    expect(anchor.distanceMeters).toBeCloseTo(200, 0)
    expect(markTargetCorridor(far, anchor)[0].isPrimaryCorridor).toBe(false)

    expect(anchorTargetCorridor([eastWest('Via sem nome', 2)], LAT, LON)).toEqual({
      corridorName: null,
      corridorKey: null,
      distanceMeters: null,
      confidence: 'sem_via',
      candidates: [],
    })
  })
})

describe('anchorTargetCorridor — paridade com os 7 pontos curados', () => {
  // Pontos cuja via alvo curada é um único corredor; nos demais (Congonhas e 23 de Maio/Jaceguaí) a
  // curadoria soma à mão uma segunda via (praça, viaduto) além do corredor ancorado.
  const SINGLE_CORRIDOR_ASSETS = new Set([
    'av-roberto-marinho',
    'marginal-pinheiros',
    'marginal-tiete-lapa',
    'av-do-estado',
    'av-radial-leste',
  ])

  it('cobre os 7 pontos do catálogo', () => {
    expect(CURATED_OOH_GEOMETRIES).toHaveLength(7)
  })

  it.each(CURATED_OOH_GEOMETRIES.map((asset) => [asset.id, asset] as const))(
    '%s: ancora no corredor marcado isPrimaryCorridor',
    (_id, asset) => {
      const anchor = anchorTargetCorridor(asset.roads, asset.latitude, asset.longitude)
      expect(anchor.confidence).toBe('ok')

      const marked = markTargetCorridor(asset.roads, anchor)
      const markedPrimary = marked.filter((road) => road.isPrimaryCorridor)
      expect(markedPrimary.length).toBeGreaterThan(0)
      // Tudo o que a âncora marca é via alvo na curadoria.
      for (const road of markedPrimary) {
        expect(asset.roads.find((r) => r.osmId === road.osmId)?.isPrimaryCorridor).toBe(true)
      }

      if (SINGLE_CORRIDOR_ASSETS.has(asset.id)) {
        expect(marked.map((road) => road.isPrimaryCorridor)).toEqual(
          asset.roads.map((road) => road.isPrimaryCorridor),
        )
      }
    },
  )
})
