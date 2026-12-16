import type { StyleSpecification } from 'maplibre-gl'
import type { CSSProperties } from 'react'
import { sanitizeAccentHex } from '@/features/player/utils/playerUrlState'

export const EXPLORER_MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/positron'

export type RgbaColor = [number, number, number, number]

/**
 * Desenho por trecho (B-27, DEC-15): dois eixos, sem animação e sem depender do nível da cena.
 * - Azul (risco e provável) graduado em 3 degraus de opacidade, largura e tom, só no trecho baixo
 *   (`lowStretches`; sem recorte, o trecho inteiro, de até 250 m).
 * - Vermelho só no confirmado, mais largo que o azul; o intransitável mais largo ainda, com bloqueio.
 * Valores iniciais, a validar em quadro real (DEC-13). Se o degrau 1 sumir na tela, subir o piso
 * `BLUE_OPACITY_FLOOR` (30–35%) e o degrau 2 junto (60–65%).
 */
export const BLUE_OPACITY_FLOOR = 0.25

export const BLUE_STEP_COLORS: Readonly<Record<1 | 2 | 3, RgbaColor>> = {
  1: [59, 130, 246, Math.round(255 * BLUE_OPACITY_FLOOR)],
  2: [37, 99, 235, Math.round(255 * 0.58)],
  3: [29, 78, 216, Math.round(255 * 0.96)],
}

export const BLUE_STEP_WIDTH_METERS: Readonly<Record<1 | 2 | 3, number>> = {
  1: 10,
  2: 12,
  3: 14,
}

export const BLUE_MIN_WIDTH_PIXELS = 3

export const RED_CONFIRMED_COLOR: RgbaColor = [220, 38, 38, 240]
/** Contorno claro do vermelho, para separar do azul e do traço cinza das vias. */
export const RED_CASING_COLOR: RgbaColor = [255, 255, 255, 230]
export const RED_CASING_EXTRA_METERS = 6

export const RED_WIDTH_METERS: Readonly<Record<'transitavel' | 'intransitavel', number>> = {
  transitavel: 18,
  intransitavel: 24,
}

export const RED_MIN_WIDTH_PIXELS: Readonly<Record<'transitavel' | 'intransitavel', number>> = {
  transitavel: 5,
  intransitavel: 7,
}

export const PLAYER_ACCENT_PRESETS: ReadonlyArray<{ label: string; hex: string }> = [
  { label: 'Azul OOH', hex: '0057FF' },
  { label: 'Ciano Água', hex: '0284C7' },
  { label: 'Grafite Urbano', hex: '18181B' },
  { label: 'Âmbar Alerta', hex: 'D97706' },
  { label: 'Carmim Crítico', hex: 'DC2626' },
]

export function buildPlayerAccentCssVars(accentHex: string): CSSProperties {
  const safeHex = sanitizeAccentHex(accentHex)
  return {
    '--player-accent': `#${safeHex}`,
    '--player-accent-soft': `color-mix(in oklch, #${safeHex} 14%, transparent)`,
  } as CSSProperties
}

export function createPlayerBwStyle(): StyleSpecification {
  return {
    version: 8,
    name: 'OOH Editorial Traço P&B Minimalista',
    sources: {
      openmaptiles: {
        type: 'vector',
        url: 'https://tiles.openfreemap.org/planet',
      },
    },
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    layers: [
      {
        id: 'background',
        type: 'background',
        paint: {
          'background-color': '#FFFFFF',
        },
      },
      {
        id: 'park',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'park',
        paint: {
          'fill-color': '#F8F9FA',
          'fill-opacity': 0.65,
        },
      },
      {
        id: 'water',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'water',
        paint: {
          'fill-color': '#F3F4F6',
        },
      },
      {
        id: 'water-outline',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'water',
        paint: {
          'line-color': '#CBD5E1',
          'line-width': 0.8,
        },
      },
      {
        id: 'waterway',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'waterway',
        paint: {
          'line-color': '#CBD5E1',
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.6, 16, 1.4],
        },
      },
      {
        id: 'road-minor',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: [
          'all',
          ['==', '$type', 'LineString'],
          ['in', 'class', 'minor', 'service', 'track', 'path'],
        ],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#8E929B',
          'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.55, 16, 1.05],
        },
      },
      {
        id: 'road-tertiary-casing',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: [
          'all',
          ['==', '$type', 'LineString'],
          ['==', 'class', 'tertiary'],
          ['!=', 'brunnel', 'bridge'],
        ],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#52525B',
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.6, 16, 4.2],
        },
      },
      {
        id: 'road-secondary-casing',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: [
          'all',
          ['==', '$type', 'LineString'],
          ['in', 'class', 'secondary', 'primary'],
          ['!=', 'brunnel', 'bridge'],
        ],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#3F3F46',
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2.2, 16, 6.4],
        },
      },
      {
        id: 'road-major-casing',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: [
          'all',
          ['==', '$type', 'LineString'],
          ['in', 'class', 'trunk', 'motorway'],
          ['!=', 'brunnel', 'bridge'],
        ],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#1F2937',
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2.8, 16, 8.6],
        },
      },
      {
        id: 'road-tertiary-fill',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: [
          'all',
          ['==', '$type', 'LineString'],
          ['==', 'class', 'tertiary'],
          ['!=', 'brunnel', 'bridge'],
        ],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#FFFFFF',
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.5, 16, 2.6],
        },
      },
      {
        id: 'road-secondary-fill',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: [
          'all',
          ['==', '$type', 'LineString'],
          ['in', 'class', 'secondary', 'primary'],
          ['!=', 'brunnel', 'bridge'],
        ],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#FFFFFF',
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.9, 16, 4.6],
        },
      },
      {
        id: 'road-major-fill',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: [
          'all',
          ['==', '$type', 'LineString'],
          ['in', 'class', 'trunk', 'motorway'],
          ['!=', 'brunnel', 'bridge'],
        ],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#FFFFFF',
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.3, 16, 6.6],
        },
      },
      {
        id: 'bridge-secondary-casing',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: [
          'all',
          ['==', '$type', 'LineString'],
          ['in', 'class', 'tertiary', 'secondary', 'primary'],
          ['==', 'brunnel', 'bridge'],
        ],
        layout: {
          'line-cap': 'butt',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#3F3F46',
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2.2, 16, 6.4],
        },
      },
      {
        id: 'bridge-major-casing',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: [
          'all',
          ['==', '$type', 'LineString'],
          ['in', 'class', 'trunk', 'motorway'],
          ['==', 'brunnel', 'bridge'],
        ],
        layout: {
          'line-cap': 'butt',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#1F2937',
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2.8, 16, 8.6],
        },
      },
      {
        id: 'bridge-secondary-fill',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: [
          'all',
          ['==', '$type', 'LineString'],
          ['in', 'class', 'tertiary', 'secondary', 'primary'],
          ['==', 'brunnel', 'bridge'],
        ],
        layout: {
          'line-cap': 'butt',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#FFFFFF',
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.9, 16, 4.6],
        },
      },
      {
        id: 'bridge-major-fill',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: [
          'all',
          ['==', '$type', 'LineString'],
          ['in', 'class', 'trunk', 'motorway'],
          ['==', 'brunnel', 'bridge'],
        ],
        layout: {
          'line-cap': 'butt',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#FFFFFF',
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.3, 16, 6.6],
        },
      },
      {
        id: 'water-name',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'water_name',
        minzoom: 12,
        layout: {
          'text-field': ['coalesce', ['get', 'name:pt'], ['get', 'name']],
          'text-font': ['Noto Sans Regular'],
          'text-size': 11,
        },
        paint: {
          'text-color': '#6B7280',
          'text-halo-color': '#FFFFFF',
          'text-halo-width': 1.5,
        },
      },
      {
        id: 'road-name-minor',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'transportation_name',
        minzoom: 14,
        filter: ['in', 'class', 'tertiary', 'minor'],
        layout: {
          'symbol-placement': 'line',
          'text-field': ['coalesce', ['get', 'name:pt'], ['get', 'name']],
          'text-font': ['Noto Sans Regular'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 14, 9.5, 16, 11],
          'text-max-angle': 30,
        },
        paint: {
          'text-color': '#3F3F46',
          'text-halo-color': '#FFFFFF',
          'text-halo-width': 1.5,
        },
      },
      {
        id: 'road-name',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'transportation_name',
        minzoom: 12.5,
        filter: ['in', 'class', 'motorway', 'trunk', 'primary', 'secondary'],
        layout: {
          'symbol-placement': 'line',
          'text-field': ['coalesce', ['get', 'name:pt'], ['get', 'name']],
          'text-font': ['Noto Sans Regular'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 12.5, 10, 16, 12],
          'text-max-angle': 30,
        },
        paint: {
          'text-color': '#18181B',
          'text-halo-color': '#FFFFFF',
          'text-halo-width': 1.8,
        },
      },
    ],
  }
}
