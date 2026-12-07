/**
 * Valores PROVISÓRIOS da etapa 1 para a rotina de evidências (B-47 v1), a intensidade recente
 * (B-46) e a estabilidade por evidência (B-06 v1). Fazem parte da DEC-22 e serão calibrados no
 * B-42 com os dados do coletor da temporada (B-43). Toda mudança aqui exige rodar
 * `npm run scenarios:report` e registrar o motivo no docs/11 §8.1.
 */

/** Regra de estabilidade de uma classe de evidência (critério C7 do docs/06). */
export interface StabilityPolicy {
  /** Tempo mínimo que o nível bruto precisa se sustentar para o nível estável subir. */
  confirmMinutes: number
  /** Permanência mínima no nível estável depois que o bruto cai (histerese). */
  holdMinutes: number
}

export const PROVISIONAL_STABILITY_POLICIES = {
  /**
   * Célula de previsão: o modelo horário muda na virada da hora; a histerese evita que a peça
   * "pisque" entre ATENÇÃO e NORMAL.
   */
  forecast: { confirmMinutes: 10, holdMinutes: 30 },
  /** Aviso INMET vigente: já é um produto oficial com janela; só a histerese. */
  inmet: { confirmMinutes: 0, holdMinutes: 30 },
  /** Estação CGE: a quarentena já segura o primeiro ciclo; a confirmação exige um segundo. */
  station: { confirmMinutes: 10, holdMinutes: 30 },
} as const satisfies Record<string, StabilityPolicy>

export const PROVISIONAL_EVIDENCE_THRESHOLDS = {
  /** Intervalo da rotina de evidências da cidade (padrão de `EVIDENCE_ROUTINE_INTERVAL_SECONDS`). */
  routineIntervalSeconds: 300,
  /** Pausa entre as páginas de estação, como no coletor (não sobrecarregar o CGE). */
  stationRequestSpacingMs: 500,
  /** Janela da intensidade recente: delta do acumulado contra a leitura de ~15 min atrás. */
  intensityWindowMinutes: 15,
  /** Série mantida por estação. */
  stationHistoryMinutes: 60,
  /** Meia-vida do decaimento da intensidade efetiva. */
  decayHalfLifeMinutes: 15,
  /** "Chuva forte agora" (observação local): intensidade efetiva mínima, em mm/h. */
  strongRainMmPerHour: 15,
  /** Raio máximo entre estação e local para a observação valer como local. */
  stationMaxRadiusMeters: 4_000,
  /** Quarentena: salto do acumulado num único ciclo considerado implausível (mm). */
  quarantineMaxJumpMm: 25,
  /** Quarentena: raio das estações vizinhas usadas na comparação. */
  quarantineNeighborRadiusMeters: 10_000,
  /** Quarentena: a leitura é implausível se todas as vizinhas estiverem abaixo desta fração dela. */
  quarantineNeighborRatio: 0.25,
  /**
   * Quarentena: a leitura é confirmada no ciclo seguinte se a chuva desse ciclo, sozinha, chegar a
   * esta fração do limiar de chuva forte (o eco do salto na janela de 15 min não confirma).
   */
  quarantineConfirmRatio: 0.5,
  /** Leitura mais velha que N ciclos não vale como observação. */
  maxReadingAgeCycles: 3,
  /**
   * CEMADEN (B-48, PR 4E): o posto manda uma medição a cada 10 min só quando chove; sem chuva,
   * uma por hora. Por isso a ausência de medição numa janela de 10 min vale como "sem chuva", e a
   * intensidade é a soma das medições numa janela fixa terminada no instante do ciclo menos o
   * atraso de publicação (e da coleta).
   */
  cemadenWindowMinutes: 30,
  /** Atraso típico entre a medição do CEMADEN e a leitura dela pelo coletor. */
  cemadenPublicationLagMinutes: 10,
  /** Posto sem medição há mais que isso está parado (o batimento sem chuva é de 1 h). */
  cemadenMaxReadingAgeMinutes: 75,
  /** Medições mantidas por posto. */
  cemadenHistoryMinutes: 90,
  /**
   * Retomada conservadora (B-47 completo): no início, o estado gravado só volta se tiver até N
   * ciclos; mais velho, é descartado e as evidências precisam ser confirmadas de novo.
   */
  resumeMaxAgeCycles: 1,
  /** Estabilidade gravada: só as evidências observadas nos últimos N minutos. */
  stabilityPersistMaxAgeMinutes: 120,
} as const

/**
 * Validades PROVISÓRIAS dos estados (B-44, DEC-22, 03/12/2026), a calibrar no B-42:
 * - **provável:** vale enquanto a observação local da estação estiver ativa, ou seja, até 30 min
 *   depois que a intensidade efetiva cai abaixo de 15 mm/h (a mesma permanência da estação);
 * - **confirmado:** prazo máximo de 6 h desde o início registrado pelo CGE (depois, teto ATENÇÃO) e
 *   rebaixamento de um nível quando a ocorrência tem mais de 2 h e a estação está sem chuva há
 *   60 min ("sem chuva" = intensidade efetiva abaixo de 1 mm/h).
 */
export const PROVISIONAL_VALIDITY_THRESHOLDS = {
  probableHoldMinutes: 30,
  confirmedMaxMinutes: 6 * 60,
  downgradeMinAgeMinutes: 2 * 60,
  downgradeDryMinutes: 60,
  dryMmPerHour: 1,
} as const

/**
 * Raio de proximidade PROVISÓRIO (etapa 2, família DEC-22): uma ocorrência do CGE é "próxima" do
 * ponto quando casa pelo nome com o **corredor alvo** ou com uma via que tem algum trecho a até
 * este raio do ponto, na mesma zona do CGE. Vale igual para catálogo, clique livre e pontos salvos,
 * e também é o Y provisório das métricas dos cenários (docs/11 §8.1). Calibrado no replay como o
 * menor valor que não piora falso alarme, alerta perdido nem cansaço.
 */
export const PROVISIONAL_PROXIMITY_RADIUS_METERS = 300
