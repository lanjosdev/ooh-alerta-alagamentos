import { z } from 'zod'
import { HISTORY_PERIODS } from '../../repositories/flood-history-repository.js'
import { successResponseSchema } from './common.js'

export const floodingHistoryQuerySchema = z.object({
  period: z
    .enum(HISTORY_PERIODS)
    .default('1y')
    .describe('Período acumulado até ontem: 6m, 1y, 2y, 3y ou 5y (padrão 1y)'),
  pointId: z.string().trim().min(1).optional().describe('Restringe a um ponto preparado'),
})

const qualitySchema = z.object({
  trecho: z.number().int(),
  aproximada: z.number().int(),
  notLocatedRate: z.number().nullable(),
})

const segmentSchema = z.object({
  segmentId: z.string(),
  streetName: z.string(),
  role: z.enum(['alvo', 'vizinho']).nullable(),
  distanceMeters: z.number().nullable(),
  inFrame: z.boolean().nullable(),
  coordinates: z.array(z.tuple([z.number(), z.number()])),
  floodDays: z.number().int(),
  impassableDays: z.number().int(),
  cgeDays: z.number().int(),
  sigrcDays: z.number().int(),
  lastDate: z.string(),
  chronic: z.boolean(),
})

const streetSchema = z.object({
  street: z.string(),
  floodDays: z.number().int(),
  impassableDays: z.number().int(),
  lastDate: z.string(),
})

export const floodingHistoryResponseSchema = successResponseSchema(
  z.object({
    period: z.enum(HISTORY_PERIODS),
    referenceDate: z.string().nullable(),
    generatedAt: z.string().nullable(),
    stale: z.boolean(),
    coverage: z
      .object({ from: z.string().nullable(), to: z.string().nullable(), missingDays: z.number().int() })
      .nullable(),
    quality: qualitySchema,
    notice: z.string(),
    attribution: z.string(),
    points: z.array(
      z.object({
        pointId: z.string(),
        name: z.string(),
        quality: qualitySchema,
        historicalRiskWeight: z.number().nullable(),
        chronicSegments: z.number().int(),
        segments: z.array(segmentSchema),
        approximateStreets: z.array(streetSchema),
      }),
    ),
  }),
)
