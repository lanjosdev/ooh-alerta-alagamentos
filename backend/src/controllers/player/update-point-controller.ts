import type { FastifyReply, FastifyRequest } from 'fastify'
import type { z } from 'zod'
import type { pointParamsSchema, updatePointBodySchema } from '../../routes/schemas/player.js'
import type { UpdateScreenPointService } from '../../services/points/update-screen-point-service.js'
import { successResponse } from '../../utils/api-response.js'

type PointParams = z.infer<typeof pointParamsSchema>
type UpdatePointBody = z.infer<typeof updatePointBodySchema>

export class UpdatePointController {
  constructor(private readonly updatePointService: UpdateScreenPointService) {}

  async handle(
    request: FastifyRequest<{ Params: PointParams; Body: UpdatePointBody }>,
    reply: FastifyReply,
  ) {
    const point = await this.updatePointService.execute(request.params.id, request.body)
    return reply.status(200).send(successResponse(point))
  }
}
