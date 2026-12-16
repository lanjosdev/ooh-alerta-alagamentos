import { PathLayer } from '@deck.gl/layers'
import { MapboxOverlay } from '@deck.gl/mapbox'
import { Map as MapLibreMap, Marker } from 'maplibre-gl'
import { useEffect, useMemo, useRef } from 'react'
import {
  createPlayerBwStyle,
  RED_CASING_COLOR,
  RED_CASING_EXTRA_METERS,
  type RgbaColor,
} from '@/features/player/styles/mapStyles'
import {
  buildFloodMarkers,
  buildSegmentVisuals,
  type FloodMarker,
  type SegmentVisual,
} from '@/features/player/utils/segmentVisual'
import { cn } from '@/lib/utils'
import type { LocatedFloodingPoint, SeverityLevel } from '@/types/alerts'
import type { PlayerCamera, PlayerFormat, RoadFloodFeatureCollection } from '@/types/player'

/** Um traço desenhado: cada trecho baixo de um trecho vira um traço. */
interface FloodStroke {
  path: Array<[number, number]>
  color: RgbaColor
  widthMeters: number
}

/** `beforeId` do modo `interleaved` do `@deck.gl/mapbox`: a mancha fica sob os nomes das vias. */
interface InterleavedLayerProps {
  beforeId?: string
}

const FLOOD_LAYER_BEFORE_ID = 'road-name-minor'

function toStrokes(visuals: readonly SegmentVisual[]): FloodStroke[] {
  return visuals.flatMap((visual) =>
    visual.paths.map((path) => ({
      path,
      color: visual.color,
      widthMeters: visual.widthMeters,
    })),
  )
}

function strokeLayer(
  id: string,
  strokes: FloodStroke[],
  minWidthPixels: number,
  override?: { color: RgbaColor; extraMeters: number },
): PathLayer<FloodStroke, InterleavedLayerProps> {
  return new PathLayer<FloodStroke, InterleavedLayerProps>({
    id,
    beforeId: FLOOD_LAYER_BEFORE_ID,
    data: strokes,
    getPath: (stroke) => stroke.path,
    getColor: (stroke) => override?.color ?? stroke.color,
    getWidth: (stroke) => stroke.widthMeters + (override?.extraMeters ?? 0),
    widthUnits: 'meters',
    widthMinPixels: minWidthPixels + (override ? 2 : 0),
    jointRounded: true,
    capRounded: true,
    antialiasing: true,
    pickable: false,
  })
}

/**
 * Camadas estáticas por trecho (B-27, DEC-15): azul por degrau, depois o vermelho com contorno claro.
 * Nada anima e nada depende do nível da cena.
 */
function buildFloodLayers(
  visuals: readonly SegmentVisual[],
): PathLayer<FloodStroke, InterleavedLayerProps>[] {
  const layers: PathLayer<FloodStroke, InterleavedLayerProps>[] = []
  for (const step of [1, 2, 3] as const) {
    const blue = visuals.filter((visual) => visual.kind === 'azul' && visual.step === step)
    if (blue.length > 0) {
      layers.push(strokeLayer(`flood-blue-${step}`, toStrokes(blue), blue[0]?.minWidthPixels ?? 0))
    }
  }
  const red = visuals.filter((visual) => visual.kind === 'vermelho')
  if (red.length > 0) {
    const strokes = toStrokes(red)
    const minWidthPixels = Math.min(...red.map((visual) => visual.minWidthPixels))
    layers.push(
      strokeLayer('flood-red-casing', strokes, minWidthPixels, {
        color: RED_CASING_COLOR,
        extraMeters: RED_CASING_EXTRA_METERS,
      }),
      strokeLayer('flood-red', strokes, minWidthPixels),
    )
  }
  return layers
}

function buildFloodMarkerElement(marker: FloodMarker): HTMLDivElement {
  const root = document.createElement('div')
  root.className = cn('player-flood-marker', marker.blocked && 'player-flood-marker--blocked')
  root.setAttribute('role', 'img')
  root.setAttribute('aria-label', marker.blocked ? 'Alagamento intransitável' : 'Alagamento')
  if (marker.blocked) {
    const bar = document.createElement('span')
    bar.className = 'player-flood-marker__bar'
    bar.setAttribute('aria-hidden', 'true')
    root.appendChild(bar)
  }
  return root
}

export interface PlayerTargetPin {
  coordinates: [number, number]
  label: string
}

export interface FloodGenerativeMapProps {
  camera: PlayerCamera
  roads: RoadFloodFeatureCollection
  /** Só para inspeção (`data-severity-level`): o desenho depende do trecho, não da cena. */
  severityLevel: SeverityLevel
  format: PlayerFormat
  /** Ocorrências localizadas (PR 5A): posição do marcador no trecho vermelho. */
  occurrences?: readonly LocatedFloodingPoint[]
  targetPin?: PlayerTargetPin
  className?: string
}

function buildPlayerTargetPinElement(label: string): HTMLDivElement {
  const root = document.createElement('div')
  root.className = 'player-target-pin-root'
  root.setAttribute('role', 'img')
  root.setAttribute('aria-label', label)

  const pin = document.createElement('div')
  pin.className = 'player-target-pin'

  const dot = document.createElement('span')
  dot.className = 'player-target-pin__dot'
  dot.setAttribute('aria-hidden', 'true')

  const badge = document.createElement('span')
  badge.className = 'player-target-pin__label'
  badge.textContent = label

  pin.appendChild(dot)
  pin.appendChild(badge)
  root.appendChild(pin)

  return root
}

export function FloodGenerativeMap({
  camera,
  roads,
  severityLevel,
  format,
  occurrences,
  targetPin,
  className,
}: FloodGenerativeMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const overlayRef = useRef<MapboxOverlay | null>(null)
  const targetMarkerRef = useRef<Marker | null>(null)
  const floodMarkersRef = useRef<Marker[]>([])

  const targetLon = targetPin?.coordinates[0]
  const targetLat = targetPin?.coordinates[1]
  const targetLabel = targetPin?.label

  const visuals = useMemo(() => buildSegmentVisuals(roads.features), [roads.features])
  const floodMarkers = useMemo(
    () => buildFloodMarkers(visuals, occurrences),
    [visuals, occurrences],
  )

  useEffect(() => {
    const container = containerRef.current
    if (!container) {
      return
    }

    const map = new MapLibreMap({
      container,
      style: createPlayerBwStyle(),
      center: camera.center,
      zoom: camera.zoom,
      bearing: camera.bearing,
      interactive: false,
      attributionControl: false,
    })

    const overlay = new MapboxOverlay({
      interleaved: true,
      layers: [],
    })

    map.addControl(overlay)
    mapRef.current = map
    overlayRef.current = overlay

    const resizeObserver = new ResizeObserver(() => {
      map.resize()
    })
    resizeObserver.observe(container)

    return () => {
      resizeObserver.disconnect()
      targetMarkerRef.current?.remove()
      targetMarkerRef.current = null
      for (const marker of floodMarkersRef.current) {
        marker.remove()
      }
      floodMarkersRef.current = []
      try {
        map.removeControl(overlay)
      } catch {
        // Ignora erro caso o controle ainda não tenha sido anexado ao estilo
      }
      overlay.finalize()
      map.remove()
      overlayRef.current = null
      mapRef.current = null
    }
    // Inicialização única do contexto WebGL; câmera e camadas são atualizadas nos efeitos abaixo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) {
      return
    }

    targetMarkerRef.current?.remove()
    targetMarkerRef.current = null

    if (targetLon !== undefined && targetLat !== undefined && targetLabel) {
      targetMarkerRef.current = new Marker({
        element: buildPlayerTargetPinElement(targetLabel),
        anchor: 'center',
      })
        .setLngLat([targetLon, targetLat])
        .addTo(map)
    }
  }, [targetLat, targetLabel, targetLon])

  useEffect(() => {
    const map = mapRef.current
    if (!map) {
      return
    }

    const padding =
      format === 'portrait'
        ? { top: 28, bottom: 72, left: 24, right: 24 }
        : { top: 28, bottom: 64, left: 28, right: 32 }

    map.fitBounds(camera.bounds, {
      padding,
      bearing: camera.bearing,
      maxZoom: Math.max(camera.zoom, 16),
      duration: 450,
    })
  }, [camera, format])

  useEffect(() => {
    const overlay = overlayRef.current
    if (!overlay) {
      return
    }
    overlay.setProps({ layers: buildFloodLayers(visuals) })
  }, [visuals])

  useEffect(() => {
    const map = mapRef.current
    if (!map) {
      return
    }

    floodMarkersRef.current = floodMarkers.map((floodMarker) =>
      new Marker({ element: buildFloodMarkerElement(floodMarker), anchor: 'center' })
        .setLngLat(floodMarker.position)
        .addTo(map),
    )

    return () => {
      for (const marker of floodMarkersRef.current) {
        marker.remove()
      }
      floodMarkersRef.current = []
    }
  }, [floodMarkers])

  return (
    <div
      className={cn('relative h-full w-full overflow-hidden bg-player-paper', className)}
      data-severity-level={severityLevel}
    >
      <div ref={containerRef} className="h-full w-full" data-testid="flood-generative-map-canvas" />
      <div className="pointer-events-none absolute bottom-2 left-2 z-10 rounded bg-player-telemetry-bg px-1.5 py-0.5 text-[10px] font-medium text-player-ink-muted shadow-xs">
        © OpenStreetMap • OpenFreeMap
      </div>
    </div>
  )
}
