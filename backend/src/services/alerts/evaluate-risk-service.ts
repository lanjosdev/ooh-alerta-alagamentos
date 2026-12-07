import type { FloodingPoint } from '../../providers/flooding-monitor-provider.js'
import type { RegionForecast } from '../../providers/forecast-provider.js'
import type { EvidenceStabilityTracker } from '../evidence/evidence-stability-tracker.js'
import { PROVISIONAL_STABILITY_POLICIES } from '../evidence/provisional-evidence-thresholds.js'
import {
  decideSceneLevel,
  type SceneDriverContext,
  type SceneOccurrence,
} from '../segments/decide-scene-level.js'
import type {
  EvaluatedOfficialAlert,
  EvidenceOrigin,
  LocatedFloodingPoint,
  ProbableSegment,
  SceneDriverKind,
  SceneSignals,
  RiskEvaluation,
  SeverityLabel,
  SeverityLevel,
  SimulationMode,
  StationObservation,
} from './alert-types.js'

export interface EvaluateRiskInput {
  forecast: RegionForecast | null
  officialAlerts: readonly EvaluatedOfficialAlert[]
  /**
   * Ocorrências que elevam o local sem localização no trecho (regiões, `selectNearbyOccurrences`):
   * valem com teto CRÍTICO. Ignoradas quando `locatedOccurrences` vem preenchido.
   */
  nearbyOccurrences: readonly FloodingPoint[]
  /**
   * Cena: ocorrências localizadas nos trechos (B-18/B-19), cada uma com efeito e teto por
   * localização (DEC-11). Substitui `nearbyOccurrences` no nível.
   */
  locatedOccurrences?: readonly LocatedFloodingPoint[]
  /** Trechos prováveis da cena (B-23): crônico + observação local ativa. */
  probableSegments?: readonly ProbableSegment[]
  /** Via alvo e histórico dos trechos da cena, para escolher a via citada (DEC-14). */
  sceneContext?: SceneDriverContext
  /** Observação local da rotina de evidências (B-46/B-47); null sem estação no raio máximo. */
  stationObservation: StationObservation | null
  historicalRiskWeight: number
  simulate?: SimulationMode
  /**
   * Estabilidade por evidência (B-06 v1). Sem ela, os sinais de modelo valem como chegam (consulta
   * histórica por HTTP). A observação local já chega estável da rotina de evidências.
   */
  stability?: EvaluateRiskStability
}

export interface EvaluateRiskStability {
  tracker: EvidenceStabilityTracker
  atMs: number
  /** Chave da célula de previsão (`forecast:<lat>:<lon>`). */
  forecastKey: string
  /** Chave do conjunto de avisos INMET do local (`inmet:<ibge|coord>`). */
  inmetKey: string
}

/**
 * Limiar do modelo de previsão para "chuva forte nas próximas horas" (valor provisório, DEC-22).
 * É o antigo limiar da ATENÇÃO; o antigo limiar de ALERTA por previsão deixou de existir (B-05).
 */
export const FORECAST_STRONG_RAIN_THRESHOLD = {
  minProbabilityPercent: 60,
  minPeakMmPerHour: 5,
} as const

/** Rank INMET a partir do qual um aviso vigente e de chuva vale como modelo (Perigo). */
export const INMET_MODEL_MIN_RANK = 2

const SIMULATION_PRESETS: Record<
  SimulationMode,
  {
    severityLevel: SeverityLevel
    severityLabel: SeverityLabel
    riskScore: number
    reason: string
    evidenceOrigin: EvidenceOrigin | null
    driverKind: SceneDriverKind
    signals: SceneSignals
  }
> = {
  normal: {
    severityLevel: 0,
    severityLabel: 'NORMAL',
    riskScore: 10,
    reason: 'Modo de simulação ativo: cenário NORMAL',
    evidenceOrigin: null,
    driverKind: 'sem_risco',
    signals: { model: false, localObservation: false },
  },
  attention: {
    severityLevel: 1,
    severityLabel: 'ATENCAO',
    riskScore: 45,
    reason: 'Modo de simulação ativo: cenário ATENÇÃO',
    evidenceOrigin: 'previsao',
    driverKind: 'previsao',
    signals: { model: true, localObservation: false },
  },
  alert: {
    severityLevel: 2,
    severityLabel: 'ALERTA',
    riskScore: 75,
    reason: 'Modo de simulação ativo: cenário ALERTA',
    // A simulação não cria ocorrência nem mancha: o texto fala em chuva intensa, não em alagamento.
    evidenceOrigin: 'observacao',
    driverKind: 'chuva_intensa',
    signals: { model: true, localObservation: true },
  },
  critical: {
    severityLevel: 3,
    severityLabel: 'CRITICO',
    riskScore: 95,
    reason: 'Modo de simulação ativo: cenário CRÍTICO',
    evidenceOrigin: 'confirmado',
    driverKind: 'ocorrencia',
    signals: { model: false, localObservation: false },
  },
}

/** Ocorrências como entram na decisão: localizadas (cena) ou do bairro da região (eleva, teto 3). */
function toSceneOccurrences(input: EvaluateRiskInput): SceneOccurrence[] {
  if (input.locatedOccurrences) {
    return input.locatedOccurrences.map(({ location, ...point }) => ({
      point,
      effect: location.effect,
      ceiling: location.ceiling,
      quality: location.quality === 'fora_do_piloto' ? null : location.quality,
      distanceMeters: location.distanceMeters,
      segmentIds: location.segmentIds,
    }))
  }
  return input.nearbyOccurrences.map((point) => ({
    point,
    effect: 'eleva',
    ceiling: 3,
    quality: null,
    distanceMeters: null,
    segmentIds: [],
  }))
}

const SEVERITY_LABELS: Record<SeverityLevel, SeverityLabel> = {
  0: 'NORMAL',
  1: 'ATENCAO',
  2: 'ALERTA',
  3: 'CRITICO',
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function getSeverityLabel(level: SeverityLevel): SeverityLabel {
  return SEVERITY_LABELS[level]
}

/** O modelo de previsão indica chuva forte nas próximas horas (sinal bruto, antes da estabilidade). */
export function isForecastStrongRain(forecast: RegionForecast | null): boolean {
  if (!forecast) {
    return false
  }
  return (
    forecast.maxRainProbabilityNext2hPercent >= FORECAST_STRONG_RAIN_THRESHOLD.minProbabilityPercent &&
    forecast.peakRainIntensityNext2hMmPerHour >= FORECAST_STRONG_RAIN_THRESHOLD.minPeakMmPerHour
  )
}

/** A observação vale como local: estação no raio máximo, fora de quarentena e com chuva forte estável. */
export function isLocalObservationActive(observation: StationObservation | null): boolean {
  return observation !== null && !observation.quarantined && observation.stableLevel >= 1
}

/**
 * Motor de risco por classes de evidência (B-05, critério C4 do docs/06 e docs/11 §1 e §3):
 * - **Modelo** (previsão Open-Meteo ou aviso INMET vigente, de chuva e grau Perigo ou acima):
 *   sozinho leva no máximo a ATENÇÃO; previsão + INMET continuam sendo um só modelo.
 *   "Perigo Potencial" só reforça o texto.
 * - **Observação local** (estação no raio máximo, intensidade recente): sozinha leva a ATENÇÃO;
 *   com o modelo, a ALERTA.
 * - **Ocorrência próxima**: transitável leva a ALERTA, intransitável a CRÍTICO.
 * - **Estática** (peso histórico): só entra no `riskScore`, nunca no nível.
 */
export class EvaluateRiskService {
  execute(input: EvaluateRiskInput): RiskEvaluation {
    if (input.simulate) {
      const preset = SIMULATION_PRESETS[input.simulate]
      return {
        severityLevel: preset.severityLevel,
        severityLabel: preset.severityLabel,
        triggerOverride: preset.severityLevel >= 1,
        riskScore: preset.riskScore,
        simulated: true,
        reasons: [preset.reason],
        evidenceOrigin: preset.evidenceOrigin,
        sceneDriver: {
          kind: preset.driverKind,
          streetName: null,
          otherStreetsCount: 0,
          locationQuality: null,
          distanceMeters: null,
          neighborhood: null,
          startedAt: null,
          passable: null,
        },
        signals: preset.signals,
      }
    }

    const prob2h = input.forecast?.maxRainProbabilityNext2hPercent ?? 0
    const peak2h = input.forecast?.peakRainIntensityNext2hMmPerHour ?? 0
    const countedAlerts = input.officialAlerts.filter((alert) => alert.countsForRisk)
    const highestInmetRank = countedAlerts.reduce(
      (maxRank, alert) => Math.max(maxRank, alert.severityRank),
      0,
    )

    const rawForecastSignal = isForecastStrongRain(input.forecast)
    const rawInmetSignal = highestInmetRank >= INMET_MODEL_MIN_RANK
    const { stability } = input
    const forecastSignal = stability
      ? stability.tracker.observe(
          stability.forecastKey,
          rawForecastSignal ? 1 : 0,
          stability.atMs,
          PROVISIONAL_STABILITY_POLICIES.forecast,
        ) >= 1
      : rawForecastSignal
    const inmetSignal = stability
      ? stability.tracker.observe(
          stability.inmetKey,
          rawInmetSignal ? 1 : 0,
          stability.atMs,
          PROVISIONAL_STABILITY_POLICIES.inmet,
        ) >= 1
      : rawInmetSignal
    const modelSignal = forecastSignal || inmetSignal
    const observationSignal = isLocalObservationActive(input.stationObservation)

    const reasons: string[] = []
    const decision = decideSceneLevel({
      signals: { model: modelSignal, localObservation: observationSignal },
      occurrences: toSceneOccurrences(input),
      probableSegments: input.probableSegments,
      context: input.sceneContext,
    })
    const { elevating, attentionOnly } = decision
    const activeImpassable = elevating.filter((entry) => !entry.point.passable)
    const activePassable = elevating.filter((entry) => entry.point.passable)

    if (forecastSignal) {
      reasons.push(
        rawForecastSignal
          ? `Modelo: previsão de chuva forte nas próximas horas (${Math.round(prob2h)}% de chance, pico de ${peak2h.toFixed(1)} mm/h)`
          : 'Modelo: previsão de chuva forte mantida pela estabilidade (histerese)',
      )
    } else if (rawForecastSignal) {
      reasons.push('Previsão de chuva forte aguardando confirmação (estabilidade)')
    }
    if (inmetSignal) {
      reasons.push(
        rawInmetSignal
          ? `Modelo: aviso INMET de chuva vigente (rank ${highestInmetRank})`
          : 'Modelo: aviso INMET de chuva mantido pela estabilidade (histerese)',
      )
    } else if (highestInmetRank === 1) {
      reasons.push('Aviso INMET de chuva vigente em grau Perigo Potencial (só reforça o texto)')
    }
    const observation = input.stationObservation
    if (observationSignal && observation) {
      reasons.push(
        `Observação local: chuva forte agora na estação ${observation.stationName ?? observation.stationId} (${(observation.effectiveMmPerHour ?? 0).toFixed(1)} mm/h, a ${(observation.distanceMeters / 1000).toFixed(1)} km)`,
      )
    } else if (observation?.quarantined) {
      reasons.push(
        `Leitura da estação ${observation.stationName ?? observation.stationId} em quarentena (aguarda confirmação)`,
      )
    }

    if (modelSignal && observationSignal) {
      reasons.push('Modelo corroborado por observação local')
    }
    const probableInRadius = (input.probableSegments ?? []).filter((segment) => segment.withinRadius)
    if (probableInRadius.length >= 1) {
      reasons.push(
        `Provável: ${probableInRadius.length} trecho(s) crônico(s) com chuva forte medida agora perto do local`,
      )
    }
    const expired = (input.locatedOccurrences ?? []).filter(
      (point) => point.active && point.location.validity !== 'vigente',
    )
    if (expired.length >= 1) {
      reasons.push(
        `${expired.length} alagamento(s) com validade reduzida (mais de 6 h desde o início ou estação sem chuva)`,
      )
    }
    // Confirmado no trecho fora do raio (visível) ou aproximado no bairro: no mínimo e no máximo
    // ATENÇÃO (DEC-11).
    if (attentionOnly.length >= 1) {
      reasons.push(`${attentionOnly.length} alagamento(s) ativo(s) visível(is) fora do raio ou sem posição no bairro do local`)
    }

    if (activePassable.length >= 1) {
      reasons.push(`${activePassable.length} alagamento(s) ativo(s) e transitável(is) perto do local`)
    }
    if (activeImpassable.length >= 1) {
      reasons.push(`${activeImpassable.length} alagamento(s) ativo(s) e intransitável(is) perto do local`)
    }
    const severityLevel = decision.level

    if (reasons.length === 0) {
      reasons.push('Condições meteorológicas e viárias dentro da normalidade')
    }

    const weight = clamp(input.historicalRiskWeight, 0, 1)
    let riskScore: number

    if (severityLevel === 3) {
      const intensityBonus = activeImpassable.length * 3 + activePassable.length * 2
      riskScore = clamp(85 + Math.round(weight * 8) + Math.min(7, intensityBonus), 85, 100)
    } else if (severityLevel === 2) {
      const intensityBonus =
        activePassable.length * 4 + (observationSignal ? 5 : 0) + (modelSignal ? 5 : 0)
      riskScore = clamp(60 + Math.round(weight * 10) + Math.min(14, intensityBonus), 60, 84)
    } else if (severityLevel === 1) {
      const intensityBonus =
        Math.round((prob2h / 100) * 10) + (inmetSignal ? 7 : 0) + (observationSignal ? 5 : 0)
      riskScore = clamp(30 + Math.round(weight * 12) + Math.min(17, intensityBonus), 30, 59)
    } else {
      riskScore = clamp(
        Math.round(weight * 10 + (prob2h / 100) * 12 + (highestInmetRank === 1 ? 3 : 0)),
        0,
        29,
      )
    }

    return {
      severityLevel,
      severityLabel: getSeverityLabel(severityLevel),
      triggerOverride: severityLevel >= 1,
      riskScore,
      simulated: false,
      reasons,
      evidenceOrigin: decision.origin,
      sceneDriver: decision.driver,
      signals: { model: modelSignal, localObservation: observationSignal },
    }
  }
}
