import type {
  OohAssetRepository,
  OohPointRecord,
  OohPointRepository,
} from '../../repositories/ooh-asset-repository.js'
import { SceneOccurrenceScopeBuilder } from '../segments/scene-occurrence-scope.js'
import type { SimulationMode } from '../alerts/alert-types.js'
import type { GetLocationAlertService } from '../alerts/get-location-alert-service.js'
import type { PlayerAssetSummary } from './player-types.js'

export interface ListPlayerAssetsInput {
  date?: string
  time?: string
  cgeDate?: string
  simulate?: SimulationMode
}

export class ListPlayerAssetsService {
  constructor(
    private readonly oohAssetRepository: OohAssetRepository,
    private readonly getLocationAlertService: GetLocationAlertService,
    /** Cadastro dos pontos (status, origem, campanha); sem ele, todos contam como curados. */
    private readonly pointRepository?: OohPointRepository,
    /** Área da cena de cada ponto (B-18/B-19); a mesma usada pela cena do Player. */
    private readonly occurrenceScopes: SceneOccurrenceScopeBuilder = new SceneOccurrenceScopeBuilder(),
  ) {}

  async execute(input: ListPlayerAssetsInput = {}): Promise<PlayerAssetSummary[]> {
    this.getLocationAlertService.validateInput({
      date: input.date,
      time: input.time,
      cgeDate: input.cgeDate,
      simulate: input.simulate,
    })

    const assets = await this.oohAssetRepository.listAll()
    const records = new Map<string, OohPointRecord>(
      (await this.pointRepository?.listRecords())?.map((record) => [record.id, record]) ?? [],
    )

    return Promise.all(
      assets.map(async (asset) => {
        const decision = await this.getLocationAlertService.execute({
          mode: 'coordinates',
          lat: asset.latitude,
          lon: asset.longitude,
          date: input.date,
          time: input.time,
          cgeDate: input.cgeDate,
          simulate: input.simulate,
          scene: { occurrenceScope: this.occurrenceScopes.build(asset) },
        })

        return {
          id: asset.id,
          name: asset.name,
          corridorName: asset.corridorName,
          neighborhood: asset.neighborhood,
          zone: asset.zone,
          latitude: asset.latitude,
          longitude: asset.longitude,
          camera: asset.camera,
          severityLevel: decision.severityLevel,
          severityLabel: decision.severityLabel,
          riskScore: decision.riskScore,
          triggerOverride: decision.triggerOverride,
          activeInZoneCount: decision.flooding.activeInZoneCount,
          nearbyActiveCount: decision.flooding.nearbyActiveCount,
          status: records.get(asset.id)?.status ?? 'revisado',
          origin: records.get(asset.id)?.origin ?? 'curado',
          campaign: records.get(asset.id)?.campaign ?? null,
          // Edição e arquivamento pela tela só para pontos salvos pela tela (B-38).
          editable: records.get(asset.id)?.origin === 'tela',
        }
      }),
    )
  }
}
