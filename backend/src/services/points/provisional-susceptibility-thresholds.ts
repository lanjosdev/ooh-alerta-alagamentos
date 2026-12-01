/**
 * Valores provisórios da graduação da suscetibilidade GeoSampa por trecho (B-21, recorte do B-22;
 * docs/07 §3 e §4.1, docs/11 §2.1). Devem ser revistos com a calibração (B-42).
 */
export interface SusceptibilityThresholds {
  /** Distância entre amostras ao longo da linha do trecho. */
  sampleSpacingMeters: number
  /** Uma amostra está na mancha se cai numa célula ou a até esta distância dela. */
  cellBufferMeters: number
  /** Extensão mínima na mancha para graduar o trecho (5 anos → alto; 25/100 anos → moderado). */
  minGradeExtentMeters: number
  /** Lacunas fora da mancha de até esta extensão são absorvidas no trecho baixo. */
  lowStretchMaxGapMeters: number
  /** Corridas na mancha mais curtas que isto não viram trecho baixo. */
  lowStretchMinLengthMeters: number
  /** Lado da célula do índice em grade (desempenho apenas, não altera o resultado). */
  gridCellSizeMeters: number
}

export const PROVISIONAL_SUSCEPTIBILITY_THRESHOLDS: Readonly<SusceptibilityThresholds> = {
  sampleSpacingMeters: 5,
  // Mesmo buffer de `match-road-risk.ts` (0,02 km), que já tolera o desalinhamento OSM × GeoSampa.
  cellBufferMeters: 20,
  minGradeExtentMeters: 10,
  lowStretchMaxGapMeters: 15,
  lowStretchMinLengthMeters: 10,
  gridCellSizeMeters: 50,
}
