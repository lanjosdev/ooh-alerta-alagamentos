import booleanIntersects from '@turf/boolean-intersects'
import buffer from '@turf/buffer'
import { lineString, multiPolygon, polygon } from '@turf/helpers'
import type { FloodSusceptibilityPolygon } from '../../providers/flood-susceptibility-provider.js'
import type { LocatedFloodingPoint } from '../alerts/alert-types.js'
import type { CuratedRoadSegment } from '../../repositories/ooh-asset-repository.js'
import type { RoadFloodFeature, RoadFloodFeatureCollection } from './player-types.js'

/**
 * Força da mancha do confirmado, fixa pelo grau da ocorrência (docs/11 §4.1): o nível da cena e a
 * força da chuva não mudam o desenho do trecho; intransitável é sempre mais forte que transitável.
 */
export const CONFIRMED_RISK_INTENSITY = {
  transitavel: 0.7,
  intransitavel: 1,
} as const

/**
 * Trecho (ponto preparado, B-32) ou segmento OSM (dados antigos) a casar com as ocorrências.
 * Os campos opcionais da preparação passam direto para as propriedades da feature.
 */
export type RoadSegmentForMatching = CuratedRoadSegment

export interface MatchRoadRiskInput {
  roads: readonly RoadSegmentForMatching[]
  /**
   * Ocorrências localizadas na área da cena (B-18). Só as ativas posicionadas no trecho pintam, e
   * só o trecho delas (`segmentIds`); aproximadas não têm posição e não pintam.
   */
  locatedPoints: readonly LocatedFloodingPoint[]
  geoSampaZones: readonly FloodSusceptibilityPolygon[]
  /**
   * Inclui na saída só os trechos do quadro fixo, do corredor alvo ou com mancha (padrão `true`).
   * Os trechos só da margem de 500 m ficam na preparação, para a proximidade e os indicadores.
   */
  onlyVisibleSegments?: boolean
}

function toTurfZoneFeature(zone: FloodSusceptibilityPolygon) {
  try {
    if (zone.geometry.type === 'Polygon') {
      return polygon(zone.geometry.coordinates)
    }
    return multiPolygon(zone.geometry.coordinates)
  } catch {
    return null
  }
}

function isRoadInGeoSampaZone(
  coordinates: Array<[number, number]>,
  zoneFeatures: ReadonlyArray<ReturnType<typeof polygon> | ReturnType<typeof multiPolygon>>,
): boolean {
  if (coordinates.length < 2 || zoneFeatures.length === 0) {
    return false
  }

  try {
    const roadLine = lineString(coordinates)
    const buffered = buffer(roadLine, 0.02, { units: 'kilometers' })
    if (!buffered) {
      return false
    }

    return zoneFeatures.some((zoneFeature) => booleanIntersects(buffered, zoneFeature))
  } catch {
    return false
  }
}

/**
 * Intensidade da mancha de água de um trecho (B-07, DEC-12): só existe com ocorrência ativa
 * posicionada nele, e a força vem só do grau da ocorrência (`CONFIRMED_RISK_INTENSITY`).
 */
export function calculateRiskIntensity(params: { matchedCge: boolean; matchedCgeImpassable: boolean }): number {
  if (!params.matchedCge) {
    return 0
  }
  return params.matchedCgeImpassable
    ? CONFIRMED_RISK_INTENSITY.intransitavel
    : CONFIRMED_RISK_INTENSITY.transitavel
}

/** Trechos com ocorrência ativa posicionada: `true` se alguma delas é intransitável. */
function collectFloodedSegments(points: readonly LocatedFloodingPoint[]): Map<string, boolean> {
  const segments = new Map<string, boolean>()
  for (const point of points) {
    // O que é só técnico (DEC-11) não pinta: a mancha acompanha as ocorrências que contam na cena.
    if (!point.active || point.location.quality !== 'trecho' || point.location.effect === 'tecnica') {
      continue
    }
    for (const segmentId of point.location.segmentIds) {
      segments.set(segmentId, (segments.get(segmentId) ?? false) || !point.passable)
    }
  }
  return segments
}

export function matchRoadRisk(input: MatchRoadRiskInput): RoadFloodFeatureCollection {
  const floodedSegments = collectFloodedSegments(input.locatedPoints)

  const zoneFeatures = input.geoSampaZones
    .map(toTurfZoneFeature)
    .filter(
      (feature): feature is NonNullable<ReturnType<typeof toTurfZoneFeature>> => feature !== null,
    )

  const features: RoadFloodFeature[] = input.roads
    .filter((road) => road.coordinates.length >= 2)
    .map((road) => {
      // Só o trecho onde a ocorrência está acende, em qualquer lugar visível da área (a posição é
      // real, D11); vias sem `segmentId` (consulta rápida) não têm como receber mancha.
      const flooded = road.segmentId !== undefined ? floodedSegments.get(road.segmentId) : undefined
      const matchedCge = flooded !== undefined
      const matchedCgeImpassable = flooded === true

      // Ponto preparado: a suscetibilidade graduada do trecho (B-21); dados antigos: interseção ao vivo.
      const inGeoSampaZone =
        road.susceptibility !== undefined
          ? road.susceptibility !== null
          : isRoadInGeoSampaZone(road.coordinates, zoneFeatures)
      const riskIntensity = calculateRiskIntensity({ matchedCge, matchedCgeImpassable })

      return {
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: road.coordinates,
        },
        properties: {
          osmId: road.osmId,
          streetName: road.streetName,
          highway: road.highway,
          isPrimaryCorridor: road.isPrimaryCorridor,
          matchedCge,
          matchedCgeImpassable,
          inGeoSampaZone,
          riskIntensity,
          ...(road.segmentId !== undefined ? { segmentId: road.segmentId } : {}),
          ...(road.role !== undefined ? { role: road.role } : {}),
          ...(road.distanceMeters !== undefined ? { distanceMeters: road.distanceMeters } : {}),
          ...(road.inFrame !== undefined ? { inFrame: road.inFrame } : {}),
          ...(road.susceptibility !== undefined ? { susceptibility: road.susceptibility } : {}),
        },
      } satisfies RoadFloodFeature
    })
    .filter(
      (feature) =>
        input.onlyVisibleSegments === false ||
        feature.properties.inFrame !== false ||
        feature.properties.role === 'alvo' ||
        feature.properties.riskIntensity > 0 ||
        (feature.properties.susceptibility ?? null) !== null,
    )

  return {
    type: 'FeatureCollection',
    features,
  }
}
