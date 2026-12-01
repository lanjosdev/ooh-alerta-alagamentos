/** Resultado da leitura de coordenadas digitadas ou coladas na busca (B-38). */
export type CoordinatesInputResult =
  | { kind: 'coordinates'; lat: number; lon: number }
  | { kind: 'invalid'; message: string }
  | { kind: 'text' }

const COORDINATES_PATTERN = /^\s*(-?\d{1,3}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/

/**
 * Reconhece "lat, lon" (ponto como separador decimal; vírgula, ponto e vírgula ou espaço entre os
 * dois números), como copiado do Google Maps. Texto que não parece coordenada segue para a busca de
 * endereço; coordenada fora da faixa vira erro.
 */
export function parseCoordinatesInput(raw: string): CoordinatesInputResult {
  const match = COORDINATES_PATTERN.exec(raw)
  if (!match) {
    return { kind: 'text' }
  }
  const lat = Number(match[1])
  const lon = Number(match[2])
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return {
      kind: 'invalid',
      message:
        'Coordenadas fora da faixa: use latitude entre -90 e 90 e longitude entre -180 e 180.',
    }
  }
  return { kind: 'coordinates', lat, lon }
}

/** Texto "lat, lon" com 6 casas, para os campos de edição. */
export function formatCoordinates(lat: number, lon: number): string {
  return `${lat.toFixed(6)}, ${lon.toFixed(6)}`
}
