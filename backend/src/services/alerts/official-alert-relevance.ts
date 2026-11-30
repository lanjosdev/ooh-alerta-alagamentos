import {
  isRainRelatedInmetEvent,
  parseInmetDateTime,
} from '../../providers/inmet/inmet-event-types.js'
import type { OfficialWeatherAlert } from '../../providers/official-alerts-provider.js'
import type { EvaluatedOfficialAlert } from './alert-types.js'

/**
 * Vigência (B-02, C2): o aviso só conta dentro da janela `inicio`–`fim`. A checagem é feita no
 * momento da avaliação, e não no provider, porque a resposta do INMET fica em cache.
 * Sem `inicio` ou `fim` legível, o aviso não conta.
 */
export function isOfficialAlertInEffect(alert: OfficialWeatherAlert, now: Date): boolean {
  const startsAtMs = parseInmetDateTime(alert.startsAt)
  const endsAtMs = parseInmetDateTime(alert.endsAt)
  if (startsAtMs === null || endsAtMs === null) {
    return false
  }
  const nowMs = now.getTime()
  return nowMs >= startsAtMs && nowMs <= endsAtMs
}

/**
 * Anota cada aviso com vigência (B-02) e pertinência (B-03). Todos seguem no payload (aba técnica),
 * mas só os que têm `countsForRisk` entram no motor e nos textos da peça.
 */
export function evaluateOfficialAlerts(
  alerts: readonly OfficialWeatherAlert[],
  now: Date,
): EvaluatedOfficialAlert[] {
  return alerts.map((alert) => {
    const inEffect = isOfficialAlertInEffect(alert, now)
    const rainRelated = isRainRelatedInmetEvent(alert.title)
    return { ...alert, inEffect, rainRelated, countsForRisk: inEffect && rainRelated }
  })
}
