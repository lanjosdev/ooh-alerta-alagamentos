import {
  BLUE_MIN_WIDTH_PIXELS,
  BLUE_STEP_COLORS,
  BLUE_STEP_WIDTH_METERS,
  RED_CONFIRMED_COLOR,
  RED_MIN_WIDTH_PIXELS,
  RED_WIDTH_METERS,
  type RgbaColor,
} from '@/features/player/styles/mapStyles'
import type { LocatedFloodingPoint } from '@/types/alerts'
import type { RoadFloodFeature, SegmentState } from '@/types/player'

type LonLat = [number, number]

export type BlueStep = 1 | 2 | 3

/**
 * Desenho de um trecho na peça (B-27, B-22), decidido só pelo trecho: o nível da cena não entra
 * (docs/11 §4.1). Módulo puro, sem deck.gl, para servir também a um renderizador fora do navegador
 * (DEC-02 / F-01).
 */
export type SegmentVisual =
  | {
      kind: 'azul'
      step: BlueStep
      segmentId: string | null
      paths: LonLat[][]
      color: RgbaColor
      widthMeters: number
      minWidthPixels: number
    }
  | {
      kind: 'vermelho'
      blocked: boolean
      segmentId: string | null
      paths: LonLat[][]
      color: RgbaColor
      widthMeters: number
      minWidthPixels: number
    }

const BLUE_STEPS: Readonly<Partial<Record<SegmentState, BlueStep>>> = {
  risco_moderado: 1,
  risco_alto: 2,
  provavel: 3,
}

function bluePaths(feature: RoadFloodFeature, step: BlueStep): LonLat[][] {
  // O provável vem do histórico de ocorrências do trecho, não da mancha GeoSampa: o trecho inteiro,
  // de até 250 m (decidido em 17/12/2026).
  if (step === 3) {
    return [feature.geometry.coordinates]
  }
  const lowStretches = feature.properties.susceptibility?.lowStretches?.coordinates ?? []
  const stretches = lowStretches.filter((line) => line.length >= 2)
  // Risco sem recorte do trecho baixo (crônico sem mancha GeoSampa): o trecho inteiro (decidido em
  // 16/12/2026).
  return stretches.length > 0 ? stretches : [feature.geometry.coordinates]
}

function blueVisual(feature: RoadFloodFeature, step: BlueStep): SegmentVisual {
  return {
    kind: 'azul',
    step,
    segmentId: feature.properties.segmentId ?? null,
    paths: bluePaths(feature, step),
    color: BLUE_STEP_COLORS[step],
    widthMeters: BLUE_STEP_WIDTH_METERS[step],
    minWidthPixels: BLUE_MIN_WIDTH_PIXELS,
  }
}

function redVisual(feature: RoadFloodFeature, blocked: boolean): SegmentVisual {
  const grade = blocked ? 'intransitavel' : 'transitavel'
  return {
    kind: 'vermelho',
    blocked,
    segmentId: feature.properties.segmentId ?? null,
    paths: [feature.geometry.coordinates],
    color: RED_CONFIRMED_COLOR,
    widthMeters: RED_WIDTH_METERS[grade],
    minWidthPixels: RED_MIN_WIDTH_PIXELS[grade],
  }
}

/** Desenho de um trecho, ou `null` quando ele não aparece (sem risco). */
export function segmentVisualOf(feature: RoadFloodFeature): SegmentVisual | null {
  const state = feature.properties.segmentState
  if (state === undefined) {
    // Resposta anterior ao PR 4B: só o confirmado, pelo `riskIntensity`.
    return feature.properties.riskIntensity > 0
      ? redVisual(feature, feature.properties.matchedCgeImpassable)
      : null
  }
  if (state === 'confirmado_intransitavel') {
    return redVisual(feature, true)
  }
  if (state === 'confirmado_transitavel') {
    return redVisual(feature, false)
  }
  const step = BLUE_STEPS[state]
  return step === undefined ? null : blueVisual(feature, step)
}

/** Desenhos da cena, do azul mais fraco ao vermelho (ordem de pintura: o mais grave por cima). */
export function buildSegmentVisuals(features: readonly RoadFloodFeature[]): SegmentVisual[] {
  const visuals = features
    .map(segmentVisualOf)
    .filter((visual): visual is SegmentVisual => visual !== null)
  const rank = (visual: SegmentVisual) =>
    visual.kind === 'azul' ? visual.step : visual.blocked ? 5 : 4
  return visuals.sort((a, b) => rank(a) - rank(b))
}

export interface FloodMarker {
  position: LonLat
  blocked: boolean
  segmentId: string | null
}

/** Ponto a meio caminho do trecho, pelo comprimento (aproximação plana, trechos de até 250 m). */
export function pathMidpoint(path: readonly LonLat[]): LonLat | null {
  const [first] = path
  if (!first) {
    return null
  }
  if (path.length === 1) {
    return first
  }
  const latScale = Math.cos((first[1] * Math.PI) / 180)
  const lengths = path.slice(1).map((point, index) => {
    const previous = path[index] ?? point
    return Math.hypot((point[0] - previous[0]) * latScale, point[1] - previous[1])
  })
  const half = lengths.reduce((sum, length) => sum + length, 0) / 2
  let walked = 0
  for (const [index, length] of lengths.entries()) {
    const start = path[index]
    const end = path[index + 1]
    if (start && end && walked + length >= half) {
      const t = length === 0 ? 0 : (half - walked) / length
      return [start[0] + (end[0] - start[0]) * t, start[1] + (end[1] - start[1]) * t]
    }
    walked += length
  }
  return path.at(-1) ?? first
}

/**
 * Um marcador por trecho vermelho: na posição da ocorrência no trecho (PR 5A) quando houver, senão
 * no meio do trecho. Ocorrência só técnica não conta.
 */
export function buildFloodMarkers(
  visuals: readonly SegmentVisual[],
  occurrences: readonly LocatedFloodingPoint[] = [],
): FloodMarker[] {
  const markers: FloodMarker[] = []
  for (const visual of visuals) {
    if (visual.kind !== 'vermelho') {
      continue
    }
    const occurrence = occurrences.find(
      ({ active, location }) =>
        active &&
        location.effect !== 'tecnica' &&
        location.position &&
        visual.segmentId !== null &&
        location.segmentIds.includes(visual.segmentId),
    )
    const position = occurrence?.location.position ?? pathMidpoint(visual.paths[0] ?? [])
    if (position) {
      markers.push({ position, blocked: visual.blocked, segmentId: visual.segmentId })
    }
  }
  return markers
}
