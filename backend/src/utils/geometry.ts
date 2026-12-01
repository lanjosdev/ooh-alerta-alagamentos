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
