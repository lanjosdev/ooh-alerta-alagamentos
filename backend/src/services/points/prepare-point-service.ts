import type { MemoryCache } from '../../lib/cache.js'
import {
  DEFAULT_CGE_STATION_MAX_DISTANCE_METERS,
  findNearestCgeStation,
} from '../../providers/cge-sp/cge-sp-stations.js'
import {
  FLOOD_RETURN_PERIODS,
  type FloodCellsProvider,
  type FloodCellsResult,
  type FloodSusceptibilityPolygon,
  type GeoBoundingBox,
} from '../../providers/flood-susceptibility-provider.js'
import type { RoadGeometryProvider, RoadSegment } from '../../providers/road-geometry-provider.js'
import type {
  CuratedRoadSegment,
  OohAssetCamera,
  OohPointPreparation,
  PreparedTargetCorridor,
  SegmentSusceptibility,
} from '../../repositories/ooh-asset-repository.js'
import {
  METERS_PER_DEGREE_LAT,
  clipPolylineToRect,
  pointToLineDistanceMeters,
  splitPolylineEvenly,
} from '../../utils/geometry.js'
import { SpatialGrid, boxOfPoints, createLocalProjection, expandBox } from '../../utils/spatial-grid.js'
import {
  TARGET_CORRIDOR_MAX_DISTANCE_METERS,
  TARGET_CORRIDOR_OK_DISTANCE_METERS,
  anchorTargetCorridor,
  corridorKeyForSegment,
} from './anchor-target-corridor.js'
import {
  type CameraFrame,
  computeCameraFrame,
  isLineInFrame,
  rectToGeoBoundingBox,
  rectToRing,
} from './evaluated-area.js'
import { gradeSegmentSusceptibility } from './grade-segment-susceptibility.js'
import { PROVISIONAL_SUSCEPTIBILITY_THRESHOLDS } from './provisional-susceptibility-thresholds.js'

/** Método gravado nas preparações feitas por este serviço (B-32). */
export const PREPARE_POINT_METHOD = 'servico-preparacao-v1'

/** Comprimento máximo de um trecho de via (docs/10 §2.1: "algo como 100–300 m"). */
export const MAX_SEGMENT_LENGTH_METERS = 250

/**
 * Câmera automática de um ponto novo ou do clique livre (docs/09 §4 etapa 6): centrada no ponto,
 * sem rotação, com um quadro quadrado do lado mediano dos 7 pontos curados (~1,5 km).
 */
export const AUTO_CAMERA_SIDE_METERS = 1_500
export const AUTO_CAMERA_ZOOM = 15.2

/** Fonte das vias na preparação. */
export const PREPARED_ROADS_PROVIDER = 'overpass'
export const PREPARED_SUSCEPTIBILITY_PROVIDER = 'geosampa-wfs'

export interface PreparationSources {
  roads: RoadSegment[]
  roadsFetchedAt: string
  /** `null` fora da Capital (sem estação CGE próxima): não há manchas GeoSampa. */
  floodCells: FloodCellsResult[] | null
  floodCellsFetchedAt: string | null
}

export interface PreparePointInput {
  lat: number
  lon: number
  /** Câmera curada ou revisada; sem valor, usa a câmera automática. */
  camera?: OohAssetCamera
  /** Corredores escolhidos na curadoria ou revisão; sem valor, ancora pela distância até a linha. */
  targetCorridorKeys?: readonly string[]
}

export interface PreparedPoint {
  camera: OohAssetCamera
  roads: CuratedRoadSegment[]
  preparation: OohPointPreparation
  /** Estação e zona do CGE mais próximas (enriquecimento, docs/09 §4 etapa 5). */
  cgeStation: { id: string; name: string; zone: string; distanceMeters: number } | null
}

export interface PreparePointServiceDependencies {
  roadGeometryProvider: RoadGeometryProvider
  floodCellsProvider: FloodCellsProvider
  nowFn?: () => Date
}

interface ClippedRoad {
  osmId: string
  streetName: string
  highway: string
  coordinates: Array<[number, number]>
}

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

/** Câmera automática (bounds quadrados de `AUTO_CAMERA_SIDE_METERS` em torno do ponto). */
export function buildAutoCamera(lat: number, lon: number): OohAssetCamera {
  const half = AUTO_CAMERA_SIDE_METERS / 2
  const dLat = half / METERS_PER_DEGREE_LAT
  const dLon = half / (METERS_PER_DEGREE_LAT * Math.max(0.2, Math.cos((lat * Math.PI) / 180)))
  return {
    center: [round6(lon), round6(lat)],
    zoom: AUTO_CAMERA_ZOOM,
    bearing: 0,
    bounds: [
      [round6(lon - dLon), round6(lat - dLat)],
      [round6(lon + dLon), round6(lat + dLat)],
    ],
  }
}

/** Retângulo de consulta das fontes para um ponto e câmera, com folga opcional (em metros). */
export function preparationQueryBbox(camera: OohAssetCamera, slackMeters = 0): GeoBoundingBox {
  const frame = computeCameraFrame(camera)
  const rect = frame.evaluatedBoundingRect
  return rectToGeoBoundingBox(frame, {
    minX: rect.minX - slackMeters,
    maxX: rect.maxX + slackMeters,
    minY: rect.minY - slackMeters,
    maxY: rect.maxY + slackMeters,
  })
}

/** Recorta as vias na área avaliada (retângulos disjuntos), em partes contínuas. */
function clipRoadsToEvaluatedArea(frame: CameraFrame, roads: readonly RoadSegment[]): ClippedRoad[] {
  const clipped: ClippedRoad[] = []
  for (const road of roads) {
    if (road.coordinates.length < 2) {
      continue
    }
    const points = road.coordinates.map((position) => frame.toScreen(position))
    for (const rect of frame.evaluatedRects) {
      for (const part of clipPolylineToRect(points, rect)) {
        clipped.push({
          osmId: road.osmId,
          streetName: road.streetName,
          highway: road.highway,
          coordinates: part.map((point) => {
            const [lon, lat] = frame.toLonLat(point)
            return [round6(lon), round6(lat)]
          }),
        })
      }
    }
  }
  return clipped
}

function resolveTargetCorridor(
  roads: readonly ClippedRoad[],
  lat: number,
  lon: number,
  manualKeys: readonly string[] | undefined,
): PreparedTargetCorridor {
  const anchor = anchorTargetCorridor(roads, lat, lon)
  const candidates = anchor.candidates.map((candidate) => ({ ...candidate }))

  if (!manualKeys || manualKeys.length === 0) {
    return {
      corridorName: anchor.corridorName,
      corridorKeys: anchor.corridorKey ? [anchor.corridorKey] : [],
      distanceMeters: anchor.distanceMeters,
      confidence: anchor.confidence,
      selection: 'automatico',
      candidates,
    }
  }

  // Ajuste manual: a via alvo é a escolhida; o nome e a distância vêm do trecho mais próximo dela.
  const keys = [...new Set(manualKeys)]
  let nearest: { name: string; distance: number } | null = null
  for (const road of roads) {
    const key = corridorKeyForSegment(road)
    if (!key || !keys.includes(key)) {
      continue
    }
    const distance = pointToLineDistanceMeters(lat, lon, road.coordinates)
    if (!nearest || distance < nearest.distance) {
      nearest = { name: road.streetName, distance }
    }
  }

  return {
    corridorName: nearest?.name ?? null,
    corridorKeys: keys,
    distanceMeters: nearest ? round1(nearest.distance) : null,
    confidence: !nearest
      ? 'sem_via'
      : nearest.distance <= TARGET_CORRIDOR_OK_DISTANCE_METERS
        ? 'ok'
        : nearest.distance <= TARGET_CORRIDOR_MAX_DISTANCE_METERS
          ? 'incerto'
          : 'sem_via',
    selection: 'manual',
    candidates,
  }
}

interface IndexedCell {
  cell: FloodSusceptibilityPolygon
}

function buildCellIndex(cells: readonly FloodSusceptibilityPolygon[], referenceLat: number) {
  const projection = createLocalProjection(referenceLat)
  const grid = new SpatialGrid<IndexedCell>(200)
  for (const cell of cells) {
    const outerRings =
      cell.geometry.type === 'Polygon'
        ? [cell.geometry.coordinates[0] ?? []]
        : cell.geometry.coordinates.map((polygon) => polygon[0] ?? [])
    const points = outerRings.flat().map((position) => projection.toPlanar(position))
    if (points.length === 0) {
      continue
    }
    grid.insert(boxOfPoints(points), { cell })
  }
  return { projection, grid }
}

function summarizeSusceptibility(
  coordinates: ReadonlyArray<readonly [number, number]>,
  cells: readonly FloodSusceptibilityPolygon[],
): SegmentSusceptibility | null {
  if (cells.length === 0) {
    return null
  }
  const graded = gradeSegmentSusceptibility({ coordinates, cells })
  if (graded.grade === 'nenhum') {
    return null
  }
  const returnPeriods = graded.exposures
    .filter((exposure) => exposure.extentMeters > 0)
    .map((exposure) => ({ ...exposure }))
  const depths = returnPeriods
    .map((exposure) => exposure.maxDepthMeters)
    .filter((depth): depth is number => depth !== null)
  return {
    grade: graded.grade,
    returnPeriods,
    maxDepthMeters: depths.length > 0 ? Math.max(...depths) : null,
    lowStretches: graded.lowStretches
      ? {
          type: 'MultiLineString',
          coordinates: graded.lowStretches.coordinates.map((line) =>
            line.map(([lon, lat]) => [round6(lon), round6(lat)]),
          ),
        }
      : null,
    lowStretchesReturnPeriodYears: graded.lowStretchesReturnPeriodYears,
  }
}

function susceptibilityStatus(
  floodCells: readonly FloodCellsResult[] | null,
): OohPointPreparation['sources']['susceptibility']['status'] {
  if (floodCells === null) {
    return 'fora_da_capital'
  }
  if (floodCells.every((result) => result.status === 'completo')) {
    return 'completo'
  }
  if (floodCells.every((result) => result.status === 'erro')) {
    return 'erro'
  }
  return 'parcial'
}

/**
 * Serviço único de preparação de pontos (B-32, docs/09 §4 etapas 2 a 6 e §4.1): o mesmo caminho
 * para o catálogo curado, o clique livre e os pontos salvos. Gera a **parte fixa** da cena: quadro e
 * área avaliada (DEC-10), vias com nome recortadas (B-12), via alvo (B-08), trechos de até 250 m com
 * papel e distância, e suscetibilidade graduada com o recorte do trecho baixo (B-21, B-22).
 */
export class PreparePointService {
  private readonly nowFn: () => Date

  constructor(private readonly deps: PreparePointServiceDependencies) {
    this.nowFn = deps.nowFn ?? (() => new Date())
  }

  /** Câmera efetiva de um pedido (a informada ou a automática). */
  resolveCamera(input: Pick<PreparePointInput, 'lat' | 'lon' | 'camera'>): OohAssetCamera {
    return input.camera ?? buildAutoCamera(input.lat, input.lon)
  }

  /**
   * Busca as fontes externas da área. As vias lançam erro (sem elas não há cena); as manchas nunca
   * lançam e vêm com o status de cada período (`completo`, `parcial` ou `erro`).
   */
  async fetchSources(
    bbox: GeoBoundingBox,
    options: { withinCapital: boolean },
  ): Promise<PreparationSources> {
    const [roads, floodCells] = await Promise.all([
      this.deps.roadGeometryProvider.getNamedRoadsInBbox(bbox),
      options.withinCapital
        ? Promise.all(
            FLOOD_RETURN_PERIODS.map((period) =>
              this.deps.floodCellsProvider.getFloodCells(bbox, period),
            ),
          )
        : Promise.resolve(null),
    ])
    const fetchedAt = this.nowFn().toISOString()
    return {
      roads,
      roadsFetchedAt: fetchedAt,
      floodCells,
      floodCellsFetchedAt: floodCells ? fetchedAt : null,
    }
  }

  /** Monta a parte fixa do ponto a partir das fontes já buscadas (função pura sobre os dados). */
  build(input: PreparePointInput, sources: PreparationSources): PreparedPoint {
    const camera = this.resolveCamera(input)
    const frame = computeCameraFrame(camera)
    const clipped = clipRoadsToEvaluatedArea(frame, sources.roads)
    const targetCorridor = resolveTargetCorridor(clipped, input.lat, input.lon, input.targetCorridorKeys)

    const allCells = (sources.floodCells ?? []).flatMap((result) => result.cells)
    const cellIndex = buildCellIndex(allCells, input.lat)
    const searchMargin = PROVISIONAL_SUSCEPTIBILITY_THRESHOLDS.cellBufferMeters + 5

    const segmentCounters = new Map<string, number>()
    const roads: CuratedRoadSegment[] = []
    for (const road of clipped) {
      const corridorKey = corridorKeyForSegment(road)
      const isTarget = corridorKey !== null && targetCorridor.corridorKeys.includes(corridorKey)
      const pieces = splitPolylineEvenly(
        road.coordinates.map((position) => frame.toScreen(position)),
        MAX_SEGMENT_LENGTH_METERS,
      )
      for (const piece of pieces) {
        const coordinates = piece.map((point): [number, number] => {
          const [lon, lat] = frame.toLonLat(point)
          return [round6(lon), round6(lat)]
        })
        if (coordinates.length < 2) {
          continue
        }
        const index = segmentCounters.get(road.osmId) ?? 0
        segmentCounters.set(road.osmId, index + 1)

        const planar = coordinates.map((position) => cellIndex.projection.toPlanar(position))
        const nearbyCells = cellIndex.grid
          .queryBox(expandBox(boxOfPoints(planar), searchMargin))
          .map((entry) => entry.cell)

        roads.push({
          osmId: road.osmId,
          streetName: road.streetName,
          highway: road.highway,
          isPrimaryCorridor: isTarget,
          coordinates,
          segmentId: `${road.osmId}:${index}`,
          role: isTarget ? 'alvo' : 'vizinho',
          distanceMeters: round1(pointToLineDistanceMeters(input.lat, input.lon, coordinates)),
          inFrame: isLineInFrame(frame, coordinates),
          susceptibility: summarizeSusceptibility(coordinates, nearbyCells),
        })
      }
    }

    const station = findNearestCgeStation(
      input.lat,
      input.lon,
      DEFAULT_CGE_STATION_MAX_DISTANCE_METERS,
    )

    return {
      camera,
      roads,
      cgeStation: station
        ? {
            id: station.id,
            name: station.name,
            zone: station.zone,
            distanceMeters: station.distanceMeters,
          }
        : null,
      preparation: {
        method: PREPARE_POINT_METHOD,
        preparedAt: this.nowFn().toISOString(),
        frameRings: frame.frameRects.map((rect) => rectToRing(frame, rect)),
        evaluatedAreaRings: frame.evaluatedRects.map((rect) => rectToRing(frame, rect)),
        targetCorridor,
        sources: {
          roads: {
            provider: PREPARED_ROADS_PROVIDER,
            status: 'completo',
            fetchedAt: sources.roadsFetchedAt,
          },
          susceptibility: {
            provider: PREPARED_SUSCEPTIBILITY_PROVIDER,
            status: susceptibilityStatus(sources.floodCells),
            fetchedAt: sources.floodCellsFetchedAt,
            periods: (sources.floodCells ?? []).map((result) => ({
              returnPeriodYears: result.returnPeriodYears,
              status: result.status,
              numberMatched: result.numberMatched,
              cellsRead: result.cells.length,
            })),
          },
        },
      },
    }
  }

  /** Prepara um ponto de ponta a ponta (sem cache): fontes da área e montagem. */
  async execute(input: PreparePointInput): Promise<PreparedPoint> {
    const camera = this.resolveCamera(input)
    const withinCapital =
      findNearestCgeStation(input.lat, input.lon, DEFAULT_CGE_STATION_MAX_DISTANCE_METERS) !== null
    const sources = await this.fetchSources(preparationQueryBbox(camera), { withinCapital })
    return this.build({ ...input, camera }, sources)
  }
}

/** Folga do bbox das fontes guardadas por coordenada arredondada (~110 m), em metros. */
export const POINT_SOURCES_SLACK_METERS = 120

export interface PointSourcesCacheOptions {
  cache: MemoryCache
  /** Provedor registrado no cache (saúde das fontes). */
  provider: string
  ttlSeconds: number
}

/**
 * Fontes (vias e manchas) de um local, guardadas por coordenada arredondada em 3 casas: o clique
 * livre, o Preview e o "salvar ponto" do mesmo lugar reaproveitam a mesma busca (o Overpass da área
 * avaliada leva de 10 a 50 s). A câmera automática da busca é a da coordenada arredondada, com folga
 * para cobrir qualquer ponto daquela célula.
 */
export async function loadPointSources(
  service: PreparePointService,
  options: PointSourcesCacheOptions,
  lat: number,
  lon: number,
): Promise<PreparationSources> {
  const sourcesLat = Number(lat.toFixed(3))
  const sourcesLon = Number(lon.toFixed(3))
  const withinCapital =
    findNearestCgeStation(lat, lon, DEFAULT_CGE_STATION_MAX_DISTANCE_METERS) !== null
  const lookup = await options.cache.getOrFetch<PreparationSources>({
    provider: options.provider,
    key: `prepare-sources:${sourcesLat.toFixed(3)}:${sourcesLon.toFixed(3)}`,
    ttlSeconds: options.ttlSeconds,
    fetcher: () =>
      service.fetchSources(
        preparationQueryBbox(buildAutoCamera(sourcesLat, sourcesLon), POINT_SOURCES_SLACK_METERS),
        { withinCapital },
      ),
  })
  return lookup.value
}
