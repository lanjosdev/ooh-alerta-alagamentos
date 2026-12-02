import type { CgeHistoryRange, CgeHistoryRepository } from '../../repositories/cge-history-repository.js'
import type {
  CgeOccurrenceLocationRepository,
  StoredOccurrenceLocation,
} from '../../repositories/cge-occurrence-location-repository.js'
import type { OohAsset, OohAssetRepository } from '../../repositories/ooh-asset-repository.js'
import { computeContentHash } from '../../storage/content-hash.js'
import {
  locateCgeOccurrence,
  LOCATOR_VERSION,
  PilotRoadIndex,
  type OccurrenceLocationQuality,
} from './locate-cge-occurrence.js'

export interface LocateHistoricalOccurrencesDependencies {
  historyRepository: CgeHistoryRepository
  locationRepository: CgeOccurrenceLocationRepository
  oohAssetRepository: OohAssetRepository
  nowFn?: () => Date
}

export interface LocateHistoricalOccurrencesOptions extends CgeHistoryRange {
  /** Relocaliza mesmo as ocorrências já localizadas com a versão e os pontos atuais. */
  force?: boolean
}

export interface LocateHistoricalOccurrencesResult {
  occurrences: number
  located: number
  skipped: number
  byQuality: Record<OccurrenceLocationQuality, number>
}

/** Identifica o conjunto de pontos preparados usado na localização (id + preparação). */
export function buildPointsFingerprint(assets: readonly OohAsset[]): string {
  const parts = assets
    .filter((asset) => asset.preparation)
    .map((asset) => `${asset.id}@${asset.preparation?.preparedAt ?? ''}`)
    .sort()
  return computeContentHash(parts.join('|'))
}

/**
 * Localiza as ocorrências do histórico do CGE nas áreas dos pontos preparados (B-14, DEC-19).
 * Só refaz as que ainda não têm posição, as de outra versão do método e as localizadas com
 * outro conjunto de pontos.
 */
export class LocateHistoricalOccurrencesService {
  private readonly nowFn: () => Date

  constructor(private readonly deps: LocateHistoricalOccurrencesDependencies) {
    this.nowFn = deps.nowFn ?? (() => new Date())
  }

  async execute(options: LocateHistoricalOccurrencesOptions = {}): Promise<LocateHistoricalOccurrencesResult> {
    const assets = await this.deps.oohAssetRepository.listAll()
    const fingerprint = buildPointsFingerprint(assets)
    const index = new PilotRoadIndex(assets)

    const occurrences = await this.deps.historyRepository.listOccurrences({
      from: options.from,
      to: options.to,
    })
    const existing = new Map(
      (await this.deps.locationRepository.listLocations()).map((location) => [
        location.occurrenceKey,
        location,
      ]),
    )

    const locatedAt = this.nowFn().toISOString()
    const byQuality: Record<OccurrenceLocationQuality, number> = {
      trecho: 0,
      aproximada: 0,
      fora_do_piloto: 0,
    }
    const toSave: StoredOccurrenceLocation[] = []

    for (const occurrence of occurrences) {
      const previous = existing.get(occurrence.occurrenceKey)
      const upToDate =
        previous &&
        previous.locatorVersion === LOCATOR_VERSION &&
        previous.pointsFingerprint === fingerprint
      if (upToDate && !options.force) {
        byQuality[previous.quality] += 1
        continue
      }
      const location = locateCgeOccurrence(occurrence, index)
      byQuality[location.quality] += 1
      toSave.push({
        ...location,
        occurrenceKey: occurrence.occurrenceKey,
        locatorVersion: LOCATOR_VERSION,
        pointsFingerprint: fingerprint,
        locatedAt,
      })
    }

    await this.deps.locationRepository.saveLocations(toSave)
    return {
      occurrences: occurrences.length,
      located: toSave.length,
      skipped: occurrences.length - toSave.length,
      byQuality,
    }
  }
}
