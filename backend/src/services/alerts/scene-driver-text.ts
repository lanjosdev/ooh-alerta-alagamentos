import type { SceneDriver, SceneSignals } from './alert-types.js'

/** Distância em km com uma casa decimal e vírgula ("1,2"). */
export function formatDistanceKm(distanceMeters: number): string {
  return (Math.round(distanceMeters / 100) / 10).toFixed(1).replace('.', ',')
}

/** "e outra via" / "e outras N vias" (conta vias, não trechos; DEC-14). */
function otherStreetsSuffix(count: number): string {
  if (count <= 0) {
    return ''
  }
  return count === 1 ? ' e outra via' : ` e outras ${count} vias`
}

/** "(CGE, desde 15:38)": diz desde quando, nunca até quando. */
function sourceNote(driver: SceneDriver): string {
  return driver.startedAt ? `(CGE, desde ${driver.startedAt})` : '(CGE)'
}

const FORECAST_NOTE = ' Previsão de chuva forte nas próximas horas.'

export interface OccurrenceAttentionText {
  headline: string
  riskWindowLabel: string
  message: string
}

/**
 * Textos da ATENÇÃO por ocorrência (B-20, docs/11 §4), lidos do motivo da cena:
 * - **no trecho, fora do raio:** "ALAGAMENTO A 1,2 KM"; "Alagamento na Av. X (CGE, desde 15:38)."
 *   e, com previsão, "Previsão de chuva forte nas próximas horas.";
 * - **aproximada no bairro:** "ALAGAMENTO REGISTRADO"; "Alagamento na Av. X, região de Pinheiros
 *   (CGE, desde 15:38).", nunca com distância (não há posição);
 * - **provável (ALERTA, B-23):** "CHUVA INTENSA AGORA"; "R. X costuma alagar: evite." ou "R. X e
 *   outras 2 vias costumam alagar: evite.", sem previsão e sem "nas próximas horas" (o risco
 *   presente fica só no mapa).
 * "Nas próximas horas" só acompanha a previsão, nunca o alagamento nem o provável. Devolve null
 * fora desses três motivos (os demais textos seguem como estão até o B-24).
 */
export function buildOccurrenceAttentionText(
  driver: SceneDriver,
  signals: SceneSignals,
): OccurrenceAttentionText | null {
  if (!driver.streetName) {
    return null
  }
  const forecast = signals.model ? FORECAST_NOTE : ''
  const streets = `${driver.streetName}${otherStreetsSuffix(driver.otherStreetsCount)}`

  if (driver.kind === 'ocorrencia_fora_do_raio' && driver.distanceMeters !== null) {
    return {
      headline: `ALAGAMENTO A ${formatDistanceKm(driver.distanceMeters)} KM`,
      riskWindowLabel: 'Alagamento registrado pelo CGE',
      message: `Alagamento na ${streets} ${sourceNote(driver)}.${forecast}`,
    }
  }
  if (driver.kind === 'provavel') {
    const verb = driver.otherStreetsCount > 0 ? 'costumam alagar' : 'costuma alagar'
    return {
      headline: 'CHUVA INTENSA AGORA',
      riskWindowLabel: 'Chuva intensa agora',
      message: `${streets} ${verb}: evite.`,
    }
  }
  if (driver.kind === 'ocorrencia_aproximada') {
    const region = driver.neighborhood ? `, região de ${driver.neighborhood}` : ''
    return {
      headline: 'ALAGAMENTO REGISTRADO',
      riskWindowLabel: 'Alagamento registrado pelo CGE',
      message: `Alagamento na ${streets}${region} ${sourceNote(driver)}.${forecast}`,
    }
  }
  return null
}
