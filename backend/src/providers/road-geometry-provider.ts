import type { GeoBoundingBox } from './flood-susceptibility-provider.js'

export interface RoadSegment {
  osmId: string
  streetName: string
  highway: string
  coordinates: Array<[number, number]>
}

export interface RoadGeometryProvider {
  readonly providerName: string
  getNearbyRoads(lat: number, lon: number, radiusMeters?: number): Promise<RoadSegment[]>
  /**
   * Vias **com nome** dentro do retângulo (B-12, conjunto da DEC-10): todas as vias carroçáveis,
   * inclusive residenciais; ficam de fora só as sem nome, de serviço e não carroçáveis.
   */
  getNamedRoadsInBbox(bbox: GeoBoundingBox): Promise<RoadSegment[]>
}
