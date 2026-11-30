import { describe, expect, it } from 'vitest'
import type {
  FloodReturnPeriodYears,
  FloodSusceptibilityPolygon,
} from '../../providers/flood-susceptibility-provider.js'
import { createLocalProjection } from '../../utils/spatial-grid.js'
import { gradeSegmentSusceptibility } from './grade-segment-susceptibility.js'

// Fixtures sintéticas em metros num plano local em torno de (lon -46.68, lat -23.6).
const ORIGIN: [number, number] = [-46.68, -23.6]
const projection = createLocalProjection(ORIGIN[1])
const originPlanar = projection.toPlanar(ORIGIN)

function at(x: number, y: number): [number, number] {
  return projection.toLonLat({ x: originPlanar.x + x, y: originPlanar.y + y })
}

/** Via reta de 200 m no sentido leste, de x=0 a x=200. */
const ROAD = [at(0, 0), at(100, 0), at(200, 0)]

let cellSeq = 0
function cell(
  returnPeriodYears: FloodReturnPeriodYears,
  fromX: number,
  toX: number,
  options: { maxDepthMeters?: number | null; minY?: number; maxY?: number; coarse?: boolean } = {},
): FloodSusceptibilityPolygon {
  const minY = options.minY ?? -5
  const maxY = options.maxY ?? 5
  cellSeq += 1
  return {
    id: `cell.${cellSeq}`,
    layerName: `geoportal:mancha_inundacao_${returnPeriodYears}`,
    returnPeriodYears,
    maxDepthMeters: options.maxDepthMeters ?? null,
    ...(options.coarse ? { coarse: true } : {}),
    geometry: {
      type: 'Polygon',
      coordinates: [
        [at(fromX, minY), at(toX, minY), at(toX, maxY), at(fromX, maxY), at(fromX, minY)],
      ],
    },
  }
}

function exposure(result: ReturnType<typeof gradeSegmentSusceptibility>, period: FloodReturnPeriodYears) {
  const found = result.exposures.find((item) => item.returnPeriodYears === period)
  if (!found) {
    throw new Error(`sem exposição de ${period} anos`)
  }
  return found
}

/** Distância em metros (eixo x) de uma posição até a origem. */
function xOf(position: [number, number] | undefined): number {
  if (!position) {
    throw new Error('posição ausente')
  }
  return projection.toPlanar(position).x - originPlanar.x
}

describe('gradeSegmentSusceptibility', () => {
  it('gradua alto com extensão na mancha de 5 anos e mede extensão, fração e profundidade', () => {
    const result = gradeSegmentSusceptibility({
      coordinates: ROAD,
      cells: [
        cell(5, 50, 100, { maxDepthMeters: 0.4 }),
        cell(5, 60, 70, { maxDepthMeters: 0.9 }),
        cell(25, 40, 110, { maxDepthMeters: 0.6 }),
        cell(100, 30, 120),
      ],
    })

    expect(result.grade).toBe('alto')
    expect(result.segmentLengthMeters).toBeCloseTo(200, 0)
    // Célula de 50 m + buffer de 20 m em cada lado ≈ 90 m (95 m com a meia amostra das pontas).
    expect(exposure(result, 5).extentMeters).toBeCloseTo(95, 0)
    expect(exposure(result, 5).fraction).toBeCloseTo(0.475, 2)
    expect(exposure(result, 5).maxDepthMeters).toBe(0.9)
    expect(exposure(result, 25).extentMeters).toBeCloseTo(115, 0)
    expect(exposure(result, 100).maxDepthMeters).toBeNull()
    expect(result.lowStretchesReturnPeriodYears).toBe(100)
  })

  it('gradua moderado quando só as manchas de 25/100 anos tocam o trecho', () => {
    const result = gradeSegmentSusceptibility({
      coordinates: ROAD,
      cells: [cell(25, 120, 160, { maxDepthMeters: 0.3 }), cell(5, 120, 160, { minY: 300, maxY: 320 })],
    })

    expect(result.grade).toBe('moderado')
    expect(exposure(result, 5).extentMeters).toBe(0)
    expect(exposure(result, 25).extentMeters).toBeGreaterThan(70)
    expect(exposure(result, 25).maxDepthMeters).toBe(0.3)
    expect(result.lowStretchesReturnPeriodYears).toBe(25)
  })

  it('não gradua sem células próximas nem abaixo da extensão mínima', () => {
    const farAway = gradeSegmentSusceptibility({
      coordinates: ROAD,
      // A 21 m da via: fora do buffer de 20 m.
      cells: [cell(5, 0, 200, { minY: 21, maxY: 40 })],
    })
    expect(farAway.grade).toBe('nenhum')
    expect(farAway.lowStretches).toBeNull()
    expect(farAway.lowStretchesReturnPeriodYears).toBeNull()

    const tooShort = gradeSegmentSusceptibility({
      coordinates: ROAD,
      cells: [cell(5, 99, 103)],
      thresholds: { cellBufferMeters: 0 },
    })
    expect(exposure(tooShort, 5).extentMeters).toBe(5)
    expect(tooShort.grade).toBe('nenhum')
    expect(tooShort.lowStretches).toBeNull()
  })

  it('usa o buffer de 20 m para células ao lado da via', () => {
    const result = gradeSegmentSusceptibility({
      coordinates: ROAD,
      cells: [cell(5, 80, 120, { minY: 15, maxY: 30 })],
    })
    expect(result.grade).toBe('alto')
  })

  it('recorta o trecho baixo na mancha mais ampla presente', () => {
    const result = gradeSegmentSusceptibility({
      coordinates: ROAD,
      cells: [cell(5, 65, 75), cell(100, 60, 80)],
    })

    expect(result.lowStretchesReturnPeriodYears).toBe(100)
    expect(result.lowStretches?.type).toBe('MultiLineString')
    expect(result.lowStretches?.coordinates).toHaveLength(1)
    const stretch = result.lowStretches?.coordinates[0] ?? []
    // 60–80 m com buffer de 20 m → amostras de 40 a 100 m → 37,5 a 102,5 m; inclui o vértice de 100 m.
    expect(xOf(stretch[0])).toBeCloseTo(37.5, 1)
    expect(xOf(stretch[stretch.length - 1])).toBeCloseTo(102.5, 1)
    expect(stretch).toHaveLength(3)
  })

  it('junta lacunas de até 15 m e descarta corridas menores que 10 m', () => {
    const joined = gradeSegmentSusceptibility({
      coordinates: ROAD,
      cells: [cell(25, 19, 61), cell(25, 69, 111), cell(25, 149, 153)],
      thresholds: { cellBufferMeters: 0 },
    })
    // Corridas 17,5–62,5 e 67,5–112,5 (lacuna de 5 m) viram uma só; 147,5–152,5 (5 m) é descartada.
    expect(joined.lowStretches?.coordinates).toHaveLength(1)
    const single = joined.lowStretches?.coordinates[0] ?? []
    expect(xOf(single[0])).toBeCloseTo(17.5, 1)
    expect(xOf(single[single.length - 1])).toBeCloseTo(112.5, 1)

    const split = gradeSegmentSusceptibility({
      coordinates: ROAD,
      cells: [cell(25, 19, 61), cell(25, 89, 131)],
      thresholds: { cellBufferMeters: 0 },
    })
    // Lacuna de 62,5 a 87,5 m (25 m) mantém duas corridas.
    expect(split.lowStretches?.coordinates).toHaveLength(2)
  })

  it('marca exposição grosseira e ignora células sem período de retorno', () => {
    const coarse = cell(100, 0, 200, { coarse: true })
    const unknown: FloodSusceptibilityPolygon = { ...cell(5, 0, 200) }
    delete unknown.returnPeriodYears

    const result = gradeSegmentSusceptibility({ coordinates: ROAD, cells: [coarse, unknown] })

    expect(result.grade).toBe('moderado')
    expect(exposure(result, 100)).toMatchObject({ fraction: 1, coarse: true })
    expect(exposure(result, 5).extentMeters).toBe(0)
  })

  it('devolve nenhum para linha degenerada', () => {
    const result = gradeSegmentSusceptibility({ coordinates: [at(0, 0)], cells: [cell(5, -10, 10)] })
    expect(result.grade).toBe('nenhum')
    expect(result.segmentLengthMeters).toBe(0)
    expect(result.exposures).toHaveLength(3)
  })
})
