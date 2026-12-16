import type {
  EvidenceOrigin,
  OohAlertDecision,
  SeverityLabel,
  SeverityLevel,
  SourceExecutionStatus,
} from '@/types/alerts'

export interface PlayerCamera {
  center: [number, number]
  zoom: number
  bearing: number
  bounds: [[number, number], [number, number]]
}

export interface PlayerAssetSummary {
  id: string
  name: string
  corridorName: string
  neighborhood: string
  zone: string
  latitude: number
  longitude: number
  camera: PlayerCamera
  severityLevel: SeverityLevel
  severityLabel: SeverityLabel
  riskScore: number
  triggerOverride: boolean
  activeInZoneCount: number
  /** Cadastro do ponto (B-37, B-38); opcional para respostas anteriores à etapa 2. */
  status?: OohPointStatus
  origin?: OohPointOrigin
  campaign?: string | null
  /** `true` só para pontos salvos pela tela (editar e arquivar). */
  editable?: boolean
}

export type OohPointStatus = 'rascunho' | 'revisado' | 'publicado' | 'arquivado'
export type OohPointOrigin = 'curado' | 'tela' | 'importado'

/** Resposta das rotas de ponto salvo (B-38). */
export interface PlayerPointData {
  id: string
  name: string
  status: OohPointStatus
  origin: OohPointOrigin
  campaign: string | null
  currentRevision: number
  createdAt: string
  updatedAt: string
  archivedAt: string | null
  latitude: number | null
  longitude: number | null
  corridorName: string | null
  targetCorridor: ScenePreparationSummary['targetCorridor']
}

export interface SavePointInput {
  lat: number
  lon: number
  name: string
  campaign?: string | null
  targetCorridorKey?: string
}

export interface UpdatePointInput {
  name?: string
  campaign?: string | null
  lat?: number
  lon?: number
  targetCorridorKey?: string
}

export interface PlayerAssetsData {
  total: number
  assets: PlayerAssetSummary[]
}

export interface GeocodingCandidate {
  id: string
  displayName: string
  primaryName: string
  neighborhood: string | null
  city: string | null
  state: string | null
  latitude: number
  longitude: number
}

export interface PlayerGeocodeData {
  query: string
  total: number
  candidates: GeocodingCandidate[]
}

export interface RoadFloodFeatureProperties {
  osmId: string
  streetName: string
  highway: string
  isPrimaryCorridor: boolean
  matchedCge: boolean
  matchedCgeImpassable: boolean
  inGeoSampaZone: boolean
  riskIntensity: number
  /** Campos dos trechos preparados pelo serviço único do backend (B-32, etapa 2). */
  segmentId?: string
  role?: 'alvo' | 'vizinho'
  distanceMeters?: number
  inFrame?: boolean
  susceptibility?: SegmentSusceptibility | null
  /** Estado do momento (B-20, B-23); quem decide o desenho por trecho no B-27. */
  segmentState?: SegmentState
  evidenceOrigin?: EvidenceOrigin | null
  /** Propensão estática do trecho, separada do estado do momento (B-20). */
  propensity?: SegmentPropensity | null
}

/** Estado canônico de um trecho (docs/11 §2.3). */
export type SegmentState =
  | 'sem_risco'
  | 'risco_moderado'
  | 'risco_alto'
  | 'provavel'
  | 'confirmado_transitavel'
  | 'confirmado_intransitavel'

export interface SegmentPropensity {
  /** `null` sem registro ou fora da base: nunca "não crônico confirmado" (C11). */
  chronic: boolean | null
  floodDays5y: number
  susceptibilityGrade: 'alto' | 'moderado' | null
}

/** Suscetibilidade GeoSampa graduada do trecho (B-21); o desenho por grau vem na etapa 5. */
export interface SegmentSusceptibility {
  grade: 'alto' | 'moderado'
  returnPeriods: Array<{
    returnPeriodYears: 5 | 25 | 100
    extentMeters: number
    fraction: number
    maxDepthMeters: number | null
    coarse: boolean
  }>
  maxDepthMeters: number | null
  lowStretches: { type: 'MultiLineString'; coordinates: Array<Array<[number, number]>> } | null
  lowStretchesReturnPeriodYears: 5 | 25 | 100 | null
}

/** Parte fixa da cena (docs/09 §5.2): quadro, área avaliada e via alvo. */
export interface ScenePreparationSummary {
  status: 'pronta' | 'em_andamento' | 'indisponivel'
  frameRings: Array<Array<[number, number]>> | null
  evaluatedAreaRings: Array<Array<[number, number]>> | null
  targetCorridor: {
    corridorName: string | null
    corridorKeys: string[]
    distanceMeters: number | null
    confidence: 'ok' | 'incerto' | 'sem_via'
    selection: 'automatico' | 'manual'
    candidates: Array<{ corridorName: string; corridorKey: string; distanceMeters: number }>
  } | null
  evaluatedSegmentsCount: number
  preparedAt: string | null
}

export interface RoadFloodFeature {
  type: 'Feature'
  geometry: {
    type: 'LineString'
    coordinates: Array<[number, number]>
  }
  properties: RoadFloodFeatureProperties
}

export interface RoadFloodFeatureCollection {
  type: 'FeatureCollection'
  features: RoadFloodFeature[]
}

export interface PlayerEditorialContent {
  headline: string
  corridorName: string
  riskWindowLabel: string
  statusNote: string
  sourcesLabel: string
  telemetryModeLabel: string
  telemetryStatusPill: string
}

export interface PlayerSceneData {
  evaluatedAt: string
  assetId: string | null
  targetKind: 'asset' | 'coordinates'
  decision: OohAlertDecision
  editorial: PlayerEditorialContent
  camera: PlayerCamera
  roads: RoadFloodFeatureCollection
  /** Ponto preparado: trechos em mancha modelada; dados antigos: manchas lidas ao vivo. */
  geoSampaZonesCount: number
  /** Opcional para aceitar respostas anteriores à etapa 2. */
  preparation?: ScenePreparationSummary
  sources: {
    forecast: SourceExecutionStatus
    officialAlerts: SourceExecutionStatus
    floodingMonitor: SourceExecutionStatus
    roadGeometry: SourceExecutionStatus
    floodSusceptibility: SourceExecutionStatus
  }
}

export type PlayerFormat = 'portrait' | 'landscape'

export type PlayerTarget =
  | { kind: 'asset'; assetId: string }
  | { kind: 'coordinates'; lat: number; lon: number; label?: string }

export interface PlayerBrandConfig {
  brand: string
  tag: string
  accent: string
}
