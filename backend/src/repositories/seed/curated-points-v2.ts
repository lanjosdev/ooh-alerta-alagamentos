import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { z } from 'zod'
import { oohAssetSchema } from '../in-memory/ooh-asset-schema.js'
import type { OohAsset } from '../ooh-asset-repository.js'

/**
 * Seed versionado da revisão 2 dos 7 pontos curados (B-32): a parte fixa gerada pelo serviço único
 * de preparação (`npm run points:prepare-curated`). Fica comprimido no repositório e é copiado para
 * `build/` pelo `npm run build`.
 */
export const CURATED_POINTS_V2_SEED_PATH = fileURLToPath(
  new URL('./curated-points-v2.json.gz', import.meta.url),
)

/** Método gravado na revisão 2 dos 7 pontos curados. */
export const CURATED_SEED_V2_METHOD = 'servico-preparacao-v1'

const curatedPointsV2Schema = z.array(oohAssetSchema).length(7)

let cached: readonly OohAsset[] | null = null

/** Lê e valida o seed da revisão 2 (uma vez por processo). */
export function readCuratedPointsV2(): readonly OohAsset[] {
  if (!cached) {
    const raw: unknown = JSON.parse(gunzipSync(readFileSync(CURATED_POINTS_V2_SEED_PATH)).toString('utf8'))
    const parsed = curatedPointsV2Schema.parse(raw)
    if (parsed.some((asset) => asset.preparation === undefined)) {
      throw new Error('Seed v2 dos pontos curados sem a preparação de algum ponto')
    }
    cached = parsed
  }
  return cached
}
