/**
 * Projeção equirretangular local e índice espacial em grade, para cálculos de distância em metros
 * numa área pequena (alguns km) sem dependência nova.
 */

const METERS_PER_DEGREE_LAT = 111_320

/** Ponto em metros no plano local. */
export interface PlanarPoint {
  x: number
  y: number
}

export interface PlanarBox {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export interface LocalProjection {
  /** Converte `[lon, lat]` (WGS84) em metros no plano local. */
  toPlanar(position: readonly [number, number]): PlanarPoint
  /** Converte metros no plano local de volta em `[lon, lat]`. */
  toLonLat(point: PlanarPoint): [number, number]
}

/** Projeção equirretangular centrada na latitude de referência (erro desprezível em poucos km). */
export function createLocalProjection(referenceLat: number): LocalProjection {
  const metersPerDegreeLon = METERS_PER_DEGREE_LAT * Math.cos((referenceLat * Math.PI) / 180)
  return {
    toPlanar: ([lon, lat]) => ({ x: lon * metersPerDegreeLon, y: lat * METERS_PER_DEGREE_LAT }),
    toLonLat: ({ x, y }) => [x / metersPerDegreeLon, y / METERS_PER_DEGREE_LAT],
  }
}

export function boxOfPoints(points: readonly PlanarPoint[]): PlanarBox {
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const point of points) {
    minX = Math.min(minX, point.x)
    minY = Math.min(minY, point.y)
    maxX = Math.max(maxX, point.x)
    maxY = Math.max(maxY, point.y)
  }
  return { minX, minY, maxX, maxY }
}

export function expandBox(box: PlanarBox, margin: number): PlanarBox {
  return {
    minX: box.minX - margin,
    minY: box.minY - margin,
    maxX: box.maxX + margin,
    maxY: box.maxY + margin,
  }
}

export function boxContains(box: PlanarBox, point: PlanarPoint): boolean {
  return point.x >= box.minX && point.x <= box.maxX && point.y >= box.minY && point.y <= box.maxY
}

/**
 * Índice em grade regular: cada item é registrado em todas as células que o seu retângulo toca;
 * a consulta por ponto devolve só os itens da célula do ponto (candidatos, sem teste exato).
 */
export class SpatialGrid<T> {
  private readonly cells = new Map<string, T[]>()

  constructor(private readonly cellSizeMeters: number) {
    if (!(cellSizeMeters > 0)) {
      throw new Error('cellSizeMeters deve ser positivo')
    }
  }

  insert(box: PlanarBox, item: T): void {
    const minCol = Math.floor(box.minX / this.cellSizeMeters)
    const maxCol = Math.floor(box.maxX / this.cellSizeMeters)
    const minRow = Math.floor(box.minY / this.cellSizeMeters)
    const maxRow = Math.floor(box.maxY / this.cellSizeMeters)
    for (let col = minCol; col <= maxCol; col += 1) {
      for (let row = minRow; row <= maxRow; row += 1) {
        const key = `${col}:${row}`
        const bucket = this.cells.get(key)
        if (bucket) {
          bucket.push(item)
        } else {
          this.cells.set(key, [item])
        }
      }
    }
  }

  /** Itens registrados em qualquer célula tocada pelo retângulo (candidatos, sem repetição). */
  queryBox(box: PlanarBox): T[] {
    const found = new Set<T>()
    const minCol = Math.floor(box.minX / this.cellSizeMeters)
    const maxCol = Math.floor(box.maxX / this.cellSizeMeters)
    const minRow = Math.floor(box.minY / this.cellSizeMeters)
    const maxRow = Math.floor(box.maxY / this.cellSizeMeters)
    for (let col = minCol; col <= maxCol; col += 1) {
      for (let row = minRow; row <= maxRow; row += 1) {
        for (const item of this.cells.get(`${col}:${row}`) ?? []) {
          found.add(item)
        }
      }
    }
    return [...found]
  }

  queryPoint(point: PlanarPoint): readonly T[] {
    const col = Math.floor(point.x / this.cellSizeMeters)
    const row = Math.floor(point.y / this.cellSizeMeters)
    return this.cells.get(`${col}:${row}`) ?? []
  }
}
