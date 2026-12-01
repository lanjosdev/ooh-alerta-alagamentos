import type { FastifyReply, FastifyRequest } from 'fastify'
import type { z } from 'zod'
import type { savePointBodySchema } from '../../routes/schemas/player.js'
import type { SavePointService } from '../../services/points/save-point-service.js'
import { successResponse } from '../../utils/api-response.js'

type SavePointBody = z.infer<typeof savePointBodySchema>

export class SavePointController {
  constructor(private readonly savePointService: SavePointService) {}

  async handle(request: FastifyRequest<{ Body: SavePointBody }>, reply: FastifyReply) {
    const point = await this.savePointService.execute(request.body)
    return reply.status(201).send(successResponse(point))
  }
}
