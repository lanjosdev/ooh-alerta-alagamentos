import { z } from 'zod'

/**
 * Schema Zod de um ponto OOH, usado para validar o catálogo curado em memória e para reidratar os
 * pontos guardados no SQLite (B-37). Os campos da preparação (B-32) são opcionais: a revisão 1 dos
 * 7 pontos curados não os tem.
 */
const coordPairSchema = z.tuple([z.number().finite(), z.number().finite()])
const ringSchema = z.array(coordPairSchema).min(4)
const returnPeriodSchema = z.union([z.literal(5), z.literal(25), z.literal(100)])

const segmentSusceptibilitySchema = z.object({
  grade: z.enum(['alto', 'moderado']),
  returnPeriods: z.array(
    z.object({
      returnPeriodYears: returnPeriodSchema,
      extentMeters: z.number().nonnegative(),
      fraction: z.number().min(0).max(1),
      maxDepthMeters: z.number().nullable(),
      coarse: z.boolean(),
    }),
  ),
  maxDepthMeters: z.number().nullable(),
  lowStretches: z
    .object({
      type: z.literal('MultiLineString'),
      coordinates: z.array(z.array(coordPairSchema).min(2)),
    })
    .nullable(),
  lowStretchesReturnPeriodYears: returnPeriodSchema.nullable(),
})

export const curatedRoadSegmentSchema = z.object({
  osmId: z.string().min(1),
  streetName: z.string().min(1),
  highway: z.string().min(1),
  isPrimaryCorridor: z.boolean(),
  coordinates: z.array(coordPairSchema).min(2),
  segmentId: z.string().min(1).optional(),
  role: z.enum(['alvo', 'vizinho']).optional(),
  distanceMeters: z.number().nonnegative().optional(),
  inFrame: z.boolean().optional(),
  susceptibility: segmentSusceptibilitySchema.nullable().optional(),
})

export const oohAssetCameraSchema = z.object({
  center: coordPairSchema,
  zoom: z.number().finite().positive(),
  bearing: z.number().finite(),
  bounds: z.tuple([coordPairSchema, coordPairSchema]),
})

const preparationSchema = z.object({
  method: z.string().min(1),
  preparedAt: z.string().min(1),
  frameRings: z.array(ringSchema).min(1),
  evaluatedAreaRings: z.array(ringSchema).min(1),
  targetCorridor: z.object({
    corridorName: z.string().nullable(),
    corridorKeys: z.array(z.string().min(1)),
    distanceMeters: z.number().nullable(),
    confidence: z.enum(['ok', 'incerto', 'sem_via']),
    selection: z.enum(['automatico', 'manual']),
    candidates: z.array(
      z.object({
        corridorName: z.string(),
        corridorKey: z.string(),
        distanceMeters: z.number(),
      }),
    ),
  }),
  sources: z.object({
    roads: z.object({
      provider: z.string(),
      status: z.enum(['completo', 'erro']),
      fetchedAt: z.string().nullable(),
    }),
    susceptibility: z.object({
      provider: z.string(),
      status: z.enum(['completo', 'parcial', 'erro', 'fora_da_capital']),
      fetchedAt: z.string().nullable(),
      periods: z.array(
        z.object({
          returnPeriodYears: returnPeriodSchema,
          status: z.enum(['completo', 'parcial', 'erro']),
          numberMatched: z.number().int().nullable(),
          cellsRead: z.number().int().nonnegative(),
        }),
      ),
    }),
  }),
})

/** Schema de um ponto OOH, compartilhado com o repositório SQLite (B-37). */
export const oohAssetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  corridorName: z.string().min(1),
  neighborhood: z.string().min(1),
  zone: z.string().min(1),
  latitude: z.number().finite().min(-25).max(-22),
  longitude: z.number().finite().min(-48).max(-45),
  camera: oohAssetCameraSchema,
  aliases: z.array(z.string().min(1)).min(1),
  roads: z.array(curatedRoadSegmentSchema).min(1),
  preparation: preparationSchema.optional(),
})
