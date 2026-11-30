import {
  FLOOD_RETURN_PERIODS,
  type FloodReturnPeriodYears,
  type FloodSusceptibilityPolygon,
} from '../../providers/flood-susceptibility-provider.js'
import {
  SpatialGrid,
  boxContains,
  boxOfPoints,
  createLocalProjection,
  expandBox,
  type PlanarBox,
  type PlanarPoint,
} from '../../utils/spatial-grid.js'
import {
  PROVISIONAL_SUSCEPTIBILITY_THRESHOLDS,
  type SusceptibilityThresholds,
} from './provisional-susceptibility-thresholds.js'

/**
 * Grau da suscetibilidade do trecho (docs/11 §2.1, só pela parte GeoSampa): `alto` com extensão
 * mínima na mancha de 5 anos; `moderado` com extensão mínima só nas de 25/100 anos. Não muda o nível
 * da cena (C4).
 */
export type SusceptibilityGrade = 'alto' | 'moderado' | 'nenhum'

export interface ReturnPeriodExposure {
  returnPeriodYears: FloodReturnPeriodYears
  /** Extensão do trecho dentro da mancha (com o buffer), em metros. */
  extentMeters: number
  /** Fração da extensão do trecho dentro da mancha (0 a 1). */
  fraction: number
  /** Maior `qt_profundidade_maxima` entre as células que tocam o trecho; `null` sem dado. */
  maxDepthMeters: number | null
  /** `true` se alguma célula casada é o fallback grosseiro `area_inundavel`. */
  coarse: boolean
}

export interface LowStretchesGeometry {
  type: 'MultiLineString'
  coordinates: Array<Array<[number, number]>>
}

export interface SegmentSusceptibility {
  grade: SusceptibilityGrade
  segmentLengthMeters: number
  /** Sempre 3 entradas, na ordem 5, 25 e 100 anos. */
  exposures: ReturnPeriodExposure[]
  /**
   * Recorte do trecho baixo (B-22): corridas contínuas dentro da mancha mais ampla presente,
   * com lacunas curtas absorvidas e corridas curtas descartadas. `null` quando não sobra nenhuma.
   */
  lowStretches: LowStretchesGeometry | null
  /** Período de retorno da mancha usada no recorte (a mais ampla presente). */
  lowStretchesReturnPeriodYears: FloodReturnPeriodYears | null
}

export interface GradeSegmentSusceptibilityInput {
  /** Linha do trecho em `[lon, lat]`. */
  coordinates: ReadonlyArray<readonly [number, number]>
  /** Células das manchas; células sem `returnPeriodYears` são ignoradas. */
  cells: readonly FloodSusceptibilityPolygon[]
  thresholds?: Partial<SusceptibilityThresholds>
}

interface PreparedCell {
  returnPeriodYears: FloodReturnPeriodYears
  maxDepthMeters: number | null
  coarse: boolean
  /** Polígonos em metros: anel externo seguido dos buracos. */
  polygons: PlanarPoint[][][]
  bufferedBox: PlanarBox
}

interface Sample {
  distance: number
  lonLat: [number, number]
  planar: PlanarPoint
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}

function distanceToSegment(point: PlanarPoint, a: PlanarPoint, b: PlanarPoint): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lengthSquared = dx * dx + dy * dy
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared))
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy))
}

function isInsideRing(point: PlanarPoint, ring: readonly PlanarPoint[]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i]
    const b = ring[j]
    if (!a || !b) {
      continue
    }
    if (a.y > point.y !== b.y > point.y) {
      const crossX = ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
      if (point.x < crossX) {
        inside = !inside
      }
    }
  }
  return inside
}

function distanceToRing(point: PlanarPoint, ring: readonly PlanarPoint[]): number {
  let best = Number.POSITIVE_INFINITY
  for (let i = 1; i < ring.length; i += 1) {
    const a = ring[i - 1]
    const b = ring[i]
    if (a && b) {
      best = Math.min(best, distanceToSegment(point, a, b))
    }
  }
  return best
}

/** Dentro do polígono (respeitando buracos) ou a até `buffer` metros da borda. */
function isWithinPolygonBuffer(
  point: PlanarPoint,
  rings: readonly PlanarPoint[][],
  buffer: number,
): boolean {
  const [outer, ...holes] = rings
  if (!outer) {
    return false
  }
  const insideOuter = isInsideRing(point, outer)
  if (insideOuter && !holes.some((hole) => isInsideRing(point, hole))) {
    return true
  }
  return rings.some((ring) => distanceToRing(point, ring) <= buffer)
}

function interpolate(
  a: readonly [number, number],
  b: readonly [number, number],
  t: number,
): [number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}

/** Recorta a linha entre duas distâncias ao longo dela (em metros). */
function sliceLine(
  coordinates: ReadonlyArray<readonly [number, number]>,
  cumulative: readonly number[],
  start: number,
  end: number,
): Array<[number, number]> {
  const pointAt = (distance: number): [number, number] => {
    for (let i = 1; i < cumulative.length; i += 1) {
      const from = cumulative[i - 1] ?? 0
      const to = cumulative[i] ?? 0
      const a = coordinates[i - 1]
      const b = coordinates[i]
      if (a && b && distance <= to) {
        return interpolate(a, b, to === from ? 0 : (distance - from) / (to - from))
      }
    }
    const last = coordinates[coordinates.length - 1]
    return last ? [last[0], last[1]] : [0, 0]
  }

  const slice: Array<[number, number]> = [pointAt(start)]
  for (let i = 0; i < coordinates.length; i += 1) {
    const distance = cumulative[i] ?? 0
    const vertex = coordinates[i]
    if (vertex && distance > start && distance < end) {
      slice.push([vertex[0], vertex[1]])
    }
  }
  slice.push(pointAt(end))
  return slice.map(([lon, lat]) => [round(lon, 7), round(lat, 7)])
}

function emptyResult(segmentLengthMeters: number): SegmentSusceptibility {
  return {
    grade: 'nenhum',
    segmentLengthMeters: round(segmentLengthMeters, 1),
    exposures: FLOOD_RETURN_PERIODS.map((returnPeriodYears) => ({
      returnPeriodYears,
      extentMeters: 0,
      fraction: 0,
      maxDepthMeters: null,
      coarse: false,
    })),
    lowStretches: null,
    lowStretchesReturnPeriodYears: null,
  }
}

/**
 * Gradua um trecho de via pelas manchas modeladas do GeoSampa (B-21) e recorta o trecho baixo
 * (B-22, parte backend). Função pura: amostra a linha a cada `sampleSpacingMeters`, testa cada
 * amostra contra as células (dentro ou a até `cellBufferMeters`) com um índice em grade e soma a
 * extensão por período de retorno. Cada amostra representa o intervalo entre os pontos médios até
 * as amostras vizinhas.
 */
export function gradeSegmentSusceptibility(
  input: GradeSegmentSusceptibilityInput,
): SegmentSusceptibility {
  const thresholds: SusceptibilityThresholds = {
    ...PROVISIONAL_SUSCEPTIBILITY_THRESHOLDS,
    ...input.thresholds,
  }
  const coordinates = input.coordinates
  const first = coordinates[0]
  if (coordinates.length < 2 || !first) {
    return emptyResult(0)
  }

  const projection = createLocalProjection(first[1])
  const planarLine = coordinates.map((position) => projection.toPlanar(position))
  const cumulative: number[] = [0]
  for (let i = 1; i < planarLine.length; i += 1) {
    const a = planarLine[i - 1]
    const b = planarLine[i]
    cumulative.push((cumulative[i - 1] ?? 0) + (a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 0))
  }
  const totalLength = cumulative[cumulative.length - 1] ?? 0
  if (totalLength <= 0) {
    return emptyResult(0)
  }

  // Amostras a cada `sampleSpacingMeters`, sempre incluindo o fim da linha.
  const sampleDistances: number[] = []
  for (let distance = 0; distance < totalLength; distance += thresholds.sampleSpacingMeters) {
    sampleDistances.push(distance)
  }
  sampleDistances.push(totalLength)

  const samples: Sample[] = []
  let segmentIndex = 1
  for (const distance of sampleDistances) {
    while (segmentIndex < cumulative.length - 1 && (cumulative[segmentIndex] ?? 0) < distance) {
      segmentIndex += 1
    }
    const from = cumulative[segmentIndex - 1] ?? 0
    const to = cumulative[segmentIndex] ?? 0
    const a = coordinates[segmentIndex - 1] ?? first
    const b = coordinates[segmentIndex] ?? first
    const lonLat = interpolate(a, b, to === from ? 0 : (distance - from) / (to - from))
    samples.push({ distance, lonLat, planar: projection.toPlanar(lonLat) })
  }

  // Índice das células que podem tocar a linha (recortado ao entorno da linha, para que polígonos
  // grandes do fallback `area_inundavel` não inflem a grade).
  const lineReach = expandBox(boxOfPoints(planarLine), thresholds.cellBufferMeters)
  // Pré-filtro barato em graus (margem folgada) antes de projetar cada célula.
  const reachSouthWest = projection.toLonLat({ x: lineReach.minX, y: lineReach.minY })
  const reachNorthEast = projection.toLonLat({ x: lineReach.maxX, y: lineReach.maxY })
  const marginDegrees = 0.0005
  const reachLonLat = {
    minLon: reachSouthWest[0] - marginDegrees,
    minLat: reachSouthWest[1] - marginDegrees,
    maxLon: reachNorthEast[0] + marginDegrees,
    maxLat: reachNorthEast[1] + marginDegrees,
  }
  const grid = new SpatialGrid<PreparedCell>(thresholds.gridCellSizeMeters)
  for (const cell of input.cells) {
    if (cell.returnPeriodYears === undefined) {
      continue
    }
    const polygonsLonLat =
      cell.geometry.type === 'Polygon' ? [cell.geometry.coordinates] : cell.geometry.coordinates
    let minLon = Number.POSITIVE_INFINITY
    let minLat = Number.POSITIVE_INFINITY
    let maxLon = Number.NEGATIVE_INFINITY
    let maxLat = Number.NEGATIVE_INFINITY
    for (const rings of polygonsLonLat) {
      for (const [lon, lat] of rings[0] ?? []) {
        minLon = Math.min(minLon, lon)
        minLat = Math.min(minLat, lat)
        maxLon = Math.max(maxLon, lon)
        maxLat = Math.max(maxLat, lat)
      }
    }
    if (
      maxLon < reachLonLat.minLon ||
      minLon > reachLonLat.maxLon ||
      maxLat < reachLonLat.minLat ||
      minLat > reachLonLat.maxLat
    ) {
      continue
    }
    const polygons = polygonsLonLat.map((rings) =>
      rings.map((ring) => ring.map((position) => projection.toPlanar(position))),
    )
    const bufferedBox = expandBox(
      boxOfPoints(polygons.flatMap((rings) => rings[0] ?? [])),
      thresholds.cellBufferMeters,
    )
    const clipped: PlanarBox = {
      minX: Math.max(bufferedBox.minX, lineReach.minX),
      minY: Math.max(bufferedBox.minY, lineReach.minY),
      maxX: Math.min(bufferedBox.maxX, lineReach.maxX),
      maxY: Math.min(bufferedBox.maxY, lineReach.maxY),
    }
    if (clipped.minX > clipped.maxX || clipped.minY > clipped.maxY) {
      continue
    }
    grid.insert(clipped, {
      returnPeriodYears: cell.returnPeriodYears,
      maxDepthMeters: cell.maxDepthMeters ?? null,
      coarse: cell.coarse === true,
      polygons,
      bufferedBox,
    })
  }

  const matchedCellsByPeriod = new Map<FloodReturnPeriodYears, Set<PreparedCell>>(
    FLOOD_RETURN_PERIODS.map((period) => [period, new Set<PreparedCell>()]),
  )
  const membership: Array<Set<FloodReturnPeriodYears>> = samples.map((sample) => {
    const periods = new Set<FloodReturnPeriodYears>()
    for (const cell of grid.queryPoint(sample.planar)) {
      if (!boxContains(cell.bufferedBox, sample.planar)) {
        continue
      }
      const matchedCells = matchedCellsByPeriod.get(cell.returnPeriodYears)
      if (matchedCells?.has(cell) && periods.has(cell.returnPeriodYears)) {
        continue
      }
      const hit = cell.polygons.some((rings) =>
        isWithinPolygonBuffer(sample.planar, rings, thresholds.cellBufferMeters),
      )
      if (hit) {
        periods.add(cell.returnPeriodYears)
        matchedCells?.add(cell)
      }
    }
    return periods
  })

  // Intervalo representado por cada amostra: entre os pontos médios até as vizinhas.
  const intervals = samples.map((sample, index) => {
    const previous = samples[index - 1]
    const next = samples[index + 1]
    return {
      start: previous ? (previous.distance + sample.distance) / 2 : 0,
      end: next ? (sample.distance + next.distance) / 2 : totalLength,
    }
  })

  const exposures: ReturnPeriodExposure[] = FLOOD_RETURN_PERIODS.map((returnPeriodYears) => {
    let extent = 0
    membership.forEach((periods, index) => {
      const interval = intervals[index]
      if (interval && periods.has(returnPeriodYears)) {
        extent += interval.end - interval.start
      }
    })
    const matchedCells = [...(matchedCellsByPeriod.get(returnPeriodYears) ?? [])]
    const depths = matchedCells
      .map((cell) => cell.maxDepthMeters)
      .filter((depth): depth is number => depth !== null)
    return {
      returnPeriodYears,
      extentMeters: round(extent, 1),
      fraction: round(extent / totalLength, 3),
      maxDepthMeters: depths.length > 0 ? Math.max(...depths) : null,
      coarse: matchedCells.some((cell) => cell.coarse),
    }
  })

  const extentOf = (period: FloodReturnPeriodYears) =>
    exposures.find((exposure) => exposure.returnPeriodYears === period)?.extentMeters ?? 0
  const grade: SusceptibilityGrade =
    extentOf(5) >= thresholds.minGradeExtentMeters
      ? 'alto'
      : extentOf(25) >= thresholds.minGradeExtentMeters ||
          extentOf(100) >= thresholds.minGradeExtentMeters
        ? 'moderado'
        : 'nenhum'

  // Recorte do trecho baixo na mancha mais ampla presente.
  const broadestPeriod =
    [...FLOOD_RETURN_PERIODS].reverse().find((period) => extentOf(period) > 0) ?? null
  let lowStretches: LowStretchesGeometry | null = null
  if (broadestPeriod !== null) {
    const runs: Array<{ start: number; end: number }> = []
    membership.forEach((periods, index) => {
      const interval = intervals[index]
      if (!interval || !periods.has(broadestPeriod)) {
        return
      }
      const lastRun = runs[runs.length - 1]
      if (lastRun && interval.start - lastRun.end <= thresholds.lowStretchMaxGapMeters + 1e-9) {
        lastRun.end = interval.end
      } else {
        runs.push({ ...interval })
      }
    })
    const keptRuns = runs.filter(
      (run) => run.end - run.start >= thresholds.lowStretchMinLengthMeters - 1e-9,
    )
    if (keptRuns.length > 0) {
      lowStretches = {
        type: 'MultiLineString',
        coordinates: keptRuns.map((run) => sliceLine(coordinates, cumulative, run.start, run.end)),
      }
    }
  }

  return {
    grade,
    segmentLengthMeters: round(totalLength, 1),
    exposures,
    lowStretches,
    lowStretchesReturnPeriodYears: lowStretches ? broadestPeriod : null,
  }
}
