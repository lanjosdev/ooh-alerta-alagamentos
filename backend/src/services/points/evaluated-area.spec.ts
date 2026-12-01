import { describe, expect, it } from 'vitest'
import { CURATED_ASSETS_V1 } from '../../repositories/in-memory/in-memory-ooh-asset-repository.js'
import {
  EVALUATED_AREA_MARGIN_METERS,
  computeCameraFrame,
  describeFrameSize,
  disjointUnion,
  isLineInFrame,
  rectToGeoBoundingBox,
  subtractRect,
} from './evaluated-area.js'
import { buildAutoCamera } from './prepare-point-service.js'

const rectArea = (rect: { minX: number; maxX: number; minY: number; maxY: number }) =>
  (rect.maxX - rect.minX) * (rect.maxY - rect.minY)

describe('área avaliada (DEC-10)', () => {
  it('o quadro de 16:9 é mais largo que alto e o de 9:16, mais alto que largo', () => {
    const frame = computeCameraFrame(buildAutoCamera(-23.56, -46.65))
    const [landscape, portrait] = frame.frameRects
    if (!landscape || !portrait) {
      throw new Error('quadros ausentes')
    }
    const ratio = (rect: typeof landscape) => (rect.maxX - rect.minX) / (rect.maxY - rect.minY)
    expect(ratio(landscape)).toBeCloseTo(16 / 9, 1)
    expect(ratio(portrait)).toBeCloseTo(9 / 16, 1)
    // O bounds quadrado de 1,5 km cabe inteiro nos dois formatos.
    expect(landscape.maxY - landscape.minY).toBeGreaterThanOrEqual(1_500)
    expect(portrait.maxX - portrait.minX).toBeGreaterThanOrEqual(1_500)
  })

  it('a área avaliada é a união disjunta dos quadros ampliados em 500 m', () => {
    const frame = computeCameraFrame(buildAutoCamera(-23.56, -46.65))
    const expanded = frame.frameRects.map((rect) => ({
      minX: rect.minX - EVALUATED_AREA_MARGIN_METERS,
      maxX: rect.maxX + EVALUATED_AREA_MARGIN_METERS,
      minY: rect.minY - EVALUATED_AREA_MARGIN_METERS,
      maxY: rect.maxY + EVALUATED_AREA_MARGIN_METERS,
    }))
    const [a, b] = expanded
    if (!a || !b) {
      throw new Error('quadros ausentes')
    }
    const overlap =
      (Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX)) *
      (Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY))
    const total = frame.evaluatedRects.reduce((sum, rect) => sum + rectArea(rect), 0)
    expect(total).toBeCloseTo(rectArea(a) + rectArea(b) - overlap, 0)
  })

  it('subtrai e une retângulos sem sobreposição', () => {
    const big = { minX: 0, maxX: 10, minY: 0, maxY: 10 }
    const hole = { minX: 3, maxX: 6, minY: 4, maxY: 8 }
    const rest = subtractRect(big, hole)
    expect(rest.reduce((sum, rect) => sum + rectArea(rect), 0)).toBe(100 - 12)
    expect(disjointUnion([big, { minX: 5, maxX: 15, minY: 5, maxY: 15 }]).reduce((sum, rect) => sum + rectArea(rect), 0)).toBe(175)
  })

  it('nos 7 pontos curados o quadro passa de 2 km de lado (16:9 e 9:16 juntos)', () => {
    for (const asset of CURATED_ASSETS_V1) {
      const size = describeFrameSize(computeCameraFrame(asset.camera))
      expect(size.widthMeters).toBeGreaterThan(2_000)
      expect(size.heightMeters).toBeGreaterThan(2_000)
      expect(size.widthMeters).toBeLessThan(3_600)
      expect(size.heightMeters).toBeLessThan(3_600)
    }
  })

  it('identifica linhas no quadro e devolve o bbox geográfico da área', () => {
    const camera = buildAutoCamera(-23.56, -46.65)
    const frame = computeCameraFrame(camera)
    expect(
      isLineInFrame(frame, [
        [-46.6505, -23.5605],
        [-46.6495, -23.5595],
      ]),
    ).toBe(true)
    expect(
      isLineInFrame(frame, [
        [-46.62, -23.53],
        [-46.619, -23.529],
      ]),
    ).toBe(false)
    const bbox = rectToGeoBoundingBox(frame, frame.evaluatedBoundingRect)
    expect(bbox.minLat).toBeLessThan(-23.56)
    expect(bbox.maxLat).toBeGreaterThan(-23.56)
    expect(bbox.minLon).toBeLessThan(-46.65)
    expect(bbox.maxLon).toBeGreaterThan(-46.65)
  })
})
