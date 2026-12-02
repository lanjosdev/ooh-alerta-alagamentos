import type { DatabaseSync } from 'node:sqlite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { buildApp } from '../app.js'
import { createSqliteRepositories } from '../repositories/sqlite/sqlite-repositories.js'
import { openStorageDatabase } from '../storage/sqlite-database.js'

const historyBodySchema = z.object({
  success: z.boolean(),
  message: z.string().nullable(),
  data: z
    .object({
      period: z.string(),
      generatedAt: z.string().nullable(),
      stale: z.boolean(),
      coverage: z.object({ missingDays: z.number() }).nullable(),
      quality: z.object({ trecho: z.number(), aproximada: z.number(), notLocatedRate: z.number().nullable() }),
      notice: z.string(),
      points: z.array(
        z.object({
          pointId: z.string(),
          segments: z.array(
            z.object({
              segmentId: z.string(),
              streetName: z.string(),
              coordinates: z.array(z.tuple([z.number(), z.number()])),
              floodDays: z.number(),
            }),
          ),
          approximateStreets: z.array(z.object({ street: z.string(), floodDays: z.number() })),
        }),
      ),
    })
    .nullable(),
})

let db: DatabaseSync
let app: Awaited<ReturnType<typeof buildApp>>

// Um banco e uma app para o arquivo: abrir o SQLite em memória aplica o seed dos pontos curados
// (6 MB de JSON), caro de repetir por teste enquanto o replay dos cenários roda em paralelo.
// Os testes rodam em ordem: o primeiro lê a base vazia, o segundo grava a agregação.
beforeAll(async () => {
  db = openStorageDatabase(':memory:')
  app = await buildApp({ storage: db, evidenceRoutine: null })
}, 60_000)

afterAll(async () => {
  await app.close()
  db.close()
})

describe('GET /v1/history/flooding (B-15)', () => {
  it('responde os pontos preparados sem agregação ainda', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/history/flooding' })
    expect(response.statusCode).toBe(200)
    const body = historyBodySchema.parse(response.json())
    expect(body.data?.period).toBe('1y')
    expect(body.data?.generatedAt).toBeNull()
    expect(body.data?.points).toHaveLength(7)
    expect(body.data?.notice).toContain('Ausência de registro')
  })

  it('devolve os trechos agregados com a geometria do ponto', async () => {
    const repositories = createSqliteRepositories(db)
    const asset = await repositories.oohAssets.findById('av-do-estado')
    const road = asset?.roads.find((item) => item.segmentId)
    if (!road?.segmentId) {
      throw new Error('ponto sem trechos')
    }
    await repositories.floodHistory.replaceAll({
      aggregation: {
        computedAt: '2026-04-01T12:00:00.000Z',
        referenceDate: '2026-03-31',
        coverageFrom: '2021-04-01',
        coverageTo: '2026-03-31',
        missingDays: 3,
        locatorVersion: 1,
        pointsFingerprint: 'outro',
      },
      segments: [
        {
          pointId: 'av-do-estado',
          segmentId: road.segmentId,
          period: '5y',
          floodDays: 11,
          impassableDays: 7,
          cgeDays: 11,
          sigrcDays: 1,
          lastDate: '2026-01-27',
        },
      ],
      streets: [
        { pointId: 'av-do-estado', street: 'AV DO ESTADO', period: '5y', floodDays: 2, impassableDays: 0, lastDate: '2025-02-14' },
      ],
      quality: [{ pointId: 'av-do-estado', period: '5y', trecho: 12, aproximada: 2 }],
    })

    const response = await app.inject({
      method: 'GET',
      url: '/v1/history/flooding?period=5y&pointId=av-do-estado',
    })
    expect(response.statusCode).toBe(200)
    const body = historyBodySchema.parse(response.json())
    expect(body.data?.stale).toBe(true)
    expect(body.data?.coverage?.missingDays).toBe(3)
    expect(body.data?.quality).toEqual({ trecho: 12, aproximada: 2, notLocatedRate: 0.143 })
    const [point] = body.data?.points ?? []
    expect(point?.segments).toEqual([
      expect.objectContaining({ segmentId: road.segmentId, streetName: road.streetName, floodDays: 11 }),
    ])
    expect(point?.segments[0]?.coordinates.length).toBe(road.coordinates.length)
    // B-17: 11 dias em 5 anos ≥ 3 → crônico.
    expect(response.json()).toMatchObject({
      data: { points: [{ chronicSegments: 1, historicalRiskWeight: null, segments: [{ chronic: true }] }] },
    })
    expect(point?.approximateStreets).toEqual([expect.objectContaining({ street: 'AV DO ESTADO', floodDays: 2 })])
  })

  it('valida o período e o ponto', async () => {
    const invalid = await app.inject({ method: 'GET', url: '/v1/history/flooding?period=10y' })
    expect(invalid.statusCode).toBe(400)
    const missing = await app.inject({ method: 'GET', url: '/v1/history/flooding?pointId=nao-existe' })
    expect(missing.statusCode).toBe(404)
  })
})
