import type { SeverityLevel } from '../services/alerts/alert-types.js'
import type { ScenarioThresholds } from './provisional-thresholds.js'

export interface ScenarioStep {
  /** Minuto do dia (fuso de São Paulo). */
  minute: number
  severityLevel: SeverityLevel
}

/** Ocorrência do CGE considerada próxima do ponto (regra provisória de proximidade). */
export interface NearbyOccurrence {
  street: string
  startMinute: number
  endMinute: number
  impassable: boolean
}

export interface ScenarioAssetMetrics {
  assetId: string
  cgeMonitored: boolean
  steps: number
  /** Passos em ATENÇÃO ou acima (base do cansaço de alerta). */
  attentionOrAboveSteps: number
  fatiguePercent: number
  alertEpisodes: number
  occurrences: number
  hits: number
  misses: number
  /** Só conta onde o CGE monitora (subnotificação). */
  falseAlarms: number
  /** Antecedência de cada acerto: início da ocorrência − primeiro alerta (min; ≤ 0 = depois). */
  leadTimesMinutes: number[]
}

interface AlertEpisode {
  startMinute: number
  endMinute: number
}

function toAlertEpisodes(steps: ScenarioStep[], thresholds: ScenarioThresholds): AlertEpisode[] {
  const episodes: AlertEpisode[] = []
  let current: AlertEpisode | null = null

  for (const step of [...steps].sort((a, b) => a.minute - b.minute)) {
    if (step.severityLevel >= thresholds.alertLevel) {
      if (current && step.minute - current.endMinute <= thresholds.stepMinutes) {
        current.endMinute = step.minute
      } else {
        current = { startMinute: step.minute, endMinute: step.minute }
        episodes.push(current)
      }
    } else {
      current = null
    }
  }

  return episodes
}

/**
 * Métricas do docs/11 §8 para um ponto num dia de replay:
 * - acerto: alerta entre X antes e a tolerância de registro depois do início da ocorrência;
 * - alerta perdido: ocorrência próxima sem esse alerta;
 * - falso alarme: episódio de alerta sem ocorrência próxima ativa até Z depois do seu início;
 * - cansaço: % dos passos em ATENÇÃO ou acima.
 */
export function computeScenarioAssetMetrics(input: {
  assetId: string
  cgeMonitored: boolean
  steps: ScenarioStep[]
  occurrences: NearbyOccurrence[]
  thresholds: ScenarioThresholds
}): ScenarioAssetMetrics {
  const { steps, occurrences, thresholds } = input
  const alertMinutes = steps
    .filter((step) => step.severityLevel >= thresholds.alertLevel)
    .map((step) => step.minute)
    .sort((a, b) => a - b)

  let hits = 0
  let misses = 0
  const leadTimesMinutes: number[] = []

  for (const occurrence of occurrences) {
    const firstAlert = alertMinutes.find(
      (minute) =>
        minute >= occurrence.startMinute - thresholds.hitLeadWindowMinutes &&
        minute <= occurrence.startMinute + thresholds.registrationToleranceMinutes,
    )
    if (firstAlert === undefined) {
      misses += 1
    } else {
      hits += 1
      leadTimesMinutes.push(occurrence.startMinute - firstAlert)
    }
  }

  const episodes = toAlertEpisodes(steps, thresholds)
  const falseAlarms = input.cgeMonitored
    ? episodes.filter(
        (episode) =>
          !occurrences.some(
            (occurrence) =>
              occurrence.startMinute <= episode.startMinute + thresholds.falseAlarmWindowMinutes &&
              occurrence.endMinute >= episode.startMinute - thresholds.registrationToleranceMinutes,
          ),
      ).length
    : 0

  const attentionOrAboveSteps = steps.filter(
    (step) => step.severityLevel >= thresholds.attentionLevel,
  ).length

  return {
    assetId: input.assetId,
    cgeMonitored: input.cgeMonitored,
    steps: steps.length,
    attentionOrAboveSteps,
    fatiguePercent: steps.length === 0 ? 0 : Math.round((attentionOrAboveSteps / steps.length) * 1000) / 10,
    alertEpisodes: episodes.length,
    occurrences: occurrences.length,
    hits,
    misses,
    falseAlarms,
    leadTimesMinutes,
  }
}

export interface ScenarioTotals {
  steps: number
  attentionOrAboveSteps: number
  fatiguePercent: number
  alertEpisodes: number
  occurrences: number
  hits: number
  misses: number
  falseAlarms: number
}

export function sumScenarioMetrics(metrics: ScenarioAssetMetrics[]): ScenarioTotals {
  const totals = metrics.reduce(
    (acc, item) => ({
      steps: acc.steps + item.steps,
      attentionOrAboveSteps: acc.attentionOrAboveSteps + item.attentionOrAboveSteps,
      alertEpisodes: acc.alertEpisodes + item.alertEpisodes,
      occurrences: acc.occurrences + item.occurrences,
      hits: acc.hits + item.hits,
      misses: acc.misses + item.misses,
      falseAlarms: acc.falseAlarms + item.falseAlarms,
    }),
    { steps: 0, attentionOrAboveSteps: 0, alertEpisodes: 0, occurrences: 0, hits: 0, misses: 0, falseAlarms: 0 },
  )
  return {
    ...totals,
    fatiguePercent:
      totals.steps === 0 ? 0 : Math.round((totals.attentionOrAboveSteps / totals.steps) * 1000) / 10,
  }
}
