import { z } from 'zod'
import {
  cgeDateSchema,
  evidenceOriginSchema,
  isoDateSchema,
  oohAlertDecisionSchema,
  sceneDriverSchema,
  severityLabelSchema,
  severityLevelSchema,
  simulationModeSchema,
  sourceExecutionStatusSchema,
  timeHmSchema,
} from './alerts.js'
import { successResponseSchema } from './common.js'

/** Estado do momento de um trecho (B-20 e B-23, docs/11 §2.3). */
const segmentStateSchema = z.enum([
  'sem_risco',
  'risco_moderado',
  'risco_alto',
  'provavel',
  'confirmado_transitavel',
  'confirmado_intransitavel',
])

function optionalCoordinateSchema(min: number, max: number) {
  return z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.coerce.number().finite().min(min).max(max).optional(),
  )
}

export const playerAssetsQuerySchema = z.object({
  date: isoDateSchema.optional(),
  time: timeHmSchema.optional(),
  cgeDate: cgeDateSchema.optional(),
  simulate: simulationModeSchema.optional(),
})

export const playerGeocodeQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .min(3, 'A busca deve ter no mínimo 3 caracteres')
    .max(120, 'A busca deve ter no máximo 120 caracteres'),
})

export const playerSceneQuerySchema = z
  .object({
    assetId: z.string().trim().min(1).optional(),
    lat: optionalCoordinateSchema(-90, 90),
    lon: optionalCoordinateSchema(-180, 180),
    date: isoDateSchema.optional(),
    time: timeHmSchema.optional(),
    cgeDate: cgeDateSchema.optional(),
    simulate: simulationModeSchema.optional(),
  })
  .superRefine((value, ctx) => {
    const hasAssetId = value.assetId !== undefined
    const hasLat = value.lat !== undefined
    const hasLon = value.lon !== undefined
    const hasAnyCoord = hasLat || hasLon
    const hasBothCoords = hasLat && hasLon

    if (hasAssetId && hasAnyCoord) {
      ctx.addIssue({
        code: 'custom',
        path: ['assetId'],
        message: 'Informe assetId OU (lat e lon), nunca ambos simultaneamente.',
      })
      return
    }

    if (!hasAssetId && !hasBothCoords) {
      ctx.addIssue({
        code: 'custom',
        path: [hasLat ? 'lon' : 'lat'],
        message: 'Informe assetId ou o par completo de coordenadas lat e lon.',
      })
    }
  })

const coordPairSchema = z.tuple([z.number(), z.number()])

export const playerCameraSchema = z.object({
  center: coordPairSchema,
  zoom: z.number(),
  bearing: z.number(),
  bounds: z.tuple([coordPairSchema, coordPairSchema]),
})

export const playerAssetSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  corridorName: z.string(),
  neighborhood: z.string(),
  zone: z.string(),
  latitude: z.number(),
  longitude: z.number(),
  camera: playerCameraSchema,
  severityLevel: severityLevelSchema,
  severityLabel: severityLabelSchema,
  riskScore: z.number(),
  triggerOverride: z.boolean(),
  activeInZoneCount: z.number().int(),
  nearbyActiveCount: z.number().int(),
  status: z.enum(['rascunho', 'revisado', 'publicado', 'arquivado']),
  origin: z.enum(['curado', 'tela', 'importado']),
  campaign: z.string().nullable(),
  editable: z.boolean(),
})

export const playerAssetsResponseSchema = successResponseSchema(
  z.object({
    total: z.number().int(),
    assets: z.array(playerAssetSummarySchema),
  }),
)

export const geocodingCandidateSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  primaryName: z.string(),
  neighborhood: z.string().nullable(),
  city: z.string().nullable(),
  state: z.string().nullable(),
  latitude: z.number(),
  longitude: z.number(),
})

export const playerGeocodeResponseSchema = successResponseSchema(
  z.object({
    query: z.string(),
    total: z.number().int(),
    candidates: z.array(geocodingCandidateSchema),
  }),
)

const returnPeriodYearsSchema = z.union([z.literal(5), z.literal(25), z.literal(100)])

const segmentSusceptibilitySchema = z.object({
  grade: z.enum(['alto', 'moderado']),
  returnPeriods: z.array(
    z.object({
      returnPeriodYears: returnPeriodYearsSchema,
      extentMeters: z.number(),
      fraction: z.number(),
      maxDepthMeters: z.number().nullable(),
      coarse: z.boolean(),
    }),
  ),
  maxDepthMeters: z.number().nullable(),
  lowStretches: z
    .object({
      type: z.literal('MultiLineString'),
      coordinates: z.array(z.array(coordPairSchema)),
    })
    .nullable(),
  lowStretchesReturnPeriodYears: returnPeriodYearsSchema.nullable(),
})

const ringsSchema = z.array(z.array(coordPairSchema))

const scenePreparationSchema = z.object({
  status: z.enum(['pronta', 'em_andamento', 'indisponivel']),
  frameRings: ringsSchema.nullable(),
  evaluatedAreaRings: ringsSchema.nullable(),
  targetCorridor: z
    .object({
      corridorName: z.string().nullable(),
      corridorKeys: z.array(z.string()),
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
    })
    .nullable(),
  evaluatedSegmentsCount: z.number().int(),
  preparedAt: z.string().nullable(),
})

const roadFloodFeatureSchema = z.object({
  type: z.literal('Feature'),
  geometry: z.object({
    type: z.literal('LineString'),
    coordinates: z.array(coordPairSchema),
  }),
  properties: z.object({
    osmId: z.string(),
    streetName: z.string(),
    highway: z.string(),
    isPrimaryCorridor: z.boolean(),
    matchedCge: z.boolean(),
    matchedCgeImpassable: z.boolean(),
    inGeoSampaZone: z.boolean(),
    riskIntensity: z.number().min(0).max(1),
    segmentId: z.string().optional(),
    role: z.enum(['alvo', 'vizinho']).optional(),
    distanceMeters: z.number().optional(),
    inFrame: z.boolean().optional(),
    susceptibility: segmentSusceptibilitySchema.nullable().optional(),
    segmentState: segmentStateSchema.optional(),
    evidenceOrigin: evidenceOriginSchema.nullable().optional(),
    propensity: z
      .object({
        chronic: z.boolean().nullable(),
        floodDays5y: z.number().int().min(0),
        susceptibilityGrade: z.enum(['alto', 'moderado']).nullable(),
      })
      .nullable()
      .optional(),
  }),
})

export const playerSceneResponseSchema = successResponseSchema(
  z.object({
    evaluatedAt: z.string(),
    assetId: z.string().nullable(),
    targetKind: z.enum(['asset', 'coordinates']),
    decision: oohAlertDecisionSchema,
    editorial: z.object({
      headline: z.string(),
      corridorName: z.string(),
      riskWindowLabel: z.string(),
      statusNote: z.string(),
      sourcesLabel: z.string(),
      telemetryModeLabel: z.string(),
      telemetryStatusPill: z.string(),
    }),
    camera: playerCameraSchema,
    roads: z.object({
      type: z.literal('FeatureCollection'),
      features: z.array(roadFloodFeatureSchema),
    }),
    geoSampaZonesCount: z.number().int(),
    preparation: scenePreparationSchema,
    sources: z.object({
      forecast: sourceExecutionStatusSchema,
      officialAlerts: sourceExecutionStatusSchema,
      floodingMonitor: sourceExecutionStatusSchema,
      roadGeometry: sourceExecutionStatusSchema,
      floodSusceptibility: sourceExecutionStatusSchema,
    }),
  }),
)

const pointNameSchema = z.string().trim().min(3).max(80)
const pointCampaignSchema = z.string().trim().max(80).nullable()
const pointLatSchema = z.number().min(-90).max(90)
const pointLonSchema = z.number().min(-180).max(180)
const corridorKeySchema = z.string().trim().min(1).max(160)

/** Corpo de `POST /v1/player/points` (B-38): local do clique, da busca ou de coordenadas digitadas. */
export const savePointBodySchema = z
  .object({
    lat: pointLatSchema,
    lon: pointLonSchema,
    name: pointNameSchema,
    campaign: pointCampaignSchema.optional(),
    targetCorridorKey: corridorKeySchema.optional(),
  })
  .strict()

/** Corpo de `PATCH /v1/player/points/:id`: nome, campanha e, opcionalmente, novo local. */
export const updatePointBodySchema = z
  .object({
    name: pointNameSchema.optional(),
    campaign: pointCampaignSchema.optional(),
    lat: pointLatSchema.optional(),
    lon: pointLonSchema.optional(),
    targetCorridorKey: corridorKeySchema.optional(),
  })
  .strict()
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Informe ao menos um campo para editar',
  })

export const pointParamsSchema = z.object({ id: z.string().trim().min(1).max(80) })

const playerPointSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.enum(['rascunho', 'revisado', 'publicado', 'arquivado']),
  origin: z.enum(['curado', 'tela', 'importado']),
  campaign: z.string().nullable(),
  currentRevision: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
  archivedAt: z.string().nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  corridorName: z.string().nullable(),
  targetCorridor: scenePreparationSchema.shape.targetCorridor,
})

export const playerPointResponseSchema = successResponseSchema(playerPointSchema)

/** Linha do tempo de um ponto salvo (B-39). */
export const pointTimelineQuerySchema = z.object({
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
})

const pointStateChangeSchema = z.object({
  pointId: z.string(),
  at: z.string(),
  severityLevel: severityLevelSchema,
  evidenceOrigin: evidenceOriginSchema.nullable(),
  sceneDriverKind: sceneDriverSchema.shape.kind,
  segmentSummary: z.object({
    counts: z.partialRecord(segmentStateSchema, z.number().int()),
    elevatingStreets: z.array(z.string()),
    driverStreet: z.string().nullable(),
  }),
  reason: z.enum(['inicio', 'mudanca', 'retomada']),
})

const pointTimelineSchema = z.object({
  pointId: z.string(),
  pointName: z.string(),
  status: z.enum(['rascunho', 'revisado', 'publicado', 'arquivado']),
  from: z.string(),
  to: z.string(),
  monitoring: z.object({
    intervalSeconds: z.number().int(),
    gapThresholdMinutes: z.number(),
  }),
  stateAtStart: pointStateChangeSchema.nullable(),
  changes: z.array(pointStateChangeSchema),
  gaps: z.array(z.object({ from: z.string(), to: z.string(), minutes: z.number().int() })),
  dailySummaries: z.array(
    z.object({
      pointId: z.string(),
      date: z.string(),
      minutesByLevel: z.object({
        normal: z.number().int(),
        atencao: z.number().int(),
        alerta: z.number().int(),
        critico: z.number().int(),
      }),
      alerts: z.number().int(),
      firstAlertAt: z.string().nullable(),
      maxSeverityLevel: severityLevelSchema,
    }),
  ),
})

export const pointTimelineResponseSchema = successResponseSchema(pointTimelineSchema)
