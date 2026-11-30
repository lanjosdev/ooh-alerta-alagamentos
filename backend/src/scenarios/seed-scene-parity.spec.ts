import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { SqliteOohAssetRepository } from '../repositories/sqlite/sqlite-ooh-asset-repository.js'
import type { PlayerSceneData } from '../services/player/player-types.js'
import { openStorageDatabase } from '../storage/sqlite-database.js'
import { REFERENCE_SCENARIOS } from './reference-scenarios.js'
import { runReferenceScenario, type ScenarioRunResult } from './run-reference-scenarios.js'

interface ReplayCapture {
  results: ScenarioRunResult[]
  sceneHashes: Map<string, string>
}

/** Campos que registram o relógio da execução, não o conteúdo da cena. */
const CLOCK_KEYS = new Set(['evaluatedAt', 'fetchedAt'])

/** Hash da cena inteira de um passo, sem os campos de relógio (em qualquer nível). */
function hashScene(scene: PlayerSceneData): string {
  const payload = JSON.stringify(scene, (key: string, value: unknown) =>
    CLOCK_KEYS.has(key) ? undefined : value,
  )
  return createHash('sha256').update(payload).digest('hex')
}

async function captureReplay(
  options: Parameters<typeof runReferenceScenario>[1] = {},
): Promise<ReplayCapture> {
  const sceneHashes = new Map<string, string>()
  const results: ScenarioRunResult[] = []
  for (const scenario of REFERENCE_SCENARIOS) {
    results.push(
      await runReferenceScenario(scenario, {
        ...options,
        onScene: ({ assetId, minute, scene }) => {
          sceneHashes.set(`${scenario.date}:${assetId}:${minute}`, hashScene(scene))
        },
      }),
    )
  }
  return { results, sceneHashes }
}

/**
 * Teste obrigatório do B-37 (docs/09 §5.3): a cena de cada um dos 7 pontos, no mesmo cenário de
 * replay, é idêntica lendo o catálogo em memória (antes) e o armazenamento semeado (depois).
 */
describe('paridade de cena antes e depois do seed dos pontos (B-37)', () => {
  it('produz a mesma cena em todos os passos dos 8 cenários de referência', async () => {
    const before = await captureReplay()

    const db = openStorageDatabase(':memory:')
    try {
      const after = await captureReplay({ oohAssetRepository: new SqliteOohAssetRepository(db) })

      expect(after.sceneHashes.size).toBe(before.sceneHashes.size)
      expect(after.sceneHashes.size).toBeGreaterThan(0)
      expect(after.sceneHashes).toEqual(before.sceneHashes)
      expect(after.results).toEqual(before.results)
    } finally {
      db.close()
    }
  }, 240_000)
})
