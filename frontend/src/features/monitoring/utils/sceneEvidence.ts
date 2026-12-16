import type { LiveOccurrenceLocation, SceneDriver } from '@/types/alerts'
import type { RoadFloodFeature, SegmentState } from '@/types/player'

/** Ordem de gravidade dos estados (DEC-14): confirmado → provável → risco → sem risco. */
export const SEGMENT_STATE_ORDER: readonly SegmentState[] = [
  'confirmado_intransitavel',
  'confirmado_transitavel',
  'provavel',
  'risco_alto',
  'risco_moderado',
  'sem_risco',
]

export const SEGMENT_STATE_LABELS: Readonly<Record<SegmentState, string>> = {
  confirmado_intransitavel: 'Confirmado intransitável',
  confirmado_transitavel: 'Confirmado transitável',
  provavel: 'Provável',
  risco_alto: 'Risco alto',
  risco_moderado: 'Risco moderado',
  sem_risco: 'Sem risco',
}

export const SCENE_DRIVER_LABELS: Readonly<Record<SceneDriver['kind'], string>> = {
  ocorrencia: 'Ocorrência no raio',
  ocorrencia_fora_do_raio: 'Ocorrência visível que só garante ATENÇÃO',
  ocorrencia_aproximada: 'Ocorrência aproximada no bairro',
  provavel: 'Provável (trecho crônico com chuva forte agora)',
  chuva_intensa: 'Chuva intensa (modelo + observação local)',
  chuva_agora: 'Chuva forte medida agora',
  previsao: 'Previsão de chuva forte',
  sem_risco: 'Sem risco',
}

const QUALITY_LABELS: Readonly<Record<LiveOccurrenceLocation['quality'], string>> = {
  trecho: 'No trecho',
  aproximada: 'Aproximada',
  fora_do_piloto: 'Fora do piloto',
}

const EFFECT_LABELS: Readonly<Record<LiveOccurrenceLocation['effect'], string>> = {
  eleva: 'Eleva a cena',
  atencao: 'Garante ATENÇÃO',
  tecnica: 'Só aba técnica',
}

const VALIDITY_LABELS: Readonly<Record<LiveOccurrenceLocation['validity'], string>> = {
  vigente: 'Vigente',
  prazo_esgotado: 'Prazo esgotado (6 h)',
  rebaixado: 'Rebaixada (estação sem chuva)',
}

export function qualityLabel(quality: LiveOccurrenceLocation['quality']): string {
  return QUALITY_LABELS[quality]
}

export function effectLabel(effect: LiveOccurrenceLocation['effect']): string {
  return EFFECT_LABELS[effect]
}

export function validityLabel(validity: LiveOccurrenceLocation['validity']): string {
  return VALIDITY_LABELS[validity]
}

/** Distância curta para a aba técnica: "80 m", "1,2 km"; "—" sem posição. */
export function formatDistanceMeters(distanceMeters: number | null | undefined): string {
  if (distanceMeters === null || distanceMeters === undefined) {
    return '—'
  }
  if (distanceMeters < 1000) {
    return `${Math.round(distanceMeters)} m`
  }
  return `${(Math.round(distanceMeters / 100) / 10).toFixed(1).replace('.', ',')} km`
}

const CARDINALS = ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO'] as const

/** Rumo em graus com o ponto cardeal em português ("45° NE"); "—" sem posição. */
export function formatBearing(bearingDegrees: number | null | undefined): string {
  if (bearingDegrees === null || bearingDegrees === undefined) {
    return '—'
  }
  const normalized = ((bearingDegrees % 360) + 360) % 360
  const cardinal = CARDINALS[Math.round(normalized / 45) % CARDINALS.length]
  return `${Math.round(normalized)}° ${cardinal}`
}

/** Sim, Não ou "—" quando o campo não existe ou não se aplica. */
export function formatFlag(value: boolean | null | undefined): string {
  if (value === null || value === undefined) {
    return '—'
  }
  return value ? 'Sim' : 'Não'
}

/** Contagem de trechos por estado, na ordem de gravidade, só com os estados presentes. */
export function countSegmentStates(
  features: readonly RoadFloodFeature[],
): Array<{ state: SegmentState; count: number }> {
  const counts = new Map<SegmentState, number>()
  for (const feature of features) {
    const state = feature.properties.segmentState
    if (state) {
      counts.set(state, (counts.get(state) ?? 0) + 1)
    }
  }
  return SEGMENT_STATE_ORDER.filter((state) => counts.has(state)).map((state) => ({
    state,
    count: counts.get(state) ?? 0,
  }))
}
