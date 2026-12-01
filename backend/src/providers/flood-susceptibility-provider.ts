export interface FloodSusceptibilityPolygonGeometry {
  type: 'Polygon'
  coordinates: Array<Array<[number, number]>>
}

export interface FloodSusceptibilityMultiPolygonGeometry {
  type: 'MultiPolygon'
  coordinates: Array<Array<Array<[number, number]>>>
}

/** Períodos de retorno das manchas de inundação modeladas do GeoSampa (V-02, docs/07 §4.1). */
export type FloodReturnPeriodYears = 5 | 25 | 100

export const FLOOD_RETURN_PERIODS: readonly FloodReturnPeriodYears[] = [5, 25, 100]

export interface FloodSusceptibilityPolygon {
  id: string
  layerName: string
  geometry: FloodSusceptibilityPolygonGeometry | FloodSusceptibilityMultiPolygonGeometry
  /**
   * Período de retorno da mancha (5, 25 ou 100 anos). `area_inundavel` (PDMAT3) entra como 100
   * anos com `coarse: true`. Opcional para não quebrar consumidores que só desenham o polígono.
   */
  returnPeriodYears?: FloodReturnPeriodYears
  /** `qt_profundidade_maxima` da célula, em metros; `null` quando a camada não traz o atributo. */
  maxDepthMeters?: number | null
  /** `true` para o fallback grosseiro `area_inundavel` (polígonos grandes, sem profundidade). */
  coarse?: boolean
}

/** Retângulo em graus WGS84. */
export interface GeoBoundingBox {
  minLat: number
  minLon: number
  maxLat: number
  maxLon: number
}

/**
 * `completo`: todas as células de `numberMatched` lidas; `parcial`: alguma página falhou ou o
 * orçamento de tempo acabou; `erro`: nenhuma página lida.
 */
export type FloodCellsStatus = 'completo' | 'parcial' | 'erro'

export interface FloodCellsResult {
  layerName: string
  returnPeriodYears: FloodReturnPeriodYears
  status: FloodCellsStatus
  numberMatched: number | null
  cells: FloodSusceptibilityPolygon[]
  pagesFetched: number
  pagesFailed: number
  errorMessage: string | null
}

/** Leitura completa (paginada) das células das manchas modeladas por bbox (B-11). */
export interface FloodCellsProvider {
  readonly providerName: string
  getFloodCells(
    bbox: GeoBoundingBox,
    returnPeriodYears: FloodReturnPeriodYears,
  ): Promise<FloodCellsResult>
}

export interface FloodSusceptibilityProvider {
  readonly providerName: string
  getFloodZones(
    lat: number,
    lon: number,
    radiusMeters?: number,
  ): Promise<FloodSusceptibilityPolygon[]>
}
