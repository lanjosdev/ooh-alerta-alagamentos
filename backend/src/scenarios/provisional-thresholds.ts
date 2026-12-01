/**
 * Valores PROVISÓRIOS das métricas dos cenários de referência (B-35, docs/11 §8).
 * Fazem parte da DEC-22 e serão calibrados no B-42. Toda mudança aqui exige regravar a baseline
 * (`npm run scenarios:report -- --update-baseline`) e registrar o motivo no docs/11 §9.
 */
export const PROVISIONAL_SCENARIO_THRESHOLDS = {
  /** Passo do replay ao longo do dia. */
  stepMinutes: 15,
  /** X — antecedência máxima para um alerta contar como acerto de uma ocorrência. */
  hitLeadWindowMinutes: 120,
  /** Z — janela após o início de um alerta em que precisa haver ocorrência para não ser falso alarme. */
  falseAlarmWindowMinutes: 180,
  /**
   * Tolerância após o início oficial da ocorrência: o replay só vê a ocorrência no passo seguinte
   * ao início da janela, então um alerta até este limite ainda conta como acerto (antecedência ≤ 0).
   */
  registrationToleranceMinutes: 15,
  /** Nível a partir do qual a cena conta como alerta (ALERTA = 2, CRÍTICO = 3). */
  alertLevel: 2,
  /** Nível a partir do qual o passo conta para o cansaço de alerta (ATENÇÃO = 1). */
  attentionLevel: 1,
} as const

export type ScenarioThresholds = typeof PROVISIONAL_SCENARIO_THRESHOLDS

/**
 * Y provisório — "ocorrência próxima do ponto" (etapa 2): até o B-14 posicionar as ocorrências por
 * trecho, vale a ocorrência do CGE cuja via casa com o **corredor alvo**, com uma via que tem algum
 * trecho a até `PROVISIONAL_PROXIMITY_RADIUS_METERS` (300 m) do ponto ou com um apelido do ponto,
 * **na mesma zona do CGE**. A distância é a do trecho de via, não a da ocorrência (o CGE não traz
 * coordenadas). É a mesma regra do motor (`collectProximityStreetNames`).
 */
export const PROVISIONAL_PROXIMITY_RULE = 'alvo-ou-via-a-300m-ou-apelido-na-mesma-zona-cge' as const

/**
 * Pontos em que a ausência de ocorrência conta como falso alarme ("só onde o CGE monitora").
 * Os 7 pontos curados ficam em corredores monitorados pelo CGE.
 */
export const CGE_MONITORED_ASSET_IDS: ReadonlySet<string> = new Set([
  'av-roberto-marinho',
  'marginal-pinheiros',
  'av-washington-luis-congonhas',
  'av-23-de-maio-jaceguai',
  'marginal-tiete-lapa',
  'av-do-estado',
  'av-radial-leste',
])
