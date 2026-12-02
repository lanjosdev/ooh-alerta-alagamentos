import { describe, expect, it } from 'vitest'
import {
  clipPolylineToRect,
  closestApproachBetweenPolylines,
  closestPointOnPolyline,
  pointToLineDistanceMeters,
  pointToSegmentDistanceMeters,
  polylineLengthMeters,
  splitPolylineEvenly,
} from './geometry.js'
import { getDistanceInMeters } from './location.js'

const LAT = -23.56
const LON = -46.65

describe('closestApproachBetweenPolylines e closestPointOnPolyline (B-14)', () => {
  it('devolve o cruzamento quando as polilinhas se cortam', () => {
    const approach = closestApproachBetweenPolylines(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      [
        { x: 40, y: -50 },
        { x: 40, y: 50 },
      ],
    )
    expect(approach).toEqual({ distance: 0, point: { x: 40, y: 0 } })
  })

  it('devolve a menor distância e o ponto médio quando não se cortam', () => {
    const approach = closestApproachBetweenPolylines(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      [
        { x: 50, y: 30 },
        { x: 50, y: 80 },
      ],
    )
    expect(approach?.distance).toBeCloseTo(30)
    expect(approach?.point).toEqual({ x: 50, y: 15 })
    expect(closestApproachBetweenPolylines([{ x: 0, y: 0 }], [{ x: 1, y: 1 }])).toBeNull()
  })

  it('projeta um ponto na polilinha', () => {
    const closest = closestPointOnPolyline({ x: 30, y: 10 }, [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ])
    expect(closest).toEqual({ distance: 10, point: { x: 30, y: 0 } })
  })
})

describe('pointToSegmentDistanceMeters', () => {
  it('mede até o meio do segmento, não até o vértice', () => {
    // Segmento leste-oeste 50 m ao norte do ponto, com vértices a ~200 m de cada lado.
    const north = LAT + 50 / 111_320
    const distance = pointToSegmentDistanceMeters(LAT, LON, [LON - 0.002, north], [LON + 0.002, north])
    expect(distance).toBeCloseTo(50, 0)
  })

  it('cai na distância ao ponto quando o segmento é degenerado', () => {
    const point: [number, number] = [LON + 0.001, LAT]
    expect(pointToSegmentDistanceMeters(LAT, LON, point, point)).toBeCloseTo(
      getDistanceInMeters(LAT, LON, LAT, LON + 0.001),
      0,
    )
  })
})

describe('pointToLineDistanceMeters', () => {
  it('usa o trecho mais próximo da linha', () => {
    const line: Array<[number, number]> = [
      [LON - 0.01, LAT + 0.01],
      [LON - 0.001, LAT + 0.0002],
      [LON + 0.01, LAT + 0.0002],
    ]
    expect(pointToLineDistanceMeters(LAT, LON, line)).toBeCloseTo(0.0002 * 111_320, 0)
  })

  it('trata linha de um ponto e linha vazia', () => {
    expect(pointToLineDistanceMeters(LAT, LON, [[LON, LAT]])).toBe(0)
    expect(pointToLineDistanceMeters(LAT, LON, [])).toBe(Number.POSITIVE_INFINITY)
  })
})

describe('clipPolylineToRect e splitPolylineEvenly', () => {
  const rect = { minX: 0, maxX: 10, minY: 0, maxY: 10 }

  it('corta na borda e separa as partes quando a linha sai e volta', () => {
    const parts = clipPolylineToRect(
      [
        { x: -5, y: 5 },
        { x: 5, y: 5 },
        { x: 5, y: 15 },
        { x: 8, y: 15 },
        { x: 8, y: 5 },
      ],
      rect,
    )
    expect(parts).toEqual([
      [
        { x: 0, y: 5 },
        { x: 5, y: 5 },
        { x: 5, y: 10 },
      ],
      [
        { x: 8, y: 10 },
        { x: 8, y: 5 },
      ],
    ])
  })

  it('descarta linhas fora do retângulo', () => {
    expect(
      clipPolylineToRect(
        [
          { x: 20, y: 20 },
          { x: 30, y: 30 },
        ],
        rect,
      ),
    ).toEqual([])
  })

  it('divide em partes iguais de até o comprimento máximo', () => {
    const pieces = splitPolylineEvenly(
      [
        { x: 0, y: 0 },
        { x: 600, y: 0 },
      ],
      250,
    )
    expect(pieces).toHaveLength(3)
    for (const piece of pieces) {
      expect(polylineLengthMeters(piece)).toBeCloseTo(200, 6)
    }
    expect(
      splitPolylineEvenly(
        [
          { x: 0, y: 0 },
          { x: 80, y: 0 },
        ],
        250,
      ),
    ).toHaveLength(1)
  })
})
