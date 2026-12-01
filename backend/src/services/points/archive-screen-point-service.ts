import type { OohPointRepository } from '../../repositories/ooh-asset-repository.js'
import {
  type PlayerPointData,
  requireEditableRecord,
  toPlayerPointData,
} from './screen-point-asset.js'

/** Arquivar (exclusão lógica) um ponto salvo pela tela (B-38): some das listas, o histórico fica. */
export class ArchiveScreenPointService {
  constructor(private readonly pointRepository: OohPointRepository) {}

  async execute(id: string): Promise<PlayerPointData> {
    await requireEditableRecord(this.pointRepository, id)
    return toPlayerPointData(await this.pointRepository.archive(id), null)
  }
}
