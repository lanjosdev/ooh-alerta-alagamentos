import type {
  FloodingPoint,
  StationRainfall,
} from '../../providers/flooding-monitor-provider.js'
import type { RegionForecast } from '../../providers/forecast-provider.js'
import type { OfficialWeatherAlert } from '../../providers/official-alerts-provider.js'

export type SeverityLevel = 0 | 1 | 2 | 3
export type SeverityLabel = 'NORMAL' | 'ATENCAO' | 'ALERTA' | 'CRITICO'
/** Atalhos de nível (preset), sem passar pelo motor. */
export type PresetSimulationMode = 'normal' | 'attention' | 'alert' | 'critical'
/** Estados injetados em trechos reais da cena, pelo mesmo motor (B-45). */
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

/**
 * Origem da evidência que sustenta o nível (nomes canônicos do docs/11 §2.3). Na etapa 1 o motor
 * produz `previsao`, `observacao` e `confirmado`; `provavel` entra no PR 4C (B-23) e `observacao_zona` depois.
 */
export type EvidenceOrigin = 'previsao' | 'observacao' | 'provavel' | 'confirmado'

/**
 * Motivo da cena (B-20, docs/11 §3 e §4): o que decidiu o nível, lido pelos textos sem recalcular.
 * - `ocorrencia`: ocorrência que eleva (no trecho a até o raio; nas regiões, no bairro);
 * - `ocorrencia_fora_do_raio`: no trecho, visível, fora do raio (ATENÇÃO);
 * - `ocorrencia_aproximada`: sem posição, no bairro do ponto ou num limítrofe (ATENÇÃO);
 * - `provavel`: trecho crônico com chuva forte medida agora a até o raio (ALERTA, B-23);
 * - `chuva_intensa`: modelo + observação local (ALERTA);
 * - `chuva_agora`: só observação local (ATENÇÃO);
 * - `previsao`: só modelo (ATENÇÃO);
 * - `sem_risco`: NORMAL.
 */
export type SceneDriverKind =
  | 'ocorrencia'
  | 'ocorrencia_fora_do_raio'
  | 'ocorrencia_aproximada'
  | 'provavel'
  | 'chuva_intensa'
  | 'chuva_agora'
  | 'previsao'
  | 'sem_risco'

export interface SceneDriver {
  kind: SceneDriverKind
  /**
   * Via citada (só nos tipos de ocorrência): a do tipo que decide a cena, pelo critério corredor
   * alvo → mais próxima → mais dias com alagamento em 5 anos (DEC-14).
   */
  streetName: string | null
  /** Outras vias do mesmo tipo (vias distintas, não trechos): "e outras N vias". */
  otherStreetsCount: number
  locationQuality: 'trecho' | 'aproximada' | null
  /** Distância do local à ocorrência citada; null sem posição. */
  distanceMeters: number | null
  /** Bairro do CGE da ocorrência citada. */
  neighborhood: string | null
  /** Início registrado pelo CGE (HH:MM): o texto diz desde quando, nunca até quando. */
  startedAt: string | null
  /** Grau da ocorrência citada; null fora dos tipos de ocorrência. */
  passable: boolean | null
  /**
   * A via citada é a via alvo (B-25): ocorrência num trecho da via alvo (ou aproximada com o nome
   * dela) ou provável num trecho dela. Permite o "nesta via" sem citar o nome (DEC-14 revista).
   * `false` nos motivos sem via citada.
   */
  onTarget: boolean
  /**
   * A posição citada está a até o raio de proximidade (B-25). Com o `kind`
   * `ocorrencia_fora_do_raio`, `true` indica uma ocorrência no raio que perdeu força pela validade
   * (B-44), e não uma ocorrência distante. `null` sem posição (aproximada ou motivo sem via).
   */
  withinRadius: boolean | null
}

/**
 * Ocorrência no trecho, visível, que só garante ATENÇÃO (fora do raio ou com validade reduzida),
 * escolhida pelo mesmo critério da via citada (DEC-14). Sai mesmo quando a chuva decide o nível, para
 * que o título não esconda uma mancha vermelha no mapa (etapa 5, divergência 11 do plano). Não muda o
 * nível, a origem nem o `sceneDriver`.
 */
export interface VisibleOccurrence {
  streetName: string
  otherStreetsCount: number
  distanceMeters: number | null
  startedAt: string | null
  passable: boolean
  onTarget: boolean
  withinRadius: boolean | null
}

/** Sinais de chuva já estabilizados que entraram na decisão (usados pelo estado dos trechos). */
export interface SceneSignals {
  /** Modelo: previsão de chuva forte ou aviso INMET de chuva (Perigo ou acima). */
  model: boolean
  /** Observação local: estação no raio máximo com chuva forte estável, fora de quarentena. */
  localObservation: boolean
}

/** Qualidade da localização da ocorrência ao vivo na área do local (DEC-19, localizador v3). */
export type LiveOccurrenceQuality = 'trecho' | 'aproximada' | 'fora_do_piloto'

/**
 * Efeito da ocorrência na cena (DEC-11, teto por localização):
 * - `eleva`: eleva a cena até o teto (`ceiling`);
 * - `atencao`: confirmado no trecho fora do raio (visível) ou aproximado no bairro do local:
 *   garante ATENÇÃO, nunca mais;
 * - `tecnica`: não muda o nível, fica só na aba técnica.
 */
export type LiveOccurrenceEffect = 'eleva' | 'atencao' | 'tecnica'

export interface LiveOccurrenceLocation {
  quality: LiveOccurrenceQuality
  /** Distância do local à posição no trecho; null sem posição. */
  distanceMeters: number | null
  /** Trechos (`segmentId`) onde a ocorrência está; vazio sem posição. */
  segmentIds: string[]
  ceiling: SeverityLevel
  effect: LiveOccurrenceEffect
  /**
   * Validade do confirmado (B-44): `vigente`; `prazo_esgotado` (mais de 6 h desde o início do CGE,
   * teto ATENÇÃO); `rebaixado` (mais de 2 h e estação sem chuva há 60 min, um nível abaixo).
   */
  validity: OccurrenceValidity
  /**
   * Na hora de localizar, a posição está a até o raio de proximidade (B-25). Não muda com a validade:
   * a ocorrência rebaixada no raio continua `true`. `null` sem posição.
   */
  withinRadius: boolean | null
  /** O trecho está no quadro fixo ou no corredor alvo; `null` sem posição. */
  visible: boolean | null
  /** Posição no trecho `[lon, lat]`; `null` sem posição. */
  position: [number, number] | null
  /** Rumo do local até a posição (graus a partir do norte); `null` sem posição. */
  bearingDegrees: number | null
}

export type OccurrenceValidity = 'vigente' | 'prazo_esgotado' | 'rebaixado'

/**
 * Trecho provável (B-23, docs/11 §2): trecho crônico (≥ 3 dias com alagamento em 5 anos) com
 * observação local ativa na estação a até 4 km do ponto médio. Vale enquanto a observação estiver
 * ativa (permanência da estação). A até o raio, leva a cena a ALERTA.
 */
export interface ProbableSegment {
  segmentId: string
  streetName: string
  /** Distância do local ao trecho (m). */
  distanceMeters: number
  withinRadius: boolean
  /** Trecho da via alvo (critério da via citada, DEC-14). */
  onTarget: boolean
  floodDays5y: number
  stationId: string
}

/**
 * Cobertura do local (B-45, docs/11 §7): com que dados o motor por trecho operou.
 * - `prepared`: há trechos preparados (ponto salvo, clique preparado ou coordenada a até 30 m de um
 *   ponto preparado); sem eles, só modelo e observação, e nenhuma ocorrência é posicionada;
 * - `pilotHistory`: a área tem histórico de alagamento nos trechos (base do piloto); sem ele, os
 *   trechos ficam `chronic: null` e o provável não acontece;
 * - `stationWithinRadius`: há estação CGE a até 4 km (catálogo fixo);
 * - `cemadenWithinRadius` (PR 4E): há posto do CEMADEN com leitura recente a até 4 km, lida pela
 *   rotina de evidências (só em tempo real; sem o coletor rodando, `false`).
 * Sem nenhuma das duas, nem observação local nem provável.
 */
export interface SceneCoverage {
  prepared: boolean
  pilotHistory: boolean
  stationWithinRadius: boolean
  cemadenWithinRadius: boolean
}

/** Ocorrência do CGE com a localização e o efeito na cena avaliada (B-18/B-19). */
export interface LocatedFloodingPoint extends FloodingPoint {
  location: LiveOccurrenceLocation
}

/**
 * Observação local de chuva (B-46/B-47): intensidade recente da estação mais próxima (CGE ou posto
 * do CEMADEN, PR 4E) dentro do raio máximo do local, calculada pela rotina de evidências da cidade.
 */
export interface StationObservation {
  /** Id da estação do CGE ou `cemaden:<idestacao>` (posto do CEMADEN, PR 4E). */
  stationId: string
  stationName: string | null
  /** Rede da estação (PR 4E): CGE ou pluviômetro do CEMADEN. */
  network: 'cge' | 'cemaden'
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
  sceneDriver: SceneDriver
  /** Ocorrência visível que só garante ATENÇÃO (B-25); null sem nenhuma. */
  visibleOccurrence: VisibleOccurrence | null
  signals: SceneSignals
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
  sceneDriver: SceneDriver
  visibleOccurrence: VisibleOccurrence | null
  signals: SceneSignals
  display: OohDisplayMessage
  forecast: RegionForecast | null
  officialAlerts: EvaluatedOfficialAlert[]
  flooding: {
    cgeDate: string | null
    activeInZoneCount: number
    impassableInZoneCount: number
    passableInZoneCount: number
    pointsInZone: FloodingPoint[]
    /**
     * Ocorrências que elevam a cena: na cena, as localizadas no trecho a até o raio ou aproximadas
     * no bairro do local (B-18/B-19); nas regiões, as do bairro da região na mesma zona.
     */
    nearbyPoints: FloodingPoint[]
    /**
     * Ocorrências localizadas na área da cena (trecho ou aproximada), com o efeito de cada uma.
     * Vazio nas regiões e nas coordenadas sem cena.
     */
    locatedPoints: LocatedFloodingPoint[]
    /** Trechos prováveis da cena (B-23); vazio sem rotina de evidências, no replay e nas regiões. */
    probableSegments: ProbableSegment[]
    nearbyActiveCount: number
    nearbyImpassableCount: number
    stationRainfall: StationRainfall | null
    /** Observação local usada pelo motor; null sem estação no raio máximo ou sem rotina ativa. */
    stationObservation: StationObservation | null
  }
  /** Cobertura do local (B-45). */
  coverage: SceneCoverage
  sources: {
    forecast: SourceExecutionStatus
    officialAlerts: SourceExecutionStatus
    floodingMonitor: SourceExecutionStatus
  }
}
