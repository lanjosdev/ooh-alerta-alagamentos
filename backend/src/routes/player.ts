import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import type { ArchivePointController } from '../controllers/player/archive-point-controller.js'
import type { GetPlayerSceneController } from '../controllers/player/get-player-scene-controller.js'
import type { GetPointTimelineController } from '../controllers/player/get-point-timeline-controller.js'
import type { ListPlayerAssetsController } from '../controllers/player/list-player-assets-controller.js'
import type { SavePointController } from '../controllers/player/save-point-controller.js'
import type { SearchAddressController } from '../controllers/player/search-address-controller.js'
import type { UpdatePointController } from '../controllers/player/update-point-controller.js'
import { errorResponseSchema } from './schemas/common.js'
import {
  playerAssetsQuerySchema,
  playerAssetsResponseSchema,
  playerGeocodeQuerySchema,
  playerGeocodeResponseSchema,
  playerPointResponseSchema,
  playerSceneQuerySchema,
  playerSceneResponseSchema,
  pointParamsSchema,
  pointTimelineQuerySchema,
  pointTimelineResponseSchema,
  savePointBodySchema,
  updatePointBodySchema,
} from './schemas/player.js'

export interface PlayerRoutesOptions {
  listPlayerAssetsController: ListPlayerAssetsController
  searchAddressController: SearchAddressController
  getPlayerSceneController: GetPlayerSceneController
  /** Rotas de pontos salvos (B-38); ausentes quando a app roda sem armazenamento. */
  pointControllers?: {
    save: SavePointController
    update: UpdatePointController
    archive: ArchivePointController
    timeline: GetPointTimelineController
  }
}

export const playerRoutes: FastifyPluginAsyncZod<PlayerRoutesOptions> = async (app, options) => {
  app.get(
    '/player/assets',
    {
      schema: {
        tags: ['Player DOOH'],
        summary: 'Lista os 7 pontos OOH curados com resumo atual/histórico de risco',
        querystring: playerAssetsQuerySchema,
        response: {
          200: playerAssetsResponseSchema,
          400: errorResponseSchema,
        },
      },
    },
    (request, reply) => options.listPlayerAssetsController.handle(request, reply),
  )

  app.get(
    '/player/geocode',
    {
      schema: {
        tags: ['Player DOOH'],
        summary: 'Busca textual de endereços e corredores em SP via Nominatim/OSM',
        querystring: playerGeocodeQuerySchema,
        response: {
          200: playerGeocodeResponseSchema,
          400: errorResponseSchema,
        },
      },
    },
    (request, reply) => options.searchAddressController.handle(request, reply),
  )

  app.get(
    '/player/scene',
    {
      schema: {
        tags: ['Player DOOH'],
        summary: 'Cena completa do Player DOOH (decisão, textos PT-BR, câmera e GeoJSON viário)',
        description:
          'Aceita assetId OU o par lat+lon (exclusivo). Suporta replay histórico por date/time e simulação.',
        querystring: playerSceneQuerySchema,
        response: {
          200: playerSceneResponseSchema,
          400: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    (request, reply) => options.getPlayerSceneController.handle(request, reply),
  )

  const points = options.pointControllers
  if (!points) {
    return
  }

  const pointErrors = {
    400: errorResponseSchema,
    403: errorResponseSchema,
    404: errorResponseSchema,
    422: errorResponseSchema,
    503: errorResponseSchema,
  }

  app.post(
    '/player/points',
    {
      schema: {
        tags: ['Player DOOH'],
        summary: 'Salva um ponto pela tela como rascunho (B-38)',
        description:
          'Prepara o local (clique, busca ou coordenadas) pelo serviço único (B-32) com a via alvo escolhida e grava como rascunho, origem tela. Pode levar dezenas de segundos na primeira vez no local (Overpass).',
        body: savePointBodySchema,
        response: { 201: playerPointResponseSchema, ...pointErrors },
      },
    },
    (request, reply) => points.save.handle(request, reply),
  )

  app.patch(
    '/player/points/:id',
    {
      schema: {
        tags: ['Player DOOH'],
        summary: 'Edita nome, campanha ou local de um ponto salvo pela tela (B-38)',
        description:
          'Nome e campanha geram nova revisão sem nova preparação; lat/lon preparam o ponto de novo (via alvo escolhida de novo). Os pontos curados são protegidos (403).',
        params: pointParamsSchema,
        body: updatePointBodySchema,
        response: { 200: playerPointResponseSchema, ...pointErrors },
      },
    },
    (request, reply) => points.update.handle(request, reply),
  )

  app.delete(
    '/player/points/:id',
    {
      schema: {
        tags: ['Player DOOH'],
        summary: 'Arquiva um ponto salvo pela tela (exclusão lógica, B-38)',
        description:
          'O ponto some da lista e da cena, mas o histórico fica guardado. Os pontos curados são protegidos (403).',
        params: pointParamsSchema,
        response: { 200: playerPointResponseSchema, ...pointErrors },
      },
    },
    (request, reply) => points.archive.handle(request, reply),
  )

  app.get(
    '/player/points/:id/timeline',
    {
      schema: {
        tags: ['Player DOOH'],
        summary: 'Linha do tempo do monitoramento de um ponto salvo (B-39)',
        description:
          'Mudanças de nível ou de origem do ponto, lacunas sem monitoramento e resumos diários na janela `from`–`to` (padrão: últimas 24 h; máximo 31 dias). Pontos arquivados continuam consultáveis.',
        params: pointParamsSchema,
        querystring: pointTimelineQuerySchema,
        response: { 200: pointTimelineResponseSchema, ...pointErrors },
      },
    },
    (request, reply) => points.timeline.handle(request, reply),
  )
}
