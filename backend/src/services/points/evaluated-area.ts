import type { GeoBoundingBox } from '../../providers/flood-susceptibility-provider.js'
import type { OohAssetCamera } from '../../repositories/ooh-asset-repository.js'
import {
  METERS_PER_DEGREE_LAT,
  type PlanarRect,
  type PlanarXY,
  clipPolylineToRect,
} from '../../utils/geometry.js'

/** Margem além do quadro da câmera (DEC-10, docs/11 §5): indicadores de ocorrência fora da tela. */
export const EVALUATED_AREA_MARGIN_METERS = 500

interface ViewportPadding {
  top: number
  bottom: number
  left: number
  right: number
}

interface ReferenceViewport {
  format: 'landscape' | 'portrait'
  width: number
  height: number
  padding: ViewportPadding
}

/**
 * Telas de referência da peça (16:9 e 9:16, Full HD) com o mesmo `padding` do `fitBounds` do
 * frontend (`FloodGenerativeMap.tsx`). O conjunto avaliado usa a **maior área** entre os dois
 * formatos (DEC-10): a união dos dois quadros.
 */
export const REFERENCE_VIEWPORTS: readonly ReferenceViewport[] = [
  {
    format: 'landscape',
    width: 1920,
    height: 1080,
    padding: { top: 28, bottom: 64, left: 28, right: 32 },
  },
  {
    format: 'portrait',
    width: 1080,
    height: 1920,
    padding: { top: 28, bottom: 72, left: 24, right: 24 },
  },
]

type LonLat = [number, number]

/**
 * Quadro fixo de um ponto num plano local "de tela": origem no centro da câmera, x para a direita
 * e y para cima **da tela**, já girado pelo `bearing`. Os retângulos do quadro e da área avaliada
 * ficam alinhados aos eixos nesse plano.
 */
export interface CameraFrame {
  center: LonLat
  bearing: number
  /** Quadro visível em cada formato de referência (paisagem e retrato). */
  frameRects: PlanarRect[]
  /**
   * Área avaliada: cada quadro ampliado pela margem de 500 m, em retângulos **disjuntos** (a união
   * dos dois formatos forma uma cruz, não um quadrado). Recortar as vias em cada um não duplica trechos.
   */
  evaluatedRects: PlanarRect[]
  /** Retângulo que contém a área avaliada (base das consultas por bbox). */
  evaluatedBoundingRect: PlanarRect
  toScreen(position: readonly [number, number]): PlanarXY
  toLonLat(point: PlanarXY): LonLat
}

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000
}

function createScreenProjection(center: LonLat, bearing: number) {
  const [centerLon, centerLat] = center
  const metersPerDegreeLon =
    METERS_PER_DEGREE_LAT * Math.max(0.2, Math.cos((centerLat * Math.PI) / 180))
  // Com bearing θ, o vetor do mundo gira θ no sentido anti-horário para cair na tela.
  const theta = (bearing * Math.PI) / 180
  const cos = Math.cos(theta)
  const sin = Math.sin(theta)

  return {
    toScreen([lon, lat]: readonly [number, number]): PlanarXY {
      const x = (lon - centerLon) * metersPerDegreeLon
      const y = (lat - centerLat) * METERS_PER_DEGREE_LAT
      return { x: x * cos - y * sin, y: x * sin + y * cos }
    },
    toLonLat({ x, y }: PlanarXY): LonLat {
      const worldX = x * cos + y * sin
      const worldY = -x * sin + y * cos
      return [centerLon + worldX / metersPerDegreeLon, centerLat + worldY / METERS_PER_DEGREE_LAT]
    },
  }
}

/**
 * Reproduz o `fitBounds` do MapLibre (bounds girados pelo bearing, centralizados na área útil
 * descontado o padding) e devolve o retângulo visível no plano de tela, em metros.
 */
function visibleRect(boundsRect: PlanarRect, viewport: ReferenceViewport): PlanarRect {
  const { width, height, padding } = viewport
  const availableWidth = width - padding.left - padding.right
  const availableHeight = height - padding.top - padding.bottom
  const contentWidth = Math.max(1, boundsRect.maxX - boundsRect.minX)
  const contentHeight = Math.max(1, boundsRect.maxY - boundsRect.minY)
  const pixelsPerMeter = Math.min(availableWidth / contentWidth, availableHeight / contentHeight)
  const centerX = (boundsRect.minX + boundsRect.maxX) / 2
  const centerY = (boundsRect.minY + boundsRect.maxY) / 2

  return {
    minX: centerX - (availableWidth / 2 + padding.left) / pixelsPerMeter,
    maxX: centerX + (availableWidth / 2 + padding.right) / pixelsPerMeter,
    minY: centerY - (availableHeight / 2 + padding.bottom) / pixelsPerMeter,
    maxY: centerY + (availableHeight / 2 + padding.top) / pixelsPerMeter,
  }
}

function expandRect(rect: PlanarRect, margin: number): PlanarRect {
  return {
    minX: rect.minX - margin,
    maxX: rect.maxX + margin,
    minY: rect.minY - margin,
    maxY: rect.maxY + margin,
  }
}

function isEmptyRect(rect: PlanarRect): boolean {
  return rect.maxX - rect.minX <= 1e-6 || rect.maxY - rect.minY <= 1e-6
}

/** `b` menos `a`, em até 4 retângulos disjuntos (faixas de cima, de baixo, da esquerda e da direita). */
export function subtractRect(b: PlanarRect, a: PlanarRect): PlanarRect[] {
  const overlap: PlanarRect = {
    minX: Math.max(a.minX, b.minX),
    maxX: Math.min(a.maxX, b.maxX),
    minY: Math.max(a.minY, b.minY),
    maxY: Math.min(a.maxY, b.maxY),
  }
  if (isEmptyRect(overlap) || overlap.minX > overlap.maxX || overlap.minY > overlap.maxY) {
    return [b]
  }
  return [
    { minX: b.minX, maxX: b.maxX, minY: overlap.maxY, maxY: b.maxY },
    { minX: b.minX, maxX: b.maxX, minY: b.minY, maxY: overlap.minY },
    { minX: b.minX, maxX: overlap.minX, minY: overlap.minY, maxY: overlap.maxY },
    { minX: overlap.maxX, maxX: b.maxX, minY: overlap.minY, maxY: overlap.maxY },
  ].filter((rect) => !isEmptyRect(rect))
}

/** União de retângulos como lista de retângulos disjuntos. */
export function disjointUnion(rects: readonly PlanarRect[]): PlanarRect[] {
  const result: PlanarRect[] = []
  for (const rect of rects) {
    let pieces = [rect]
    for (const existing of result) {
      pieces = pieces.flatMap((piece) => subtractRect(piece, existing))
    }
    result.push(...pieces)
  }
  return result
}

/** Quadro da câmera fixa e área avaliada (DEC-10): maior área entre 9:16 e 16:9 + 500 m. */
export function computeCameraFrame(
  camera: Pick<OohAssetCamera, 'center' | 'bearing' | 'bounds'>,
  marginMeters: number = EVALUATED_AREA_MARGIN_METERS,
): CameraFrame {
  const projection = createScreenProjection(camera.center, camera.bearing)
  const [[west, south], [east, north]] = camera.bounds
  const corners = [
    projection.toScreen([west, south]),
    projection.toScreen([west, north]),
    projection.toScreen([east, south]),
    projection.toScreen([east, north]),
  ]
  const boundsRect: PlanarRect = {
    minX: Math.min(...corners.map((corner) => corner.x)),
    maxX: Math.max(...corners.map((corner) => corner.x)),
    minY: Math.min(...corners.map((corner) => corner.y)),
    maxY: Math.max(...corners.map((corner) => corner.y)),
  }

  const frameRects = REFERENCE_VIEWPORTS.map((viewport) => visibleRect(boundsRect, viewport))
  const expanded = frameRects.map((rect) => expandRect(rect, marginMeters))
  const evaluatedRects = disjointUnion(expanded)
  const evaluatedBoundingRect: PlanarRect = {
    minX: Math.min(...expanded.map((rect) => rect.minX)),
    maxX: Math.max(...expanded.map((rect) => rect.maxX)),
    minY: Math.min(...expanded.map((rect) => rect.minY)),
    maxY: Math.max(...expanded.map((rect) => rect.maxY)),
  }

  return {
    center: [camera.center[0], camera.center[1]],
    bearing: camera.bearing,
    frameRects,
    evaluatedRects,
    evaluatedBoundingRect,
    toScreen: projection.toScreen,
    toLonLat: projection.toLonLat,
  }
}

/** Anel fechado `[lon, lat]` de um retângulo do plano de tela. */
export function rectToRing(frame: CameraFrame, rect: PlanarRect): LonLat[] {
  const ring = [
    { x: rect.minX, y: rect.minY },
    { x: rect.maxX, y: rect.minY },
    { x: rect.maxX, y: rect.maxY },
    { x: rect.minX, y: rect.maxY },
    { x: rect.minX, y: rect.minY },
  ].map((point) => frame.toLonLat(point))
  return ring.map(([lon, lat]) => [round6(lon), round6(lat)])
}

/** Retângulo em graus que contém um retângulo (possivelmente girado) do plano de tela. */
export function rectToGeoBoundingBox(frame: CameraFrame, rect: PlanarRect): GeoBoundingBox {
  const ring = rectToRing(frame, rect)
  return {
    minLon: Math.min(...ring.map(([lon]) => lon)),
    maxLon: Math.max(...ring.map(([lon]) => lon)),
    minLat: Math.min(...ring.map(([, lat]) => lat)),
    maxLat: Math.max(...ring.map(([, lat]) => lat)),
  }
}

/** `true` se alguma parte da linha `[lon, lat]` aparece em algum dos quadros da câmera. */
export function isLineInFrame(
  frame: CameraFrame,
  coordinates: ReadonlyArray<readonly [number, number]>,
): boolean {
  const points = coordinates.map((position) => frame.toScreen(position))
  return frame.frameRects.some((rect) => clipPolylineToRect(points, rect).length > 0)
}

/** Lado (m) do quadro visível, para conferir o "1,1 a 1,5 km de lado" do docs/11 §5. */
export function describeFrameSize(frame: CameraFrame): { widthMeters: number; heightMeters: number } {
  const minX = Math.min(...frame.frameRects.map((rect) => rect.minX))
  const maxX = Math.max(...frame.frameRects.map((rect) => rect.maxX))
  const minY = Math.min(...frame.frameRects.map((rect) => rect.minY))
  const maxY = Math.max(...frame.frameRects.map((rect) => rect.maxY))
  return { widthMeters: Math.round(maxX - minX), heightMeters: Math.round(maxY - minY) }
}
