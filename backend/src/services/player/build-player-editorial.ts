import type { SourceExecutionStatus } from '../alerts/alert-types.js'
import type { OohAlertDecision } from '../alerts/alert-types.js'
import { listActiveStreets } from '../alerts/occurrence-proximity.js'
import { buildOccurrenceAttentionText } from '../alerts/scene-driver-text.js'
import type { PlayerEditorialContent } from './player-types.js'

export interface BuildPlayerEditorialInput {
  decision: OohAlertDecision
  corridorNameOverride?: string
  hasGeoSampaData: boolean
  /**
   * As vias do local não carregaram (Overpass fora do ar e sem preparação). Sem vias não há como
   * casar ocorrências pelo nome, então a peça não pode afirmar "sem alagamentos" (B-10).
   */
  roadDataUnavailable?: boolean
  sources: {
    forecast: SourceExecutionStatus
    officialAlerts: SourceExecutionStatus
    floodingMonitor: SourceExecutionStatus
    roadGeometry: SourceExecutionStatus
    floodSusceptibility: SourceExecutionStatus
  }
}

function formatBrDate(dateIso: string): string {
  const [year, month, day] = dateIso.split('-')
  return `${day}/${month}/${year}`
}

function buildTelemetryLabels(decision: OohAlertDecision): {
  telemetryModeLabel: string
  telemetryStatusPill: string
} {
  const { temporal } = decision

  if (temporal.mode === 'simulated') {
    return {
      telemetryModeLabel: 'SIMULAÇÃO',
      telemetryStatusPill: 'MODO SIMULADO',
    }
  }

  if (temporal.mode === 'historical' && temporal.date) {
    const brDate = formatBrDate(temporal.date)
    const hhmm = temporal.resolvedTime ?? temporal.time ?? '12:00'
    return {
      telemetryModeLabel: `REPLAY • ${brDate} ${hhmm}`,
      telemetryStatusPill: 'REPLAY HISTÓRICO',
    }
  }

  return {
    telemetryModeLabel: 'TEMPO REAL',
    telemetryStatusPill: 'ATUALIZADO AGORA',
  }
}

function buildSourcesLabel(input: BuildPlayerEditorialInput): string {
  const labels: string[] = []
  const { sources, decision, hasGeoSampaData } = input

  if (sources.floodingMonitor.status === 'ok' || sources.floodingMonitor.status === 'stale') {
    labels.push('CGE-SP')
  }
  if (sources.officialAlerts.status === 'ok' || sources.officialAlerts.status === 'stale') {
    labels.push('INMET')
  }
  if (sources.forecast.status === 'ok' || sources.forecast.status === 'stale') {
    labels.push(decision.temporal.mode === 'historical' ? 'Open-Meteo Histórico' : 'Open-Meteo')
  }
  if (
    hasGeoSampaData ||
    sources.floodSusceptibility.status === 'ok' ||
    sources.floodSusceptibility.status === 'stale'
  ) {
    labels.push('GeoSampa')
  }

  return labels.length > 0 ? `Dados ${labels.join(' / ')}` : 'Dados OSM / Monitoramento OOH'
}

/**
 * Textos do Player (B-04, critérios C1 e C6 do docs/06): escala de horas e linguagem proporcional
 * ao nível e à origem da evidência. ATENÇÃO fala em chuva, nunca em alagamento; só ocorrência
 * próxima (via da cena) cita alagamento.
 */
export function buildPlayerEditorial(input: BuildPlayerEditorialInput): PlayerEditorialContent {
  const { decision, corridorNameOverride } = input
  const corridorName = corridorNameOverride ?? decision.location.name
  const { telemetryModeLabel, telemetryStatusPill } = buildTelemetryLabels(decision)
  const sourcesLabel = buildSourcesLabel(input)

  const activeStreets = listActiveStreets(decision.flooding.nearbyPoints, 2)
  const streetsText = activeStreets.join(' e ')
  const rainProb = decision.forecast
    ? Math.round(decision.forecast.maxRainProbabilityNext2hPercent)
    : null
  const countedAlerts = decision.officialAlerts.filter((alert) => alert.countsForRisk)
  const inmetNote =
    countedAlerts.length > 0 ? ` Aviso INMET de ${countedAlerts[0].title} em vigor.` : ''
  const observation = decision.flooding.stationObservation
  // ATENÇÃO por ocorrência fora do raio ou aproximada no bairro (B-20): texto de alagamento, não de
  // previsão.
  const occurrenceText = buildOccurrenceAttentionText(decision.sceneDriver, decision.signals)

  let headline: string
  let riskWindowLabel: string
  let statusNote: string

  switch (decision.severityLevel) {
    case 3:
      headline = 'ALAGAMENTO INTRANSITÁVEL'
      riskWindowLabel = 'Via com bloqueio por alagamento'
      statusNote =
        activeStreets.length > 0
          ? `${streetsText} intransitável: busque rotas alternativas.`
          : 'Alagamento intransitável registrado na região: busque rotas alternativas.'
      break

    case 2:
      if (occurrenceText) {
        // Provável (B-23): trecho crônico com chuva forte medida agora.
        headline = occurrenceText.headline
        riskWindowLabel = occurrenceText.riskWindowLabel
        statusNote = occurrenceText.message
      } else if (decision.evidenceOrigin === 'observacao') {
        headline = 'ALERTA DE CHUVA INTENSA'
        riskWindowLabel = 'Chuva intensa agora'
        statusNote = 'Chuva intensa agora na região. Evite áreas baixas e redobre a atenção.'
      } else {
        headline = 'ALAGAMENTO REGISTRADO'
        riskWindowLabel = 'Alagamento registrado pelo CGE'
        statusNote =
          activeStreets.length > 0
            ? `Alagamento em ${streetsText}. Redobre a atenção no corredor.`
            : 'Alagamento registrado na região. Redobre a atenção no corredor.'
      }
      break

    case 1:
      if (occurrenceText) {
        headline = occurrenceText.headline
        riskWindowLabel = occurrenceText.riskWindowLabel
        statusNote = occurrenceText.message
      } else if (decision.evidenceOrigin === 'observacao') {
        headline = 'CHUVA FORTE AGORA'
        riskWindowLabel = 'Chuva forte agora na região'
        statusNote = observation
          ? `Chuva forte medida na estação ${observation.stationName ?? observation.stationId}. Monitoramento contínuo do corredor.`
          : 'Chuva forte agora na região. Monitoramento contínuo do corredor.'
      } else {
        headline = 'ATENÇÃO PARA CHUVA FORTE'
        riskWindowLabel = 'Previsão para as próximas horas'
        statusNote =
          rainProb !== null
            ? `Previsão de chuva forte nas próximas horas (${rainProb}% de chance).${inmetNote}`
            : `Previsão de chuva forte na região nas próximas horas.${inmetNote}`
      }
      break

    case 0:
    default:
      headline = 'TRÂNSITO LIVRE • SEM ALAGAMENTOS'
      riskWindowLabel = 'Sem risco no momento'
      statusNote = 'Via sem risco no momento • Monitoramento ativo'
      break
  }

  if (input.roadDataUnavailable) {
    if (decision.severityLevel === 0) {
      headline = 'VIAS INDISPONÍVEIS NO MOMENTO'
      riskWindowLabel = 'Alagamentos nas vias não verificados'
      statusNote =
        'Não foi possível carregar as vias deste local: alagamentos nas vias não foram verificados. Tentando novamente.'
    } else {
      statusNote = `${statusNote} Vias do local indisponíveis: alagamentos nas vias não verificados.`
    }
  }

  return {
    headline,
    corridorName,
    riskWindowLabel,
    statusNote,
    sourcesLabel,
    telemetryModeLabel,
    telemetryStatusPill,
  }
}
