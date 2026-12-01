import booleanIntersects from '@turf/boolean-intersects'
import buffer from '@turf/buffer'
import { lineString, multiPolygon, polygon } from '@turf/helpers'
import type { FloodingPoint } from '../../providers/flooding-monitor-provider.js'
import type { FloodSusceptibilityPolygon } from '../../providers/flood-susceptibility-provider.js'
import type { SeverityLevel } from '../alerts/alert-types.js'
import { expandStreetAliases } from '../../utils/street-aliases.js'
import { normalizeStreetName, streetsMatch } from '../../utils/street-name.js'
import type { CuratedRoadSegment } from '../../repositories/ooh-asset-repository.js'
import { isWithinProximityRadius } from '../points/proximity-street-names.js'
import type { RoadFloodFeature, RoadFloodFeatureCollection } from './player-types.js'

const SEVERITY_BASE_INTENSITY: Record<SeverityLevel, number> = {
  0: 0,
  1: 0.3,
  2: 0.55,
  3: 0.8,
}

/**
 * Trecho (ponto preparado, B-32) ou segmento OSM (dados antigos) a casar com as ocorrências.
 * Os campos opcionais da preparação passam direto para as propriedades da feature.
 */
export type RoadSegmentForMatching = CuratedRoadSegment

export interface MatchRoadRiskInput {
  roads: readonly RoadSegmentForMatching[]
  floodingPoints: readonly FloodingPoint[]
  geoSampaZones: readonly FloodSusceptibilityPolygon[]
  severityLevel: SeverityLevel
  corridorAliases?: readonly string[]
  /**
   * Inclui na saída só os trechos do quadro fixo, do corredor alvo ou com mancha (padrão `true`).
   * Os trechos só da margem de 500 m ficam na preparação, para a proximidade e os indicadores.
   */
  onlyVisibleSegments?: boolean
  /** Raio de proximidade (padrão: o provisório da etapa 2). */
  proximityRadiusMeters?: number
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

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/**
 * Intensidade da mancha de água de uma via (B-07, DEC-12): só existe com **evidência local**, ou
 * seja, ocorrência próxima ativa casada com a via. Corredor principal e mancha GeoSampa sem
 * evidência não geram mancha; o risco desenhado como contorno ou hachura fica para o B-27.
 */
export function calculateRiskIntensity(params: {
  severityLevel: SeverityLevel
  matchedCge: boolean
  matchedCgeImpassable: boolean
}): number {
  const { severityLevel, matchedCge, matchedCgeImpassable } = params

  if (severityLevel === 0 || !matchedCge) {
    return 0
  }

  const base = SEVERITY_BASE_INTENSITY[severityLevel]
  const bonus = 0.25 + (matchedCgeImpassable ? 0.15 : 0)

  return Math.round(clamp(base + bonus, 0, 1) * 100) / 100
}

export function matchRoadRisk(input: MatchRoadRiskInput): RoadFloodFeatureCollection {
  const activeCgePoints = input.floodingPoints
    .filter((point) => point.active)
    .map((point) => ({
      normalizedStreet: normalizeStreetName(point.street),
      impassable: !point.passable,
    }))

  const normalizedAliases = (input.corridorAliases ?? [])
    .map(normalizeStreetName)
    .filter((alias) => alias.length > 0)

  const zoneFeatures = input.geoSampaZones
    .map(toTurfZoneFeature)
    .filter(
      (feature): feature is NonNullable<ReturnType<typeof toTurfZoneFeature>> => feature !== null,
    )

  const features: RoadFloodFeature[] = input.roads
    .filter((road) => road.coordinates.length >= 2)
    .map((road) => {
      // Mesma expansão da tabela global usada no nível da cena (`collectSceneStreetNames`), para
      // que toda ocorrência que eleva a cena também acenda a via que ela casou. Os `aliases` do
      // ponto curado seguem valendo só para a via alvo.
      const expandedRoadStreets = expandStreetAliases(road.streetName)
      const candidatesForRoad = road.isPrimaryCorridor
        ? [...expandedRoadStreets, ...normalizedAliases]
        : expandedRoadStreets

      let matchedCge = false
      let matchedCgeImpassable = false

      // Só trechos a até o raio do ponto acendem (alvo ou vizinho): sem a posição da ocorrência,
      // uma ocorrência casada pelo nome não pinta a via inteira até a borda do quadro (D11).
      for (const cgePoint of isWithinProximityRadius(road, input.proximityRadiusMeters)
        ? activeCgePoints
        : []) {
        if (candidatesForRoad.some((candidate) => streetsMatch(candidate, cgePoint.normalizedStreet))) {
          matchedCge = true
          if (cgePoint.impassable) {
            matchedCgeImpassable = true
          }
        }
      }

      // Ponto preparado: a suscetibilidade graduada do trecho (B-21); dados antigos: interseção ao vivo.
      const inGeoSampaZone =
        road.susceptibility !== undefined
          ? road.susceptibility !== null
          : isRoadInGeoSampaZone(road.coordinates, zoneFeatures)
      const riskIntensity = calculateRiskIntensity({
        severityLevel: input.severityLevel,
        matchedCge,
        matchedCgeImpassable,
      })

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
