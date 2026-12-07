import type { FastifyReply, FastifyRequest } from 'fastify'
import type { z } from 'zod'
import type { pointParamsSchema, pointTimelineQuerySchema } from '../../routes/schemas/player.js'
import type { GetPointTimelineService } from '../../services/monitoring/get-point-timeline-service.js'
import { successResponse } from '../../utils/api-response.js'

type PointParams = z.infer<typeof pointParamsSchema>
type TimelineQuery = z.infer<typeof pointTimelineQuerySchema>

export class GetPointTimelineController {
  constructor(private readonly getPointTimelineService: GetPointTimelineService) {}

  async handle(
    request: FastifyRequest<{ Params: PointParams; Querystring: TimelineQuery }>,
    reply: FastifyReply,
  ) {
    const timeline = await this.getPointTimelineService.execute({
      id: request.params.id,
      from: request.query.from,
      to: request.query.to,
    })
    return reply.status(200).send(successResponse(timeline))
  }
}
