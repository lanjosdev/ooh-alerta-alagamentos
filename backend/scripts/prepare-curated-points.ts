/**
 * Revisão 2 dos 7 pontos curados (B-32): roda o serviço único de preparação com a câmera e a via
 * alvo curadas (as pistas `isPrimaryCorridor` da revisão 1) e grava o seed versionado
 * `src/repositories/seed/curated-points-v2.json.gz`, lido pela migração v4 e pelo catálogo em memória.
 *
 *   npm run points:prepare-curated
 *
 * Usa a rede (Overpass e GeoSampa WFS). Cada ponto leva de 30 s a 2 min.
 */
import { gzipSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'
import { GeoSampaWfsProvider } from '../src/providers/geosampa/geosampa-wfs-provider.js'
import { OverpassRoadGeometryProvider } from '../src/providers/overpass/overpass-road-geometry-provider.js'
import { CURATED_ASSETS_V1 } from '../src/repositories/in-memory/in-memory-ooh-asset-repository.js'
import type { OohAsset } from '../src/repositories/ooh-asset-repository.js'
import { CURATED_POINTS_V2_SEED_PATH } from '../src/repositories/seed/curated-points-v2.js'
import { corridorKeyForSegment } from '../src/services/points/anchor-target-corridor.js'
import { PreparePointService } from '../src/services/points/prepare-point-service.js'

const MAX_ATTEMPTS = 3

function writeLine(text: string): void {
  process.stdout.write(`${text}\n`)
}

/** Corredores alvo da curadoria: as chaves das pistas marcadas na revisão 1. */
function curatedTargetKeys(asset: OohAsset): string[] {
  const keys = asset.roads
    .filter((road) => road.isPrimaryCorridor)
    .map((road) => corridorKeyForSegment(road))
    .filter((key): key is string => key !== null)
  return [...new Set(keys)]
}

async function prepareWithRetry(service: PreparePointService, asset: OohAsset): Promise<OohAsset> {
  let lastError: unknown = null
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      const startedAt = Date.now()
      const prepared = await service.execute({
        lat: asset.latitude,
        lon: asset.longitude,
        camera: asset.camera,
        targetCorridorKeys: curatedTargetKeys(asset),
      })
      const susceptibility = prepared.preparation.sources.susceptibility
      if (susceptibility.status !== 'completo') {
        throw new Error(`manchas GeoSampa ${susceptibility.status}`)
      }
      writeLine(
        `${asset.id}: ${prepared.roads.length} trechos (${prepared.roads.filter((road) => road.role === 'alvo').length} alvo, ` +
          `${prepared.roads.filter((road) => road.inFrame).length} no quadro, ` +
          `${prepared.roads.filter((road) => road.susceptibility).length} em mancha) em ${Date.now() - startedAt} ms`,
      )
      return {
        id: asset.id,
        name: asset.name,
        corridorName: asset.corridorName,
        neighborhood: asset.neighborhood,
        zone: asset.zone,
        latitude: asset.latitude,
        longitude: asset.longitude,
        camera: prepared.camera,
        aliases: [...asset.aliases],
        roads: prepared.roads,
        preparation: prepared.preparation,
      }
    } catch (error) {
      lastError = error
      writeLine(`${asset.id}: tentativa ${attempt} falhou (${error instanceof Error ? error.message : String(error)})`)
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError))
}

async function main(): Promise<void> {
  const service = new PreparePointService({
    roadGeometryProvider: new OverpassRoadGeometryProvider({ bboxBudgetMs: 120_000 }),
    floodCellsProvider: new GeoSampaWfsProvider({ cellsBudgetMs: 120_000 }),
  })

  const prepared: OohAsset[] = []
  for (const asset of CURATED_ASSETS_V1) {
    prepared.push(await prepareWithRetry(service, asset))
  }

  const json = JSON.stringify(prepared)
  const compressed = gzipSync(json, { level: 9 })
  writeFileSync(CURATED_POINTS_V2_SEED_PATH, compressed)
  writeLine(
    `Seed gravado em ${CURATED_POINTS_V2_SEED_PATH}: ${Math.round(json.length / 1024)} KB (${Math.round(compressed.length / 1024)} KB comprimido)`,
  )
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`)
  process.exitCode = 1
})
