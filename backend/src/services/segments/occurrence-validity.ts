import { parseCgeTimeWindow } from '../../providers/cge-sp/cge-sp-time-window.js'
import type { LocatedFloodingPoint, SeverityLevel } from '../alerts/alert-types.js'
import { PROVISIONAL_VALIDITY_THRESHOLDS } from '../evidence/provisional-evidence-thresholds.js'

export interface OccurrenceValidityInput {
  /** Hora local da cena em minutos desde 00:00 (São Paulo). */
  referenceMinutes: number
  /**
   * Há quanto tempo a estação do local está sem chuva (min). null sem dado (replay, reinício ou
   * estação fora do ar): aí nada é rebaixado.
   */
  dryMinutes: number | null
}

const THRESHOLDS = PROVISIONAL_VALIDITY_THRESHOLDS

/** Minutos desde o início registrado pelo CGE; null sem horário ou com início depois da cena. */
export function occurrenceAgeMinutes(timeWindow: string | null, referenceMinutes: number): number | null {
  const window = parseCgeTimeWindow(timeWindow)
  if (!window) {
    return null
  }
  const age = referenceMinutes - window.startMinutes
  return age >= 0 ? age : null
}

function grade(point: LocatedFloodingPoint): SeverityLevel {
  return point.passable ? 2 : 3
}

/**
 * Validade do confirmado (B-44, DEC-22), sobre as ocorrências já localizadas, antes da decisão:
 * - **prazo máximo:** mais de 6 h desde o início do CGE → teto ATENÇÃO (`atencao`), e a ocorrência
 *   continua visível, pintada e citada;
 * - **rebaixamento:** mais de 2 h e estação sem chuva há 60 min → o teto cai um nível (CRÍTICO →
 *   ALERTA; ALERTA → ATENÇÃO).
 * Nunca tira uma ocorrência ativa da cena: o piso é ATENÇÃO, e o que só garantia ATENÇÃO ou ficava
 * na aba técnica não muda. Sem horário do CGE, a ocorrência fica vigente.
 */
export function applyOccurrenceValidity(
  points: readonly LocatedFloodingPoint[],
  input: OccurrenceValidityInput,
): LocatedFloodingPoint[] {
  return points.map((point) => {
    if (!point.active || point.location.effect !== 'eleva') {
      return point
    }
    const age = occurrenceAgeMinutes(point.timeWindow, input.referenceMinutes)
    if (age === null) {
      return point
    }
    if (age > THRESHOLDS.confirmedMaxMinutes) {
      return {
        ...point,
        location: { ...point.location, ceiling: 1, effect: 'atencao', validity: 'prazo_esgotado' },
      }
    }
    const dry =
      input.dryMinutes !== null && input.dryMinutes >= THRESHOLDS.downgradeDryMinutes
    if (age > THRESHOLDS.downgradeMinAgeMinutes && dry) {
      const reached = Math.min(grade(point), point.location.ceiling)
      const ceiling = Math.max(1, reached - 1) as SeverityLevel
      return {
        ...point,
        location: {
          ...point.location,
          ceiling,
          effect: ceiling <= 1 ? 'atencao' : 'eleva',
          validity: 'rebaixado',
        },
      }
    }
    return point
  })
}
