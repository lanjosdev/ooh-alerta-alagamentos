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

/**
 * Com o conjunto da DEC-10 cada cena tem milhares de trechos: a cena inteira é comparada a cada 3 h
 * do dia; o nível de todos os passos entra pela comparação das métricas.
 */
const FULL_SCENE_EVERY_MINUTES = 180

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
          if (minute % FULL_SCENE_EVERY_MINUTES !== 0) {
            return
          }
          sceneHashes.set(`${scenario.date}:${assetId}:${minute}`, hashScene(scene))
        },
      }),
    )
  }
  return { results, sceneHashes }
}

/**
 * Teste obrigatório do B-37 (docs/09 §5.3): a cena de cada um dos 7 pontos, no mesmo cenário de
 * replay, é idêntica lendo o catálogo em memória e o armazenamento semeado (revisão corrente,
 * hoje a 2, do serviço único de preparação).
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
