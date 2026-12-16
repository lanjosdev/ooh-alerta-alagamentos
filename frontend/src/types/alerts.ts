export type SeverityLevel = 0 | 1 | 2 | 3
export type SeverityLabel = 'NORMAL' | 'ATENCAO' | 'ALERTA' | 'CRITICO'
/** Atalhos de nível (preset), sem passar pelo motor. */
export type PresetSimulationMode = 'normal' | 'attention' | 'alert' | 'critical'
/** Estados injetados em trechos reais da cena, pelo mesmo motor (B-45, B-25). Só na cena. */
export type SegmentSimulationMode =
  | 'probable-target'
  | 'probable-neighbor'
  | 'confirmed-impassable-target'
  | 'confirmed-neighbor-outside-radius'
  | 'confirmed-passable-target'
  | 'confirmed-impassable-neighbor'
  | 'probable-target-with-outside-occurrence'
export type SimulationMode = PresetSimulationMode | SegmentSimulationMode
export type TemporalMode = 'realtime' | 'historical' | 'simulated'

export interface TemporalContext {
  mode: TemporalMode
  date: string | null
  time: string | null
  resolvedTime: string | null
  referenceAt: string
}

export interface HealthData {
  status: 'ok'
  uptime: number
  timestamp: string
  capabilities: {
    simulation: boolean
  }
}

export interface ScenarioQueryParams {
  date?: string
  time?: string
  cgeDate?: string
  simulate?: SimulationMode
}

export interface CityOverviewFilters extends ScenarioQueryParams {
  zone?: string
  ibgeCode?: string
}

export type AlertTarget =
  | { kind: 'region'; regionId: string }
  | { kind: 'coordinates'; lat: number; lon: number }

export interface CurrentWeather {
  observedAt: string
  temperatureC: number | null
  humidityPercent: number | null
  precipitationMm: number
  rainMm: number
  weatherCode: number
  isDay: boolean
  isRaining: boolean
}

export interface HourlyRainPoint {
  time: string
  precipitationProbabilityPercent: number
  precipitationMm: number
  weatherCode: number
}

export interface RegionForecast {
  provider: string
  gridLatitude: number
  gridLongitude: number
  timezone: string
  current: CurrentWeather | null
  maxRainProbabilityNext2hPercent: number
  expectedRainNext2hMm: number
  peakRainIntensityNext2hMmPerHour: number
  maxRainProbabilityNext6hPercent: number
  expectedRainNext6hMm: number
  hourly: HourlyRainPoint[]
}

export interface OfficialWeatherAlert {
  id: string
  code: string
  title: string
  severity: string
  severityRank: 1 | 2 | 3
  colorHex: string
  startsAt: string
  endsAt: string
  risks: string[]
  instructions: string[]
  matchedBy: Array<'ibge' | 'polygon'>
}

export interface FloodingPoint {
  zone: string
  neighborhood: string
  street: string
  direction: string | null
  reference: string | null
  timeWindow: string | null
  status:
    | 'ativo-transitavel'
    | 'ativo-intransitavel'
    | 'inativo-transitavel'
    | 'inativo-intransitavel'
  active: boolean
  passable: boolean
}

/** Origem da evidência que sustenta o nível (docs/11 §2.3). */
export type EvidenceOrigin = 'previsao' | 'observacao' | 'provavel' | 'confirmado'

/** Motivo da cena (B-20, B-25): o que decidiu o nível e a via citada nos feeds. */
export interface SceneDriver {
  kind:
    | 'ocorrencia'
    | 'ocorrencia_fora_do_raio'
    | 'ocorrencia_aproximada'
    | 'provavel'
    | 'chuva_intensa'
    | 'chuva_agora'
    | 'previsao'
    | 'sem_risco'
  streetName: string | null
  otherStreetsCount: number
  locationQuality: 'trecho' | 'aproximada' | null
  distanceMeters: number | null
  neighborhood: string | null
  startedAt: string | null
  passable: boolean | null
  /** A via citada é a via alvo (B-25); ausente em payloads anteriores. */
  onTarget?: boolean
  /** A posição citada está a até o raio (B-25); null sem posição. */
  withinRadius?: boolean | null
}

export interface SceneSignals {
  model: boolean
  localObservation: boolean
}

/** Ocorrência visível que só garante ATENÇÃO, mesmo quando a chuva decide o nível (B-25). */
export interface VisibleOccurrence {
  streetName: string
  otherStreetsCount: number
  distanceMeters: number | null
  startedAt: string | null
  passable: boolean
  onTarget: boolean
  withinRadius: boolean | null
}

/** Localização da ocorrência na área da cena (B-18/B-19, B-44, B-25). */
export interface LiveOccurrenceLocation {
  quality: 'trecho' | 'aproximada' | 'fora_do_piloto'
  distanceMeters: number | null
  segmentIds: string[]
  ceiling: SeverityLevel
  effect: 'eleva' | 'atencao' | 'tecnica'
  validity: 'vigente' | 'prazo_esgotado' | 'rebaixado'
  /** Campos do B-25, ausentes em payloads anteriores. */
  withinRadius?: boolean | null
  visible?: boolean | null
  /** `[lon, lat]` da posição no trecho. */
  position?: [number, number] | null
  bearingDegrees?: number | null
}

export interface LocatedFloodingPoint extends FloodingPoint {
  location: LiveOccurrenceLocation
}

/** Trecho provável (B-23): crônico com chuva forte medida agora. */
export interface ProbableSegment {
  segmentId: string
  streetName: string
  distanceMeters: number
  withinRadius: boolean
  onTarget: boolean
  floodDays5y: number
  stationId: string
}

export interface StationRainfall {
  stationId: string
  stationName: string | null
  currentPeriodMm: number | null
  previousPeriodMm: number | null
  recentDeltaMm: number | null
  resetTime: string | null
  temperatureC: number | null
  humidityPercent: number | null
}

export interface SourceExecutionStatus {
  provider: string
  status: 'ok' | 'stale' | 'error' | 'skipped'
  cached: boolean
  stale: boolean
  fetchedAt: string | null
  error: string | null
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

export interface SceneCoverage {
  prepared: boolean
  pilotHistory: boolean
  stationWithinRadius: boolean
  /** Posto do CEMADEN com leitura recente a até 4 km (PR 4E); ausente em payloads antigos. */
  cemadenWithinRadius?: boolean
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
  /** Campos da etapa 4 e do B-25, opcionais para tolerar payloads antigos. */
  evidenceOrigin?: EvidenceOrigin | null
  sceneDriver?: SceneDriver
  visibleOccurrence?: VisibleOccurrence | null
  signals?: SceneSignals
  display: {
    headline: string
    message: string
    subtext: string
  }
  forecast: RegionForecast | null
  officialAlerts: OfficialWeatherAlert[]
  flooding: {
    cgeDate: string | null
    activeInZoneCount: number
    impassableInZoneCount: number
    passableInZoneCount: number
    pointsInZone: FloodingPoint[]
    /** Ocorrências localizadas na área da cena (B-18), com posição e rumo (B-25). */
    locatedPoints?: LocatedFloodingPoint[]
    /** Trechos prováveis da cena (B-23). */
    probableSegments?: ProbableSegment[]
    stationRainfall: StationRainfall | null
  }
  /**
   * Cobertura das evidências da cena (B-45): trechos preparados, histórico do
   * piloto e estação CGE a até 4 km. Opcional para tolerar payloads antigos.
   */
  coverage?: SceneCoverage
  sources: {
    forecast: SourceExecutionStatus
    officialAlerts: SourceExecutionStatus
    floodingMonitor: SourceExecutionStatus
  }
}

export interface CityOverviewData {
  generatedAt: string
  summary: {
    totalRegions: number
    overrideActiveCount: number
    highestSeverityLevel: SeverityLevel
    highestSeverityLabel: SeverityLabel
    countsBySeverity: Record<SeverityLabel, number>
  }
  regions: OohAlertDecision[]
}

export interface SourceHealthSnapshot {
  provider: string
  status: 'ok' | 'degraded' | 'unknown'
  cachedKeys: number
  lastSuccessAt: string | null
  lastErrorAt: string | null
  lastErrorMessage: string | null
  lastLatencyMs: number | null
}

export interface SourcesStatusData {
  checkedAt: string
  providers: SourceHealthSnapshot[]
}
