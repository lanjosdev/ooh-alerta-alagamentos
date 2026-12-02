import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import type { GetFloodingHistoryController } from '../controllers/history/get-flooding-history-controller.js'
import { errorResponseSchema } from './schemas/common.js'
import { floodingHistoryQuerySchema, floodingHistoryResponseSchema } from './schemas/history.js'

export interface HistoryRoutesOptions {
  getFloodingHistoryController: GetFloodingHistoryController
}

export const historyRoutes: FastifyPluginAsyncZod<HistoryRoutesOptions> = async (app, options) => {
  app.get(
    '/history/flooding',
    {
      schema: {
        tags: ['Histórico'],
        summary: 'Histórico de alagamentos por trecho dos pontos preparados',
        description:
          'Dias com alagamento por trecho (CGE localizado no trecho e Defesa Civil/SIGRC, contando cada dia uma vez), intransitáveis e última ocorrência, no período acumulado até ontem. Inclui as vias com ocorrência sem posição (localização aproximada) e a taxa de não localizadas. Uso interno (B-15).',
        querystring: floodingHistoryQuerySchema,
        response: {
          200: floodingHistoryResponseSchema,
          400: errorResponseSchema,
          404: errorResponseSchema,
          503: errorResponseSchema,
        },
      },
    },
    (request, reply) => options.getFloodingHistoryController.handle(request, reply),
  )
}
