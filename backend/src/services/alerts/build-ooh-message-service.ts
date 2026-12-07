import type { FloodingPoint } from '../../providers/flooding-monitor-provider.js'
import type { RegionForecast } from '../../providers/forecast-provider.js'
import type { EvaluatedOfficialAlert, OohDisplayMessage, RiskEvaluation } from './alert-types.js'
import { listActiveStreets } from './occurrence-proximity.js'
import { buildOccurrenceAttentionText } from './scene-driver-text.js'

export interface BuildOohMessageInput {
  locationName: string
  zone: string | null
  evaluation: RiskEvaluation
  forecast: RegionForecast | null
  /** Só as ocorrências próximas entram no texto (as demais da zona ficam na aba técnica). */
  nearbyOccurrences: readonly FloodingPoint[]
  officialAlerts: readonly EvaluatedOfficialAlert[]
}

/**
 * Textos da peça e dos feeds (B-04, critérios C1 e C6 do docs/06):
 * - escala de horas ("nas próximas horas"), nunca minutos nem horário exato;
 * - linguagem proporcional ao nível e à origem: ATENÇÃO fala em chuva, nunca em alagamento;
 *   ALERTA por chuva observada não cita via alagada; só ocorrência real cita alagamento.
 */
export class BuildOohMessageService {
  execute(input: BuildOohMessageInput): OohDisplayMessage {
    const { locationName, zone, evaluation, forecast, nearbyOccurrences } = input
    const countedAlerts = input.officialAlerts.filter((alert) => alert.countsForRisk)
    const activeStreets = listActiveStreets(nearbyOccurrences, 2)
    const streetsText = activeStreets.join(' e ')
    const rainProb = forecast ? Math.round(forecast.maxRainProbabilityNext2hPercent) : null
    const probabilityNote =
      rainProb !== null ? ` Chance de chuva nas próximas horas: ${rainProb}%.` : ''
    const inmetNote =
      countedAlerts.length > 0
        ? ` Aviso INMET de ${countedAlerts[0].title} (${countedAlerts[0].severity}) em vigor.`
        : ''

    // ATENÇÃO por ocorrência fora do raio ou aproximada no bairro (B-20); ALERTA do provável (B-23).
    const occurrenceText = buildOccurrenceAttentionText(evaluation.sceneDriver, evaluation.signals)
    let headline: string
    let message: string

    switch (evaluation.severityLevel) {
      case 3:
        headline = `ALAGAMENTO INTRANSITÁVEL — ${locationName}`
        message =
          activeStreets.length > 0
            ? `${streetsText} com alagamento intransitável: busque rotas alternativas.`
            : `Alagamento intransitável registrado na região de ${locationName}: busque rotas alternativas.`
        break

      case 2:
        if (occurrenceText) {
          // Provável (B-23): trecho crônico com chuva forte medida agora.
          headline = `${occurrenceText.headline} — ${locationName}`
          message = occurrenceText.message
        } else if (evaluation.evidenceOrigin === 'observacao') {
          headline = `ALERTA DE CHUVA INTENSA — ${locationName}`
          message = `Chuva intensa agora na região de ${locationName}. Evite áreas baixas e redobre a atenção no trânsito.`
        } else {
          headline = `ALAGAMENTO REGISTRADO — ${locationName}`
          message =
            activeStreets.length > 0
              ? `Alagamento registrado pelo CGE em ${streetsText}. Redobre a atenção no trânsito.`
              : `Alagamento registrado na região de ${locationName}. Redobre a atenção no trânsito.`
        }
        break

      case 1:
        if (occurrenceText) {
          headline = `${occurrenceText.headline} — ${locationName}`
          message = occurrenceText.message
        } else if (evaluation.evidenceOrigin === 'observacao') {
          headline = `CHUVA FORTE AGORA — ${locationName}`
          message = `Chuva forte agora na região de ${locationName}. Atenção no trânsito.${inmetNote}`
        } else {
          headline = `ATENÇÃO PARA CHUVA FORTE — ${locationName}`
          message = `Previsão de chuva forte na região de ${locationName} nas próximas horas.${inmetNote}${probabilityNote}`
        }
        break

      case 0:
      default:
        headline = `TEMPO ESTÁVEL — ${locationName}`
        message =
          rainProb !== null
            ? `Sem alertas para ${locationName}.${probabilityNote}`
            : `Sem alertas ativos para ${locationName}.`
        break
    }

    const subtextParts = [
      zone ? `${locationName} (${zone})` : locationName,
      `Nível ${evaluation.severityLabel} (${evaluation.riskScore}/100)`,
    ]

    if (evaluation.severityLevel >= 2 && activeStreets.length > 0) {
      subtextParts.push(`CGE-SP: ${activeStreets.join(', ')}`)
    }
    if (evaluation.simulated) {
      subtextParts.push('SIMULAÇÃO')
    }

    return {
      headline,
      message,
      subtext: subtextParts.join(' • '),
    }
  }
}
