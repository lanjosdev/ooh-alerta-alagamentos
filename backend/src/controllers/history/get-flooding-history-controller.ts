import type { FastifyReply, FastifyRequest } from 'fastify'
import type { z } from 'zod'
import type { floodingHistoryQuerySchema } from '../../routes/schemas/history.js'
import type { GetFloodingHistoryService } from '../../services/history/get-flooding-history-service.js'
import { successResponse } from '../../utils/api-response.js'

type FloodingHistoryQuery = z.infer<typeof floodingHistoryQuerySchema>

export class GetFloodingHistoryController {
  constructor(private readonly getFloodingHistoryService: GetFloodingHistoryService) {}

  async handle(request: FastifyRequest<{ Querystring: FloodingHistoryQuery }>, reply: FastifyReply) {
    const data = await this.getFloodingHistoryService.execute({
      period: request.query.period,
      pointId: request.query.pointId,
    })
    return reply.status(200).send(successResponse(data))
  }
}
