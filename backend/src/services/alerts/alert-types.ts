import type {
  FloodingPoint,
  StationRainfall,
} from '../../providers/flooding-monitor-provider.js'
import type { RegionForecast } from '../../providers/forecast-provider.js'
import type { OfficialWeatherAlert } from '../../providers/official-alerts-provider.js'

export type SeverityLevel = 0 | 1 | 2 | 3
export type SeverityLabel = 'NORMAL' | 'ATENCAO' | 'ALERTA' | 'CRITICO'
export type SimulationMode = 'normal' | 'attention' | 'alert' | 'critical'
export type TemporalMode = 'realtime' | 'historical' | 'simulated'

export interface TemporalContext {
  mode: TemporalMode
  date: string | null
  time: string | null
  resolvedTime: string | null
  referenceAt: string
}

/**
 * Origem da evidência que sustenta o nível (nomes canônicos do docs/11 §2.3). Na etapa 1 o motor
 * produz `previsao`, `observacao` e `confirmado`; `observacao_zona` e `provavel` chegam depois.
 */
export type EvidenceOrigin = 'previsao' | 'observacao' | 'confirmado'

/**
 * Observação local de chuva (B-46/B-47): intensidade recente de uma estação CGE dentro do raio
 * máximo do local, calculada pela rotina de evidências da cidade.
 */
export interface StationObservation {
  stationId: string
  stationName: string | null
  distanceMeters: number
  /** Intensidade da janela recente (mm/h), sem decaimento. */
  intensityMmPerHour: number | null
  /** Intensidade com decaimento (mm/h): é ela que decide "chuva forte agora". */
  effectiveMmPerHour: number | null
  /** Leitura implausível ainda não confirmada: não conta como observação. */
  quarantined: boolean
  /** Nível estável da evidência (0 = sem chuva forte, 1 = chuva forte observada). */
  stableLevel: 0 | 1
  /** Horário da leitura usada (ISO-8601), pelo relógio da rotina. */
  readAt: string | null
}

export interface RiskEvaluation {
  severityLevel: SeverityLevel
  severityLabel: SeverityLabel
  triggerOverride: boolean
  riskScore: number
  simulated: boolean
  reasons: string[]
  /** Evidência mais forte que sustenta o nível (confirmado → observação → previsão); null em NORMAL. */
  evidenceOrigin: EvidenceOrigin | null
}

/**
 * Aviso oficial anotado no momento da avaliação: vigência (B-02, C2) e pertinência a chuva
 * (B-03, C3). Todos seguem no payload para a aba técnica; só os com `countsForRisk` entram
 * no motor e nos textos da peça.
 */
export interface EvaluatedOfficialAlert extends OfficialWeatherAlert {
  inEffect: boolean
  rainRelated: boolean
  countsForRisk: boolean
}

export interface OohDisplayMessage {
  headline: string
  message: string
  subtext: string
}

export interface AlertLocationInfo {
  id: string
  name: string
  city: string | null
  state: string | null
  ibgeCode: string | null
  zone: string | null
  latitude: number
  longitude: number
  cgeStationId: string | null
  cgeStationName: string | null
  historicalRiskWeight: number
}

export type SourceExecutionState = 'ok' | 'stale' | 'error' | 'skipped'

export interface SourceExecutionStatus {
  provider: string
  status: SourceExecutionState
  cached: boolean
  stale: boolean
  fetchedAt: string | null
  error: string | null
}

export interface OohAlertDecision {
  evaluatedAt: string
  temporal: TemporalContext
  location: AlertLocationInfo
  triggerOverride: boolean
  severityLevel: SeverityLevel
  severityLabel: SeverityLabel
  riskScore: number
  simulated: boolean
  reasons: string[]
  evidenceOrigin: EvidenceOrigin | null
  display: OohDisplayMessage
  forecast: RegionForecast | null
  officialAlerts: EvaluatedOfficialAlert[]
  flooding: {
    cgeDate: string | null
    activeInZoneCount: number
    impassableInZoneCount: number
    passableInZoneCount: number
    pointsInZone: FloodingPoint[]
    /** Ocorrências próximas (via da cena ou bairro da região, na mesma zona): as únicas que elevam. */
    nearbyPoints: FloodingPoint[]
    nearbyActiveCount: number
    nearbyImpassableCount: number
    stationRainfall: StationRainfall | null
    /** Observação local usada pelo motor; null sem estação no raio máximo ou sem rotina ativa. */
    stationObservation: StationObservation | null
  }
  sources: {
    forecast: SourceExecutionStatus
    officialAlerts: SourceExecutionStatus
    floodingMonitor: SourceExecutionStatus
  }
}
