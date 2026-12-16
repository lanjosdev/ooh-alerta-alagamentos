import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPlayerBwStyle } from '@/features/player/styles/mapStyles'
import { mockPlayerSceneCritical, mockPlayerSceneNormal } from '@/test/fixtures/player'
import { maplibreMockState } from '@/test/mocks/maplibre'
import type { RoadFloodFeature, RoadFloodFeatureCollection } from '@/types/player'
import { FloodGenerativeMap } from './FloodGenerativeMap'

vi.mock('maplibre-gl', async () => {
  const { createMapLibreModuleMock } = await import('@/test/mocks/maplibre')
  return createMapLibreModuleMock()
})

vi.mock('@deck.gl/mapbox', async () => {
  const { createDeckGlMapboxMock } = await import('@/test/mocks/maplibre')
  return createDeckGlMapboxMock()
})

describe('FloodGenerativeMap', () => {
  beforeEach(() => {
    maplibreMockState.reset()
  })

  it('mounts MapboxOverlay interleaved, cleans up with finalize and map.remove on unmount, and renders ODbL attribution', () => {
    const { unmount } = render(
      <FloodGenerativeMap
        camera={mockPlayerSceneCritical.camera}
        roads={mockPlayerSceneCritical.roads}
        severityLevel={3}
        format="portrait"
      />,
    )

    expect(screen.getByTestId('flood-generative-map-canvas')).toBeInTheDocument()
    expect(screen.getByText('© OpenStreetMap • OpenFreeMap')).toBeInTheDocument()
    expect(maplibreMockState.maps).toHaveLength(1)
    expect(maplibreMockState.overlays).toHaveLength(1)

    const map = maplibreMockState.maps[0]
    const overlay = maplibreMockState.overlays[0]

    expect(map.addControl).toHaveBeenCalledWith(overlay)
    expect(map.fitBounds).toHaveBeenCalled()

    const latestProps = maplibreMockState.overlayPropsHistory.at(-1) as {
      layers?: Array<{ id?: string; props?: { beforeId?: string } }>
    }
    expect(Array.isArray(latestProps.layers)).toBe(true)
    // Resposta sem estado por trecho: o confirmado (riskIntensity > 0) vira vermelho com contorno.
    expect(latestProps.layers?.map((layer) => layer.id)).toEqual(['flood-red-casing', 'flood-red'])
    for (const layer of latestProps.layers ?? []) {
      expect(layer.props?.beforeId).toBe('road-name-minor')
    }

    const style = createPlayerBwStyle()
    const layerIds = style.layers.map((layer) => layer.id)
    expect(layerIds).toContain('road-major-casing')
    expect(layerIds).toContain('road-major-fill')
    expect(layerIds).toContain('bridge-major-casing')
    expect(layerIds).toContain('road-name-minor')
    expect(layerIds).toContain('road-name')

    unmount()

    expect(overlay.finalize).toHaveBeenCalledTimes(1)
    expect(map.remove).toHaveBeenCalledTimes(1)
  })

  it('draws per segment state: blue steps, red with casing and a blocked marker (B-27)', () => {
    const [base] = mockPlayerSceneCritical.roads.features
    if (!base) {
      throw new Error('fixture sem trechos')
    }
    const withState = (
      segmentId: string,
      segmentState: RoadFloodFeature['properties']['segmentState'],
    ): RoadFloodFeature => ({
      ...base,
      properties: { ...base.properties, segmentId, segmentState, riskIntensity: 0 },
    })
    const roads: RoadFloodFeatureCollection = {
      type: 'FeatureCollection',
      features: [
        withState('1:0', 'risco_moderado'),
        withState('2:0', 'provavel'),
        withState('3:0', 'confirmado_intransitavel'),
        withState('4:0', 'sem_risco'),
      ],
    }
    const { container } = render(
      <FloodGenerativeMap
        camera={mockPlayerSceneCritical.camera}
        roads={roads}
        severityLevel={2}
        format="portrait"
      />,
    )

    const latestProps = maplibreMockState.overlayPropsHistory.at(-1) as {
      layers?: Array<{ id?: string }>
    }
    expect(latestProps.layers?.map((layer) => layer.id)).toEqual([
      'flood-blue-1',
      'flood-blue-3',
      'flood-red-casing',
      'flood-red',
    ])
    expect(maplibreMockState.markers).toHaveLength(1)
    expect(container.querySelector('.player-flood-marker--blocked')).not.toBeNull()
    expect(screen.getByRole('img', { name: 'Alagamento intransitável' })).toBeInTheDocument()
  })

  it('draws the same segment the same way in ATENÇÃO and CRÍTICO, without animation', () => {
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame')
    const layerIdsAt = (severityLevel: 1 | 3) => {
      maplibreMockState.reset()
      const { unmount } = render(
        <FloodGenerativeMap
          camera={mockPlayerSceneCritical.camera}
          roads={mockPlayerSceneCritical.roads}
          severityLevel={severityLevel}
          format="landscape"
        />,
      )
      const latestProps = maplibreMockState.overlayPropsHistory.at(-1) as {
        layers?: Array<{ id?: string; props?: { data?: unknown } }>
      }
      const snapshot = latestProps.layers?.map((layer) => ({
        id: layer.id,
        data: layer.props?.data,
      }))
      unmount()
      return snapshot
    }

    expect(layerIdsAt(1)).toEqual(layerIdsAt(3))
    expect(rafSpy).not.toHaveBeenCalled()
    rafSpy.mockRestore()
  })

  it('keeps deck.gl layers empty when no segment is drawn (NORMAL)', () => {
    render(
      <FloodGenerativeMap
        camera={mockPlayerSceneNormal.camera}
        roads={mockPlayerSceneNormal.roads}
        severityLevel={0}
        format="landscape"
      />,
    )

    const latestProps = maplibreMockState.overlayPropsHistory.at(-1) as { layers?: unknown[] }
    expect(latestProps.layers).toEqual([])
  })

  it('mounts discrete targetPin marker at center and removes it on unmount', () => {
    const { container, unmount } = render(
      <FloodGenerativeMap
        camera={mockPlayerSceneCritical.camera}
        roads={mockPlayerSceneCritical.roads}
        severityLevel={3}
        format="portrait"
        targetPin={{
          coordinates: mockPlayerSceneCritical.camera.center,
          label: 'VOCÊ ESTÁ AQUI',
        }}
      />,
    )

    // O pin e o marcador do trecho vermelho do fixture.
    expect(maplibreMockState.markers).toHaveLength(2)
    const targetMarker = maplibreMockState.markers[0]
    expect(targetMarker.options?.anchor).toBe('center')
    expect(targetMarker.setLngLat).toHaveBeenCalledWith(mockPlayerSceneCritical.camera.center)

    const root = container.querySelector('.player-target-pin-root')
    expect(root).not.toBeNull()
    expect(root?.querySelector('.player-target-pin__dot')).not.toBeNull()
    expect(screen.getByText('VOCÊ ESTÁ AQUI')).toBeInTheDocument()

    unmount()
    expect(targetMarker.remove).toHaveBeenCalled()
  })
})
