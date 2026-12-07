import type {
  OohPointOrigin,
  OohPointStatus,
  PreparedTargetCorridor,
  RoadSegmentRole,
  SegmentSusceptibility,
} from '../../repositories/ooh-asset-repository.js'
import type {
  EvidenceOrigin,
  OohAlertDecision,
  SeverityLabel,
  SeverityLevel,
  SourceExecutionStatus,
} from '../alerts/alert-types.js'
import type { SegmentPropensity } from '../segments/segment-propensity.js'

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
  nearbyActiveCount: number
  /** Cadastro do ponto (B-37, B-38). */
  status: OohPointStatus
  origin: OohPointOrigin
  campaign: string | null
  /** `true` só para pontos salvos pela tela (editar e arquivar). */
  editable: boolean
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
  /** Campos dos trechos preparados (B-32); ausentes nos dados antigos. */
  segmentId?: string
  role?: RoadSegmentRole
  distanceMeters?: number
  inFrame?: boolean
  susceptibility?: SegmentSusceptibility | null
  /** Estado do momento (B-20, docs/11 §2.3); o provável entra no PR 4C. */
  segmentState?: SegmentState
  /** Origem do estado do trecho; null sem risco. */
  evidenceOrigin?: EvidenceOrigin | null
  /** Propensão estática (crônico e grau GeoSampa); null nas vias sem `segmentId`. */
  propensity?: SegmentPropensity | null
}

export type SegmentState =
  | 'sem_risco'
  | 'risco_moderado'
  | 'risco_alto'
  | 'confirmado_transitavel'
  | 'confirmado_intransitavel'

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

/** Situação da parte fixa da cena (docs/09 §5.2). */
export type ScenePreparationStatus = 'pronta' | 'em_andamento' | 'indisponivel'

export interface ScenePreparationSummary {
  status: ScenePreparationStatus
  /** Quadro fixo (16:9 e 9:16) e área avaliada (DEC-10); `null` sem preparação. */
  frameRings: Array<Array<[number, number]>> | null
  evaluatedAreaRings: Array<Array<[number, number]>> | null
  targetCorridor: PreparedTargetCorridor | null
  /** Trechos avaliados (inclui os da margem, que não saem em `roads`). */
  evaluatedSegmentsCount: number
  preparedAt: string | null
}

export interface PlayerSceneData {
  evaluatedAt: string
  assetId: string | null
  targetKind: 'asset' | 'coordinates'
  decision: OohAlertDecision
  editorial: PlayerEditorialContent
  camera: PlayerCamera
  roads: RoadFloodFeatureCollection
  geoSampaZonesCount: number
  preparation: ScenePreparationSummary
  sources: {
    forecast: SourceExecutionStatus
    officialAlerts: SourceExecutionStatus
    floodingMonitor: SourceExecutionStatus
    roadGeometry: SourceExecutionStatus
    floodSusceptibility: SourceExecutionStatus
  }
}
