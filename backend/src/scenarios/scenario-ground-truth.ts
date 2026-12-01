import { parseCgeTimeWindow } from '../providers/cge-sp/cge-sp-time-window.js'
import type { FloodingPoint } from '../providers/flooding-monitor-provider.js'
import type { OohAsset } from '../repositories/ooh-asset-repository.js'
import { collectProximityStreetNames } from '../services/points/proximity-street-names.js'
import { normalizeStreetName, streetsMatch } from '../utils/street-name.js'
import type { NearbyOccurrence } from './scenario-metrics.js'

function normalizeZone(zone: string): string {
  return zone
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Ocorrências do dia "próximas" do ponto pela regra provisória (corredor alvo, via com trecho a até o
 * raio de proximidade ou apelido, **na mesma zona do CGE**), com a janela oficial do CGE. A exigência da zona evita contar ocorrências a
 * quilômetros numa via longa (ex.: Av. das Nações Unidas em Santo Amaro para o ponto da Cidade
 * Jardim). Sem horário legível, a ocorrência fica de fora (não há como medir).
 */
export function findNearbyOccurrences(
  asset: OohAsset,
  points: FloodingPoint[],
  proximityRadiusMeters?: number,
): NearbyOccurrence[] {
  const assetStreets = collectProximityStreetNames(asset, proximityRadiusMeters)
  const assetZone = normalizeZone(asset.zone)
  const nearby: NearbyOccurrence[] = []

  for (const point of points) {
    if (normalizeZone(point.zone) !== assetZone) {
      continue
    }
    const normalizedStreet = normalizeStreetName(point.street)
    if (!assetStreets.some((street) => streetsMatch(street, normalizedStreet))) {
      continue
    }
    const window = parseCgeTimeWindow(point.timeWindow, { isToday: false })
    if (!window) {
      continue
    }
    nearby.push({
      street: point.street,
      startMinute: window.startMinutes,
      endMinute: window.endMinutes,
      impassable: !point.passable,
    })
  }

  return nearby.sort((a, b) => a.startMinute - b.startMinute)
}
