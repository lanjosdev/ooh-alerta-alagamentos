/**
 * Intensidade recente da chuva observada (B-46, critério C9 do docs/06): conta a chuva pela
 * intensidade de uma janela de minutos, com decaimento, e nunca pelo acumulado do período
 * (a garoa acumulada não pode sustentar alerta depois que a chuva parou, problema A9).
 */

/** Leitura do acumulado do período de uma estação CGE, no relógio de quem leu (a página não traz horário). */
export interface StationSample {
  atMs: number
  currentPeriodMm: number
}

const MS_PER_HOUR = 3_600_000

/**
 * Chuva entre duas leituras. Quando o acumulado cai, o contador da estação foi zerado entre elas
 * (horário de "zeramento" do CGE): conta só o que choveu desde o zeramento.
 */
export function rainBetweenSamples(previous: StationSample, current: StationSample): number {
  const delta = current.currentPeriodMm - previous.currentPeriodMm
  return delta >= 0 ? delta : current.currentPeriodMm
}

/**
 * Intensidade recente (mm/h): chuva entre a leitura atual e a mais antiga dentro da janela
 * (com tolerância de meio ciclo), dividida pelo tempo entre elas. Sem leitura anterior na janela,
 * devolve `null` (não há como medir intensidade com uma leitura só).
 */
export function computeRecentIntensity(
  samples: readonly StationSample[],
  windowMinutes: number,
  toleranceMinutes: number,
): number | null {
  if (samples.length < 2) {
    return null
  }
  const current = samples[samples.length - 1]
  const oldestAllowedMs = current.atMs - (windowMinutes + toleranceMinutes) * 60_000
  const previousSamples = samples.slice(0, -1).filter((sample) => sample.atMs >= oldestAllowedMs)
  if (previousSamples.length === 0) {
    return null
  }

  let rainMm = 0
  let cursor = previousSamples[0]
  for (const sample of [...previousSamples.slice(1), current]) {
    rainMm += rainBetweenSamples(cursor, sample)
    cursor = sample
  }

  const elapsedMs = current.atMs - previousSamples[0].atMs
  if (elapsedMs <= 0) {
    return null
  }
  return Math.round((rainMm / (elapsedMs / MS_PER_HOUR)) * 10) / 10
}

/**
 * Intensidade efetiva com decaimento: o maior valor entre a intensidade instantânea e a efetiva
 * anterior reduzida pela meia-vida. Evita que a observação some num ciclo sem chuva no meio de
 * um temporal, sem deixar o acumulado segurar o alerta.
 */
export function applyIntensityDecay(params: {
  instantMmPerHour: number | null
  previousEffectiveMmPerHour: number | null
  elapsedMs: number
  halfLifeMinutes: number
}): number | null {
  const { instantMmPerHour, previousEffectiveMmPerHour, elapsedMs, halfLifeMinutes } = params
  const decayed =
    previousEffectiveMmPerHour === null
      ? null
      : previousEffectiveMmPerHour * 0.5 ** (Math.max(0, elapsedMs) / (halfLifeMinutes * 60_000))

  if (instantMmPerHour === null && decayed === null) {
    return null
  }
  const effective = Math.max(instantMmPerHour ?? 0, decayed ?? 0)
  return Math.round(effective * 10) / 10
}
