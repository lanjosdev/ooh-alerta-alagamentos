import { z } from 'zod'
import type { OohAsset, OohAssetRepository } from '../ooh-asset-repository.js'
import { readCuratedPointsV2 } from '../seed/curated-points-v2.js'
import { CURATED_OOH_GEOMETRIES } from './curated-ooh-geometries.js'
import { oohAssetSchema } from './ooh-asset-schema.js'

export { oohAssetSchema } from './ooh-asset-schema.js'

const curatedCatalogSchema = z.array(oohAssetSchema).length(7)

/** Revisão 1 dos 7 pontos curados (snapshot de 30/11/2026, seed da migração v3). */
export const CURATED_ASSETS_V1: readonly OohAsset[] = curatedCatalogSchema.parse(
  CURATED_OOH_GEOMETRIES,
)

/**
 * Catálogo curado em memória (replay, testes e rede de segurança do armazenamento). Sem argumento,
 * serve a revisão corrente dos 7 pontos curados: a revisão 2, do serviço único de preparação (B-32).
 */
/** Congela o objeto e tudo dentro dele (o catálogo é compartilhado entre as leituras). */
function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value)) {
      deepFreeze(child)
    }
  }
  return value
}

export class InMemoryOohAssetRepository implements OohAssetRepository {
  private readonly assets: readonly OohAsset[]

  /**
   * Os pontos são copiados uma vez e congelados: as leituras devolvem os mesmos objetos, sem a cópia
   * profunda a cada consulta (cada ponto preparado tem ~1 MB e o replay consulta milhares de vezes).
   */
  constructor(assets: readonly OohAsset[] = readCuratedPointsV2()) {
    this.assets = assets.map((asset) => deepFreeze(structuredClone(asset)))
  }

  async listAll(): Promise<OohAsset[]> {
    return [...this.assets]
  }

  async findById(id: string): Promise<OohAsset | null> {
    return this.assets.find((asset) => asset.id === id) ?? null
  }
}
