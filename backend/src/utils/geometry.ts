/** Metros por grau de latitude (aproximação usada na projeção local equirretangular). */
export const METERS_PER_DEGREE_LAT = 111_320

/** Coordenada `[lon, lat]` (ordem GeoJSON). */
export type LonLat = readonly [number, number]

/** Projeta `point` em metros num plano local centrado em `(lat, lon)` (equirretangular). */
function toLocalMeters(lat: number, lon: number, point: LonLat): [number, number] {
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180))
  return [(point[0] - lon) * METERS_PER_DEGREE_LAT * cosLat, (point[1] - lat) * METERS_PER_DEGREE_LAT]
}

/**
 * Distância (m) de `(lat, lon)` até o segmento `start`→`end`, numa projeção local equirretangular.
 * Precisa o bastante nas escalas de uma cena (centenas de metros).
 */
export function pointToSegmentDistanceMeters(
  lat: number,
  lon: number,
  start: LonLat,
  end: LonLat,
): number {
  const [ax, ay] = toLocalMeters(lat, lon, start)
  const [bx, by] = toLocalMeters(lat, lon, end)

  const dx = bx - ax
  const dy = by - ay
  const lenSq = dx * dx + dy * dy

  if (lenSq === 0) {
    return Math.hypot(ax, ay)
  }

  const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq))
  return Math.hypot(ax + t * dx, ay + t * dy)
}

/**
 * Distância (m) de `(lat, lon)` até a linha `coordinates` (menor distância a qualquer trecho, não ao
 * vértice mais próximo). Linha com um só ponto vira distância ao ponto; linha vazia, `Infinity`.
 */
export function pointToLineDistanceMeters(
  lat: number,
  lon: number,
  coordinates: readonly LonLat[],
): number {
  if (coordinates.length === 0) {
    return Number.POSITIVE_INFINITY
  }
  if (coordinates.length === 1) {
    return Math.hypot(...toLocalMeters(lat, lon, coordinates[0]))
  }

  let min = Number.POSITIVE_INFINITY
  for (let i = 0; i < coordinates.length - 1; i++) {
    const distance = pointToSegmentDistanceMeters(lat, lon, coordinates[i], coordinates[i + 1])
    if (distance < min) {
      min = distance
    }
  }
  return min
}

/** Ponto em metros num plano local (x para leste ou para a direita da tela, y para cima). */
export interface PlanarXY {
  x: number
  y: number
}

/** Retângulo alinhado aos eixos do plano local, em metros. */
export interface PlanarRect {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

/**
 * Recorta uma polilinha num retângulo (Liang–Barsky por segmento). Devolve as partes contínuas
 * dentro do retângulo, já cortadas na borda: uma via que sai e volta ao retângulo vira várias
 * partes. Partes degeneradas (um só ponto) são descartadas.
 */
export function clipPolylineToRect(points: readonly PlanarXY[], rect: PlanarRect): PlanarXY[][] {
  const parts: PlanarXY[][] = []
  let current: PlanarXY[] = []

  const closeCurrent = () => {
    if (current.length >= 2) {
      parts.push(current)
    }
    current = []
  }

  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]
    const b = points[i + 1]
    if (!a || !b) {
      continue
    }
    const dx = b.x - a.x
    const dy = b.y - a.y
    let t0 = 0
    let t1 = 1
    let visible = true
    const checks: Array<[number, number]> = [
      [-dx, a.x - rect.minX],
      [dx, rect.maxX - a.x],
      [-dy, a.y - rect.minY],
      [dy, rect.maxY - a.y],
    ]
    for (const [p, q] of checks) {
      if (p === 0) {
        if (q < 0) {
          visible = false
          break
        }
        continue
      }
      const r = q / p
      if (p < 0) {
        if (r > t1) {
          visible = false
          break
        }
        t0 = Math.max(t0, r)
      } else {
        if (r < t0) {
          visible = false
          break
        }
        t1 = Math.min(t1, r)
      }
    }

    if (!visible) {
      closeCurrent()
      continue
    }

    const start = { x: a.x + t0 * dx, y: a.y + t0 * dy }
    const end = { x: a.x + t1 * dx, y: a.y + t1 * dy }
    const last = current[current.length - 1]
    if (!last || t0 > 0 || Math.hypot(last.x - start.x, last.y - start.y) > 1e-9) {
      closeCurrent()
      current.push(start)
    }
    current.push(end)
    if (t1 < 1) {
      closeCurrent()
    }
  }

  closeCurrent()
  return parts
}

/** Comprimento (m) de uma polilinha no plano local. */
export function polylineLengthMeters(points: readonly PlanarXY[]): number {
  let total = 0
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]
    const b = points[i]
    if (a && b) {
      total += Math.hypot(b.x - a.x, b.y - a.y)
    }
  }
  return total
}

/** Ponto mais próximo de `point` sobre a polilinha, com a distância (plano local, metros). */
export function closestPointOnPolyline(
  point: PlanarXY,
  line: readonly PlanarXY[],
): { distance: number; point: PlanarXY } | null {
  let best: { distance: number; point: PlanarXY } | null = null
  for (let i = 1; i < line.length; i += 1) {
    const a = line[i - 1]
    const b = line[i]
    if (!a || !b) {
      continue
    }
    const candidate = closestPointOnSegment(point, a, b)
    if (!best || candidate.distance < best.distance) {
      best = candidate
    }
  }
  if (!best && line.length === 1 && line[0]) {
    const only = line[0]
    best = { distance: Math.hypot(point.x - only.x, point.y - only.y), point: { ...only } }
  }
  return best
}

function closestPointOnSegment(
  point: PlanarXY,
  a: PlanarXY,
  b: PlanarXY,
): { distance: number; point: PlanarXY } {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lengthSq = dx * dx + dy * dy
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq))
  const closest = { x: a.x + t * dx, y: a.y + t * dy }
  return { distance: Math.hypot(point.x - closest.x, point.y - closest.y), point: closest }
}

function segmentIntersection(a: PlanarXY, b: PlanarXY, c: PlanarXY, d: PlanarXY): PlanarXY | null {
  const rx = b.x - a.x
  const ry = b.y - a.y
  const sx = d.x - c.x
  const sy = d.y - c.y
  const denominator = rx * sy - ry * sx
  if (denominator === 0) {
    return null
  }
  const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / denominator
  const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / denominator
  if (t < 0 || t > 1 || u < 0 || u > 1) {
    return null
  }
  return { x: a.x + t * rx, y: a.y + t * ry }
}

/**
 * Menor distância entre duas polilinhas e o ponto que as aproxima: o cruzamento, quando elas se
 * cortam (distância 0), ou o ponto médio entre os dois pontos mais próximos.
 */
export function closestApproachBetweenPolylines(
  first: readonly PlanarXY[],
  second: readonly PlanarXY[],
): { distance: number; point: PlanarXY } | null {
  let best: { distance: number; point: PlanarXY } | null = null
  for (let i = 1; i < first.length; i += 1) {
    const a = first[i - 1]
    const b = first[i]
    if (!a || !b) {
      continue
    }
    for (let j = 1; j < second.length; j += 1) {
      const c = second[j - 1]
      const d = second[j]
      if (!c || !d) {
        continue
      }
      const crossing = segmentIntersection(a, b, c, d)
      if (crossing) {
        return { distance: 0, point: crossing }
      }
      const pairs: Array<[PlanarXY, PlanarXY, PlanarXY]> = [
        [a, c, d],
        [b, c, d],
        [c, a, b],
        [d, a, b],
      ]
      for (const [from, start, end] of pairs) {
        const closest = closestPointOnSegment(from, start, end)
        if (!best || closest.distance < best.distance) {
          best = {
            distance: closest.distance,
            point: { x: (from.x + closest.point.x) / 2, y: (from.y + closest.point.y) / 2 },
          }
        }
      }
    }
  }
  return best
}

/**
 * Divide uma polilinha em `n` partes de comprimento igual, com `n = ceil(comprimento / maxLength)`
 * (cada parte fica entre `maxLength / 2` e `maxLength`, salvo linhas curtas, que ficam inteiras).
 */
export function splitPolylineEvenly(points: readonly PlanarXY[], maxLength: number): PlanarXY[][] {
  const total = polylineLengthMeters(points)
  const count = Math.max(1, Math.ceil(total / maxLength - 1e-9))
  if (count === 1 || total === 0) {
    return [points.map((point) => ({ ...point }))]
  }

  const pieceLength = total / count
  const pieces: PlanarXY[][] = []
  let current: PlanarXY[] = []
  const first = points[0]
  if (first) {
    current.push({ ...first })
  }
  let walked = 0
  let nextCut = pieceLength

  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]
    const b = points[i]
    if (!a || !b) {
      continue
    }
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    while (pieces.length < count - 1 && walked + length >= nextCut - 1e-9 && length > 0) {
      const t = (nextCut - walked) / length
      const cut = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }
      current.push(cut)
      pieces.push(current)
      current = [{ ...cut }]
      nextCut += pieceLength
    }
    walked += length
    const last = current[current.length - 1]
    if (!last || Math.hypot(last.x - b.x, last.y - b.y) > 1e-9) {
      current.push({ ...b })
    }
  }

  if (current.length >= 2) {
    pieces.push(current)
  }
  return pieces
}
