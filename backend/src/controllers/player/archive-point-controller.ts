import type { FastifyReply, FastifyRequest } from 'fastify'
import type { z } from 'zod'
import type { pointParamsSchema } from '../../routes/schemas/player.js'
import type { ArchiveScreenPointService } from '../../services/points/archive-screen-point-service.js'
import { successResponse } from '../../utils/api-response.js'

type PointParams = z.infer<typeof pointParamsSchema>

export class ArchivePointController {
  constructor(private readonly archivePointService: ArchiveScreenPointService) {}

  async handle(request: FastifyRequest<{ Params: PointParams }>, reply: FastifyReply) {
    const point = await this.archivePointService.execute(request.params.id)
    return reply.status(200).send(successResponse(point))
  }
}
