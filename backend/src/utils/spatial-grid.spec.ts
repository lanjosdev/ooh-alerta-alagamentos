import { describe, expect, it } from 'vitest'
import { SpatialGrid, boxContains, createLocalProjection, expandBox } from './spatial-grid.js'

describe('createLocalProjection', () => {
  it('converte ida e volta e mede ~111 m por milésimo de grau de latitude', () => {
    const projection = createLocalProjection(-23.6)
    const a = projection.toPlanar([-46.68, -23.6])
    const b = projection.toPlanar([-46.68, -23.601])
    expect(a.y - b.y).toBeCloseTo(111.32, 2)
    const [lon, lat] = projection.toLonLat(a)
    expect(lon).toBeCloseTo(-46.68, 9)
    expect(lat).toBeCloseTo(-23.6, 9)
  })
})

describe('SpatialGrid', () => {
  it('devolve candidatos só das células tocadas pelo retângulo do item', () => {
    const grid = new SpatialGrid<string>(50)
    grid.insert({ minX: 0, minY: 0, maxX: 120, maxY: 10 }, 'longo')
    grid.insert({ minX: 200, minY: 200, maxX: 210, maxY: 210 }, 'longe')

    expect(grid.queryPoint({ x: 110, y: 5 })).toEqual(['longo'])
    expect(grid.queryPoint({ x: 205, y: 205 })).toEqual(['longe'])
    expect(grid.queryPoint({ x: 400, y: 400 })).toEqual([])
    expect(() => new SpatialGrid<string>(0)).toThrow()
  })

  it('expande e testa retângulos', () => {
    const box = expandBox({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, 20)
    expect(boxContains(box, { x: -20, y: 30 })).toBe(true)
    expect(boxContains(box, { x: -21, y: 0 })).toBe(false)
  })
})
