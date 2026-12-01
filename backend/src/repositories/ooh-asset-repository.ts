export interface OohAssetCamera {
  center: [number, number]
  zoom: number
  bearing: number
  bounds: [[number, number], [number, number]]
}

/** Papel do trecho na cena: corredor alvo do ponto ou vizinho (docs/10 §2.1). */
export type RoadSegmentRole = 'alvo' | 'vizinho'

/** Grau da suscetibilidade GeoSampa do trecho (docs/11 §2.1, B-21). Nunca muda o nível da cena. */
export type SegmentSusceptibilityGrade = 'alto' | 'moderado'

export interface SegmentReturnPeriodExposure {
  returnPeriodYears: 5 | 25 | 100
  /** Extensão (m) do trecho dentro da mancha (com o buffer de 20 m). */
  extentMeters: number
  /** Fração (0 a 1) do trecho dentro da mancha. */
  fraction: number
  maxDepthMeters: number | null
  /** `true` se veio do fallback grosseiro `area_inundavel`. */
  coarse: boolean
}

/** Suscetibilidade graduada de um trecho, com o recorte do trecho baixo (B-22, parte backend). */
export interface SegmentSusceptibility {
  grade: SegmentSusceptibilityGrade
  /** Só os períodos com extensão na mancha, do menor (5 anos) ao maior (100 anos). */
  returnPeriods: SegmentReturnPeriodExposure[]
  maxDepthMeters: number | null
  lowStretches: { type: 'MultiLineString'; coordinates: Array<Array<[number, number]>> } | null
  lowStretchesReturnPeriodYears: 5 | 25 | 100 | null
}

/**
 * Trecho de via da cena. Nos pontos preparados pelo serviço único (B-32) cada item é um **trecho**
 * (até 250 m) com papel, distância e suscetibilidade; nos dados antigos (revisão 1 dos curados),
 * é um segmento OSM sem esses campos.
 */
export interface CuratedRoadSegment {
  osmId: string
  streetName: string
  highway: string
  isPrimaryCorridor: boolean
  coordinates: Array<[number, number]>
  segmentId?: string
  role?: RoadSegmentRole
  /** Distância (m) do ponto OOH até a linha do trecho. */
  distanceMeters?: number
  /** `true` se o trecho aparece no quadro fixo (16:9 ou 9:16); `false` só na margem de 500 m. */
  inFrame?: boolean
  /** `null` quando o trecho não está em mancha modelada. */
  susceptibility?: SegmentSusceptibility | null
}

export type TargetCorridorConfidence = 'ok' | 'incerto' | 'sem_via'

export interface TargetCorridorCandidateSummary {
  corridorName: string
  corridorKey: string
  distanceMeters: number
}

/** Via alvo do ponto (B-08): ancorada pela distância até a linha ou escolhida na revisão. */
export interface PreparedTargetCorridor {
  corridorName: string | null
  /** Chaves de corredor marcadas como alvo (uma, salvo ajuste manual que agrupa mais de uma). */
  corridorKeys: string[]
  distanceMeters: number | null
  confidence: TargetCorridorConfidence
  /** `automatico`: escolhido pela ancoragem; `manual`: definido na curadoria ou revisão. */
  selection: 'automatico' | 'manual'
  candidates: TargetCorridorCandidateSummary[]
}

export type PreparationSourceStatus = 'completo' | 'parcial' | 'erro' | 'fora_da_capital'

/** Parte fixa da cena, preparada uma vez por ponto (docs/09 §5.2) pelo serviço único (B-32). */
export interface OohPointPreparation {
  method: string
  preparedAt: string
  /** Quadro fixo: um anel `[lon, lat]` por formato de referência (16:9 e 9:16). */
  frameRings: Array<Array<[number, number]>>
  /** Área avaliada (DEC-10): anéis disjuntos dos quadros ampliados em 500 m. */
  evaluatedAreaRings: Array<Array<[number, number]>>
  targetCorridor: PreparedTargetCorridor
  sources: {
    roads: { provider: string; status: 'completo' | 'erro'; fetchedAt: string | null }
    susceptibility: {
      provider: string
      status: PreparationSourceStatus
      fetchedAt: string | null
      periods: Array<{
        returnPeriodYears: 5 | 25 | 100
        status: 'completo' | 'parcial' | 'erro'
        numberMatched: number | null
        cellsRead: number
      }>
    }
  }
}

export interface OohAsset {
  id: string
  name: string
  corridorName: string
  neighborhood: string
  zone: string
  latitude: number
  longitude: number
  camera: OohAssetCamera
  aliases: string[]
  roads: CuratedRoadSegment[]
  /** Ausente nos pontos ainda não preparados pelo serviço único (revisão 1 dos curados). */
  preparation?: OohPointPreparation
}

export interface OohAssetRepository {
  listAll(): Promise<OohAsset[]>
  findById(id: string): Promise<OohAsset | null>
}

/** Status de revisão de um ponto; `arquivado` é a exclusão lógica (B-38). */
export type OohPointStatus = 'rascunho' | 'revisado' | 'publicado' | 'arquivado'

/** Origem do ponto: catálogo curado, salvo pela tela ou importado da planilha. */
export type OohPointOrigin = 'curado' | 'tela' | 'importado'

/** Dados de cadastro do ponto (fora da revisão: status, origem, campanha e versão corrente). */
export interface OohPointRecord {
  id: string
  name: string
  status: OohPointStatus
  origin: OohPointOrigin
  campaign: string | null
  currentRevision: number
  createdAt: string
  updatedAt: string
  archivedAt: string | null
}

/**
 * Escrita dos pontos na camada de armazenamento (B-38). Leituras de `OohAssetRepository` nunca
 * devolvem pontos arquivados.
 */
export interface OohPointRepository extends OohAssetRepository {
  findRecord(id: string): Promise<OohPointRecord | null>
  listRecords(): Promise<OohPointRecord[]>
  /** Cria o ponto como rascunho, revisão 1. */
  createDraft(input: {
    asset: OohAsset
    origin: OohPointOrigin
    campaign: string | null
    method: string
  }): Promise<OohPointRecord>
  /** Grava uma nova revisão e a torna corrente (nome e campanha seguem a revisão). */
  addRevision(input: {
    id: string
    asset: OohAsset
    campaign: string | null
    method: string
  }): Promise<OohPointRecord>
  /** Exclusão lógica: some das listas e da cena, mas o histórico fica. */
  archive(id: string): Promise<OohPointRecord>
}
