import { describe, expect, it } from 'vitest'
import { pointToLineDistanceMeters, pointToSegmentDistanceMeters } from './geometry.js'
import { getDistanceInMeters } from './location.js'

const LAT = -23.56
const LON = -46.65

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
