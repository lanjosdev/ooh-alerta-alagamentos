import { Navigation } from 'lucide-react'
import { EmptyState } from '@/components/patterns/EmptyState'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  countSegmentStates,
  effectLabel,
  formatBearing,
  formatDistanceMeters,
  formatFlag,
  qualityLabel,
  SCENE_DRIVER_LABELS,
  SEGMENT_STATE_LABELS,
  validityLabel,
} from '@/features/monitoring/utils/sceneEvidence'
import type { OohAlertDecision } from '@/types/alerts'
import type { RoadFloodFeature } from '@/types/player'

export interface SceneEvidencePanelProps {
  decision: OohAlertDecision
  /** Trechos da cena; vazio fora do Player (regiões ou coordenada sem cena). */
  features: readonly RoadFloodFeature[]
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <span className="text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
        {label}
      </span>
      <span className="text-foreground">{value}</span>
    </div>
  )
}

/**
 * Vizinhança da cena na aba Técnico (B-25): motivo da cena com via alvo e raio, ocorrência visível
 * que só garante ATENÇÃO, ocorrências localizadas (qualidade, distância, rumo, visibilidade, efeito
 * e validade), prováveis e a contagem de trechos por estado.
 */
export function SceneEvidencePanel({ decision, features }: SceneEvidencePanelProps) {
  const driver = decision.sceneDriver
  const located = decision.flooding.locatedPoints ?? []
  const probable = decision.flooding.probableSegments ?? []
  const stateCounts = countSegmentStates(features)
  const visible = decision.visibleOccurrence ?? null

  if (!driver && located.length === 0 && probable.length === 0 && stateCounts.length === 0) {
    return null
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-1.5">
          <Navigation className="h-4 w-4 text-primary" aria-hidden="true" />
          <span>Vizinhança da Cena</span>
        </CardTitle>
        <CardDescription>
          Motivo da cena, ocorrências localizadas, prováveis e estado dos trechos
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-xs">
        {driver ? (
          <section
            aria-label="Motivo da cena"
            className="grid grid-cols-2 gap-2 rounded-md border border-border bg-muted/30 p-2.5 sm:grid-cols-4"
          >
            <Field label="Motivo" value={SCENE_DRIVER_LABELS[driver.kind]} />
            <Field label="Via citada (feeds)" value={driver.streetName ?? '—'} />
            <Field label="Na via alvo" value={formatFlag(driver.onTarget)} />
            <Field label="No raio" value={formatFlag(driver.withinRadius)} />
          </section>
        ) : null}

        {visible ? (
          <section
            aria-label="Ocorrência visível"
            className="grid grid-cols-2 gap-2 rounded-md border border-border bg-muted/30 p-2.5 sm:grid-cols-4"
          >
            <Field label="Ocorrência visível" value={visible.streetName} />
            <Field label="Distância" value={formatDistanceMeters(visible.distanceMeters)} />
            <Field label="Grau" value={visible.passable ? 'Transitável' : 'Intransitável'} />
            <Field label="Desde" value={visible.startedAt ?? '—'} />
          </section>
        ) : null}

        <section aria-label="Ocorrências localizadas" className="space-y-1.5">
          <h4 className="font-semibold text-foreground">Ocorrências localizadas</h4>
          {located.length === 0 ? (
            <EmptyState
              title="Nenhuma ocorrência na área"
              description="O CGE não tem ocorrência localizada nos trechos desta cena."
            />
          ) : (
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full text-left">
                <thead className="bg-muted/40 text-[10px] tracking-wide text-muted-foreground uppercase">
                  <tr>
                    <th className="px-2 py-1.5">Via</th>
                    <th className="px-2 py-1.5">Localização</th>
                    <th className="px-2 py-1.5">Distância</th>
                    <th className="px-2 py-1.5">Rumo</th>
                    <th className="px-2 py-1.5">No raio</th>
                    <th className="px-2 py-1.5">Visível</th>
                    <th className="px-2 py-1.5">Efeito</th>
                    <th className="px-2 py-1.5">Validade</th>
                  </tr>
                </thead>
                <tbody>
                  {located.map((point) => (
                    <tr
                      key={`${point.street}-${point.reference ?? ''}-${point.timeWindow ?? ''}`}
                      className="border-t border-border"
                    >
                      <td className="px-2 py-1.5 text-foreground">
                        {point.street}
                        {point.passable ? '' : ' (intransitável)'}
                      </td>
                      <td className="px-2 py-1.5">{qualityLabel(point.location.quality)}</td>
                      <td className="px-2 py-1.5">
                        {formatDistanceMeters(point.location.distanceMeters)}
                      </td>
                      <td className="px-2 py-1.5">
                        {formatBearing(point.location.bearingDegrees)}
                      </td>
                      <td className="px-2 py-1.5">{formatFlag(point.location.withinRadius)}</td>
                      <td className="px-2 py-1.5">{formatFlag(point.location.visible)}</td>
                      <td className="px-2 py-1.5">{effectLabel(point.location.effect)}</td>
                      <td className="px-2 py-1.5">{validityLabel(point.location.validity)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {probable.length > 0 ? (
          <section aria-label="Trechos prováveis" className="space-y-1.5">
            <h4 className="font-semibold text-foreground">Trechos prováveis</h4>
            <ul className="space-y-1">
              {probable.map((segment) => (
                <li
                  key={segment.segmentId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/30 px-2.5 py-1.5"
                >
                  <span className="text-foreground">{segment.streetName}</span>
                  <span className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="outline">{formatDistanceMeters(segment.distanceMeters)}</Badge>
                    {segment.onTarget ? <Badge variant="outline">Via alvo</Badge> : null}
                    <Badge variant="outline">{segment.floodDays5y} dias em 5 anos</Badge>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {stateCounts.length > 0 ? (
          <section aria-label="Trechos por estado" className="space-y-1.5">
            <h4 className="font-semibold text-foreground">Trechos por estado</h4>
            <div className="flex flex-wrap gap-1.5">
              {stateCounts.map(({ state, count }) => (
                <Badge key={state} variant="outline">
                  {SEGMENT_STATE_LABELS[state]}: {count}
                </Badge>
              ))}
            </div>
          </section>
        ) : null}
      </CardContent>
    </Card>
  )
}
