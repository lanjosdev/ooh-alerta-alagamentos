import type { EvidenceOrigin, SceneSignals } from '../alerts/alert-types.js'
import type {
  RoadFloodFeature,
  RoadFloodFeatureCollection,
  SegmentState,
} from '../player/player-types.js'
import { toSegmentPropensity, type SegmentFloodDays } from './segment-propensity.js'

export interface EvaluateSegmentStatesInput {
  roads: RoadFloodFeatureCollection
  signals: SceneSignals
  /** Dias com alagamento em 5 anos por trecho; vazio sem base histórica. */
  segmentFloodDays: SegmentFloodDays
  /** Trechos prováveis do momento (B-23); vazio sem rotina de evidências. */
  probableSegmentIds?: ReadonlySet<string>
}

function stateOf(
  feature: RoadFloodFeature,
  signals: SceneSignals,
  chronic: boolean | null,
  probable: boolean,
): SegmentState {
  const { properties } = feature
  if (properties.matchedCge) {
    return properties.matchedCgeImpassable ? 'confirmado_intransitavel' : 'confirmado_transitavel'
  }
  if (probable && chronic === true) {
    return 'provavel'
  }
  const grade = properties.susceptibility?.grade ?? (properties.inGeoSampaZone ? 'moderado' : null)
  if (!signals.model || (grade === null && chronic !== true)) {
    return 'sem_risco'
  }
  return chronic === true || grade === 'alto' ? 'risco_alto' : 'risco_moderado'
}

const STATE_ORIGIN: Record<SegmentState, EvidenceOrigin | null> = {
  sem_risco: null,
  risco_moderado: 'previsao',
  risco_alto: 'previsao',
  provavel: 'provavel',
  confirmado_transitavel: 'confirmado',
  confirmado_intransitavel: 'confirmado',
}

/**
 * Estado de cada trecho da cena (B-20, docs/11 §2 e §2.3), separado da propensão estática:
 * - **confirmado**: ocorrência ativa localizada no trecho e que conta na cena (a mesma da mancha);
 * - **provável** (B-23): trecho crônico com observação local ativa na estação do trecho, sem
 *   ocorrência; `riskIntensity` 0 (DEC-15), o desenho em azul fica para o B-27;
 * - **risco**: modelo de chuva forte **e** trecho suscetível (GeoSampa) ou crônico; grau **alto**
 *   com trecho crônico ou na mancha de 5 anos, senão **moderado** (docs/11 §2.1);
 * - **sem risco**: o resto.
 * O estado não muda o nível da cena (quem decide é o `decideSceneLevel`): trecho em risco nunca
 * passa de ATENÇÃO, o que o modelo sozinho já dá. O desenho em azul fica para o B-27 (`riskIntensity`
 * continua só no confirmado).
 */
export function evaluateSegmentStates(input: EvaluateSegmentStatesInput): RoadFloodFeatureCollection {
  return {
    type: 'FeatureCollection',
    features: input.roads.features.map((feature) => {
      const segmentId = feature.properties.segmentId
      const propensity =
        segmentId !== undefined
          ? toSegmentPropensity(
              input.segmentFloodDays.get(segmentId) ?? 0,
              feature.properties.susceptibility?.grade ?? null,
            )
          : null
      const segmentState = stateOf(
        feature,
        input.signals,
        propensity?.chronic ?? null,
        segmentId !== undefined && (input.probableSegmentIds?.has(segmentId) ?? false),
      )
      return {
        ...feature,
        properties: {
          ...feature.properties,
          segmentState,
          evidenceOrigin: STATE_ORIGIN[segmentState],
          propensity,
        },
      }
    }),
  }
}
