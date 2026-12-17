# 04 — Escopo: Alertas de Vias Vizinhas no Player DOOH

> **Status:** Proposto — diagnóstico registrado, decisões de implementação em aberto (seção 4).
> **Base:** codebase após a PoC do Player Criativo DOOH ([03 — Escopo da PoC](./03-escopo-poc-player-dooh.md)).

Este documento registra a mudança de foco do Player DOOH: a peça de um ponto OOH **não deve alertar apenas sobre a via alvo**, mas exibir **com a mesma importância** os alertas e ocorrências das **vias vizinhas (arredores)**. O objetivo é preventivo: o motorista que passa pela tela precisa saber **quais vias próximas evitar**. Se apenas a via alvo for destacada e ela já estiver inundada, o aviso chega tarde demais para mudar a rota.

---

## 1. Objetivo

- Tratar o ponto OOH como **centro de uma área de decisão de rota**, não como monitor de uma única via.
- Dar às vias vizinhas afetadas **o mesmo peso visual e editorial** da via alvo.
- Diferenciar com clareza **ocorrência confirmada** (CGE-SP) de **risco presumido** (meteorologia + suscetibilidade histórica).
- Orientar o desvio: indicar **quais vias evitar** e, quando houver dado, **em qual sentido**.

---

## 2. Diagnóstico da Codebase Atual

O pipeline atual (`GetPlayerSceneService` → `EvaluateRiskService` → `matchRoadRisk` → `buildPlayerEditorial` → `FloodGenerativeMap`) foi desenhado em torno da via alvo. As vias vizinhas só aparecem por efeito colateral.

### 2.1 Dados — os arredores mal são enxergados

| # | Deficiência | Onde |
| :--- | :--- | :--- |
| D1 | **A vizinhança é pequena.** No clique livre, o Overpass consulta `300 m`. O raio de `450 m` só é usado no fallback, quando a primeira consulta não retorna nada. Isso cobre pouco mais que o cruzamento. | `backend/src/providers/overpass/overpass-road-geometry-provider.ts` |
| D2 | **Os snapshots curados têm poucas vizinhas.** Cada um dos 7 ativos traz só 2 a 5 nomes de via, colados ao corredor. Uma ocorrência numa via próxima fora do snapshot não tem geometria onde ser desenhada. | `backend/src/repositories/in-memory/curated-ooh-geometries.ts` |
| D3 | **O CGE-SP não tem coordenada.** O `FloodingPoint` traz só `zone`, `neighborhood`, `street`, `reference` e `direction`. A ligação com o mapa depende apenas do nome da via, e `reference`/`direction` são ignorados. | `backend/src/providers/flooding-monitor-provider.ts` |
| D4 | **A vizinhança é definida pela zona CGE, não pela distância.** As zonas são macrorregiões (Sul, Oeste, Centro…). Ocorrências distantes na mesma zona elevam a severidade, enquanto vias vizinhas de **outra zona** são descartadas (caso comum em limites, como as marginais). | `backend/src/services/alerts/get-location-alert-service.ts` (`pointsInZone`) |
| D5 | **Um clique sem estação CGE próxima perde o CGE.** Nesse caso `zone: null`, então `pointsInZone = []`. | `get-location-alert-service.ts` (`resolveLocation`) |
| D6 | **O filtro de tipo de via esconde ruas.** A consulta primária só aceita `motorway` até `tertiary`. Ruas `residential`/`unclassified`, que alagam com frequência e servem de rota de fuga, só entram no fallback. | `overpass-road-geometry-provider.ts` (`PRIMARY_HIGHWAY_REGEX`) |

### 2.2 Decisão — severidade única, centrada no alvo

| # | Deficiência | Onde |
| :--- | :--- | :--- |
| D7 | **Existe um só `severityLevel` para a cena.** Não há risco por via, então não dá para expressar "alvo OK, vizinha X intransitável". | `backend/src/services/alerts/evaluate-risk-service.ts` |
| D8 | **A via alvo é pintada por presunção.** Com severidade `>= 1`, o `isPrimaryCorridor` sempre recebe mancha, mesmo sem evidência. Quando a ocorrência real está na vizinha, o alvo aparece inundado e a mensagem fica invertida. | `backend/src/services/player/match-road-risk.ts` (`calculateRiskIntensity`) |
| D9 | **Não há hierarquia entre evidência e presunção.** O alvo sem evidência recebe a base `0,3–0,8`. Uma vizinha com CGE confirmado recebe a mesma base `+0,25`. Visualmente as duas ficam quase iguais. | `match-road-risk.ts` |
| D10 | **A suscetibilidade do GeoSampa pesa como alagamento.** Com qualquer alerta meteorológico (nível 1 ou mais), toda via em área alagável histórica ganha mancha, o que dilui o sinal das ocorrências reais. | `match-road-risk.ts` |
| D11 | **A via inteira é pintada.** O match por nome acende todos os segmentos homônimos dentro do raio, não o trecho da ocorrência (referência e sentido). | `match-road-risk.ts` (`streetsMatch`) |

### 2.3 Editorial — o texto só fala da via alvo

| # | Deficiência | Onde |
| :--- | :--- | :--- |
| D12 | **Os textos não citam as vias afetadas.** `headline`, `riskWindowLabel` e `statusNote` nunca nomeiam as vias. "ALAGAMENTO INTRANSITÁVEL NA VIA" é exibido mesmo quando o ponto intransitável está em outra via da zona. | `backend/src/services/player/build-player-editorial.ts` |
| D13 | **"Via sem risco" pode aparecer com vizinha afetada.** O estado `NORMAL` é decidido pela severidade, não pelo estado das vizinhas. | `build-player-editorial.ts` |
| D14 | **Não há orientação de desvio.** Falta um texto como "Evite a Av. X sentido Centro". O campo `direction` do CGE não é aproveitado. | `build-player-editorial.ts` |

### 2.4 Visual — as vizinhas são anônimas

| # | Deficiência | Onde |
| :--- | :--- | :--- |
| D15 | **A mancha não diferencia tipos de via.** O frontend recebe `matchedCge`, `matchedCgeImpassable` e `isPrimaryCorridor`, mas usa só `riskIntensity`. Não há rótulo, ícone de intransitável nem cor distinta para ocorrência confirmada. | `frontend/src/features/player/components/FloodGenerativeMap.tsx`, `frontend/src/types/player.ts` |
| D16 | **Ocorrências fora do quadro somem.** A câmera dos ativos curados é fixa e não existe indicador como "+2 alagamentos a 800 m ao norte". | `get-player-scene-service.ts` (câmera), `FloodGenerativeMap.tsx` |
| D17 | **Uma severidade alta pode aparecer sem mancha.** Se a ocorrência que elevou o nível estiver numa via fora da geometria carregada, a peça mostra "CRÍTICO" sem mancha, ou só com a mancha presumida no alvo. | Combinação de D2, D4 e D8 |

### 2.5 Linguagem visual — risco × ocorrência real

Hoje a mancha **não diferencia** alerta de risco (presumido) de ocorrência real (confirmada pelo CGE-SP), nem por cor nem pelo grau de intensidade de cada tipo.

**Como a mancha é desenhada hoje:**
- **Paleta fixa e única:** toda mancha usa os mesmos três tons azul/ciano, em camadas de halo, corpo e núcleo (`FLOOD_COLOR_OUTER_GLOW`, `FLOOD_COLOR_MID_BODY`, `FLOOD_COLOR_CORE_CYAN` em `frontend/src/features/player/styles/mapStyles.ts`). Nenhum tom depende do tipo de dado, e a cor de destaque white-label também não afeta a mancha.
- **Dois controles de intensidade:**
  1. **Severidade da cena (`0–3`)**, aplicada igualmente a todas as vias via `SEVERITY_VISUAL_PROFILES` (multiplicador de largura, opacidade do brilho, velocidade do fluxo e força do pulso).
  2. **`riskIntensity` por via (`0–1`)**, que aumenta largura e opacidade de cada trecho em `buildFloodLayers` (`frontend/src/features/player/components/FloodGenerativeMap.tsx`).
- `matchedCge`, `matchedCgeImpassable` e `inGeoSampaZone` chegam ao frontend, mas **não são lidos na renderização**. Só servem para compor o `riskIntensity` no backend. O Player também não tem legenda.

**Intensidade resultante (`calculateRiskIntensity`: base da severidade + bônus de evidência, truncada em `1`):**

| Situação da via | Sev. 1 | Sev. 2 | Sev. 3 |
| :--- | :---: | :---: | :---: |
| Via alvo sem evidência (presumido) | 0,30 | 0,55 | 0,80 |
| Só área alagável histórica (GeoSampa) | 0,45 | 0,70 | **0,95** |
| CGE ativo transitável | — | 0,80 | 1,00 |
| CGE ativo intransitável | — | **0,95** | 1,00 |

| # | Deficiência | Onde |
| :--- | :--- | :--- |
| D18 | **Risco e ocorrência não se distinguem por cor, padrão ou ícone.** Um trecho presumido e um trecho com alagamento confirmado usam a mesma paleta e o mesmo estilo de traço. | `mapStyles.ts`, `FloodGenerativeMap.tsx` |
| D19 | **Risco presumido pode aparecer igual a ocorrência real.** Uma via só em área GeoSampa no nível 3 (`0,95`) fica idêntica a uma via **intransitável confirmada** no nível 2 (`0,95`). A via alvo sem evidência no nível 3 (`0,80`) fica igual a um alagamento transitável real no nível 2. | `match-road-risk.ts` (`calculateRiskIntensity`) |
| D20 | **O truncamento em `1` apaga a gradação no nível 3.** Ocorrência transitável, intransitável e intransitável em zona GeoSampa resultam todas em `1,00`. | `match-road-risk.ts` |
| D21 | **A severidade da cena pesa mais que a evidência da via.** `SEVERITY_VISUAL_PROFILES` muda largura, brilho e velocidade de todas as vias de uma vez. Uma via presumida num cenário crítico pulsa mais forte que uma ocorrência real num cenário de alerta. | `mapStyles.ts`, `FloodGenerativeMap.tsx` |
| D22 | **A gradação restante é imperceptível em DOOH.** Entre `0,80` e `1,00`, o halo externo passa de cerca de `49 m` para `56 m`, com alfa um pouco maior. É uma diferença ilegível para quem vê a tela por poucos segundos. | `FloodGenerativeMap.tsx` (`getWidth` / `getColor`) |
| D23 | **Não há legenda.** O espectador não tem como interpretar o que cor, espessura ou pulso significam. | `PlayerCanvas.tsx` / `FloodGenerativeMap.tsx` |

---

## 3. Requisitos Propostos

### 3.1 Dados e proximidade
- **R1 — Ocorrências posicionadas:** geocodificar cada ponto CGE-SP ativo (`street` + `reference` + `neighborhood`) para uma posição ou trecho aproximado, com cache TTL longo.
- **R2 — Vizinhança por distância:** substituir o filtro por zona CGE por um **raio de influência** a partir do ponto OOH, sem restrição de zona. **Refinamento (30/11/2026):** o conjunto avaliado é, no mínimo, **tudo o que a câmera fixa mostra** (maior área entre 9:16 e 16:9), mais uma margem para os indicadores fora do quadro (R12). **Decidido em 30/11/2026 (DEC-10):** margem de 500 m e todas as vias com nome, inclusive residenciais. Ver [docs/11 §5](./11-matriz-decisao-motor-risco.md). **Extração entregue na etapa 2 (B-12, 01/12/2026):** cada ponto tem os trechos (alvo e vizinhos) do conjunto avaliado, com distância até o ponto; a vizinhança por distância no motor (B-19) segue para a etapa 4.
- **R3 — Raio e geometria adequados a decisões de rota:** ampliar a consulta de geometria para cobrir as vias de acesso e desvio, incluindo ocorrências dentro do raio mesmo fora do snapshot curado. **Etapa 2:** a geometria cobre a área avaliada inteira, com todas as vias com nome; uma ocorrência do CGE conta como próxima quando casa com o corredor alvo ou com uma via que tem trecho a até 300 m (provisório, docs/11 §8.1).

### 3.2 Decisão por via
- **R4 — Risco por via:** cada trecho relevante tem estado próprio, com os **estados canônicos** do [docs/11 §2.3](./11-matriz-decisao-motor-risco.md) (`sem_risco`, `risco_moderado`, `risco_alto`, `provavel`, `confirmado_transitavel`, `confirmado_intransitavel`), que substituem os nomes propostos originalmente (`presumido`, `confirmado-*`). O nível da cena segue a matriz do [docs/11 §3](./11-matriz-decisao-motor-risco.md): trechos em risco **nunca elevam** a cena acima de ATENÇÃO; só provável e confirmado **próximos** elevam, preservando a origem. **No payload desde o PR 4B (07/12/2026):** `segmentState`, `evidenceOrigin` e `propensity` em cada trecho de `/v1/player/scene` (o provável entra no PR 4C).
- **R5 — Evidência acima de presunção:** a via alvo só é pintada como alagada com evidência, ou com estilo explicitamente "presumido". A suscetibilidade GeoSampa reforça o risco, mas sozinha não equivale a ocorrência (papel detalhado em [docs/07](./07-avaliacao-geosampa-suscetibilidade.md)).
- **R6 — Trecho, não via inteira:** quando houver posição (R1), destacar só o trecho próximo à ocorrência.

### 3.3 Editorial
- **R7 — Vias afetadas no texto:** listar as vias vizinhas afetadas, com prioridade para intransitáveis e as mais próximas, respeitando o limite de caracteres do template. **Regra registrada em 03/12/2026 (DEC-14):** no máximo **uma via** do tipo que decide a cena, mais "e outras N vias" (contando vias, não trechos); a via citada segue corredor alvo → mais próxima → mais dias com alagamento em 5 anos; vias em risco nunca são citadas pelo nome ([docs/11 §4](./11-matriz-decisao-motor-risco.md)). **Revista em 08/12/2026 para a peça visual:** o título não cita via ("VIA PRÓXIMA ALAGADA", "ALAGAMENTO NESTA VIA", "CHUVA FORTE PREVISTA"); o "onde" fica com o mapa e um slide 2 opcional com as vias (B-55); os feeds JSON/RSS continuam citando a via. Matriz completa na DEC-14 e no B-24 do [docs/10](./10-roadmap-e-backlog.md).
- **R8 — Orientação de desvio:** exibir uma mensagem do tipo "Evite: Av. X (sentido Y)" quando houver `direction`. No provável: "R. X costuma alagar: evite." (PR 4C).
- **R9 — Estado normal correto:** "sem risco" só aparece quando alvo **e** vizinhas estão sem risco. Com o alvo livre e uma vizinha afetada, a peça usa uma mensagem própria (ex.: "Via livre • Alagamento a 600 m na Av. X"). **Etapa 4 (PR 4B):** ocorrência no trecho fora do raio sai como "ALAGAMENTO A 1,2 KM" e "Alagamento na Av. X (CGE, desde 15:38).", nunca com o texto de previsão; o confirmado diz desde quando, nunca até quando.

### 3.4 Visual
- **R10 — Linguagem visual em dois eixos independentes** (resolve D18–D22), mantendo a estética editorial do template:
  - **Eixo 1 — Tipo:** **risco presumido** (meteorologia e suscetibilidade GeoSampa; a via alvo sem evidência deixou de ser presumida, DEC-12) e **ocorrência real** (CGE-SP) com aparência inconfundível. Exemplo: risco em azul translúcido ou tracejado; ocorrência em cor sólida de contraste, com ícone. Como o CGE-SP registra ocorrências com atraso, a [avaliação de fontes em tempo real (docs/05)](./05-avaliacao-fontes-tempo-real.md) propõe um nível intermediário, **"provável"** (chuva observada agora sobre ponto crônico), que passaria a compor este eixo: **risco → provável → confirmado**.
  - **Eixo 2 — Grau dentro de cada tipo:** risco em escala própria (baixo → alto, a partir da meteorologia e da suscetibilidade); ocorrência em **transitável** × **intransitável**, com contraste legível em DOOH, não só alguns metros de largura a mais.
  - O grau de uma via **não deve ser multiplicado pela severidade da cena inteira**. A severidade global continua valendo para texto e selo, mas não deve fazer um trecho presumido parecer mais grave que uma ocorrência real.
  - Os campos de evidência (`matchedCge`, `matchedCgeImpassable`, `inGeoSampaZone`, ou o estado por via de R4) passam a ser lidos diretamente na renderização, em vez de colapsados num único `riskIntensity`.
- **R10b — Legenda compacta:** exibir na peça uma legenda mínima (ex.: "Risco" / "Alagamento" / "Intransitável") que seja legível em `9:16` e `16:9` e também no Modo Player Limpo (resolve D23). **Decidido em 03/12/2026 (B-28):** duas entradas, o azul em degradê ("Pode alagar") e o vermelho ("Alagamento (CGE)"); só aparece quando há mancha e mostra só as cores presentes; o ícone de bloqueio só aparece com intransitável.
- **R11 — Rótulos nas vias afetadas:** marcador ou rótulo curto sobre cada ocorrência confirmada.
- **R12 — Enquadramento e indicadores fora do quadro:** ajustar a câmera para incluir as ocorrências próximas relevantes, ou exibir indicadores de direção e distância para as que ficarem fora.

#### 3.4.1 Codificação visual (DEC-13 proposta; DEC-15 decidida em 03/12/2026)

**Direção decidida em 03/12/2026 (DEC-15, revisão da DEC-12), que substitui a tabela de 30/11/2026 mais abaixo onde elas divergem:**
- **Risco e provável em azul graduado** por opacidade, largura e tom, **sem animação**: moderado ~25%, alto ~55–60%, provável ~95–97%, com ícone de gota estático no provável (a confirmar). Saem a hachura, a borda tracejada e o pulso.
- **Vermelho só no confirmado**, que continua o mais destacado.
- **Na etapa 4**, o provável sai só no estado do trecho, no selo e no texto, com `riskIntensity = 0` (sem mancha); o desenho em azul é do B-27 (etapa 5).

**Regras de desenho (registradas em 03/12/2026, para o B-27 e o B-28):**
- os níveis do azul são **degraus**, não contínuos (moderado, alto, provável);
- o azul pinta **só o trecho baixo** (`lowStretches`, B-22), nunca o segmento OSM inteiro;
- **piso de opacidade ajustável:** se 25% sumir no quadro real, o moderado sobe para ~30–35% e o alto para ~60–65%;
- o confirmado é **mais largo que o provável** e tem marcador;
- a **legenda mostra só as cores presentes**; o **ícone de bloqueio aparece só com intransitável**;
- a força vem do trecho, não da cena ([docs/11 §4.1](./11-matriz-decisao-motor-risco.md)): nem o nível da cena nem a força da chuva mudam o desenho. No PR 4A, o `riskIntensity` do payload já é fixo pelo grau da ocorrência (transitável 0,7, intransitável 1).

**Entregue no PR 5B (16/12/2026, B-27 e B-22 desenho)**, em `frontend/src/features/player/utils/segmentVisual.ts` (módulo puro, sem deck.gl) e constantes em `styles/mapStyles.ts`. Valores iniciais, a validar em quadro real (DEC-13):
- azul em 3 degraus: moderado 25% (`BLUE_OPACITY_FLOOR`), alto 58%, provável 96%, com o tom escurecendo e a largura de 10, 12 e 14 m (mínimo de 3 px);
- o azul do **risco** pinta o `lowStretches`; **trecho sem recorte** (crônico sem mancha GeoSampa, resposta sem `susceptibility`) é desenhado **inteiro**, até 250 m (decidido em 16/12/2026);
- o **provável** é sempre desenhado no **trecho inteiro**, mesmo com recorte: ele vem do histórico de ocorrências do trecho, não da mancha GeoSampa, e o recorte curto virava um traço pequeno no quadro (decidido em 17/12/2026, depois da verificação na Marginal Tietê);
- vermelho no trecho inteiro do confirmado, com contorno branco (+6 m): 18 m no transitável e 24 m no intransitável (mínimo de 5 e 7 px), sempre mais largo que o provável;
- marcador estático no trecho vermelho, na posição da ocorrência (`location.position`, PR 5A) ou no meio do trecho; o intransitável tem marcador maior com a barra de bloqueio;
- saíram o `SEVERITY_VISUAL_PROFILES`, o shader de fluxo, o pulso, o laço de `requestAnimationFrame` e o ciano: o mesmo trecho é desenhado igual em ATENÇÃO, ALERTA ou CRÍTICO;
- resposta sem `segmentState` (anterior ao PR 4B): só o confirmado, pelo `riskIntensity > 0`;
- a **gota estática no provável** (DEC-15, "a confirmar") **não entrou**: fica para a validação em quadro real.
No navegador (Marginal Tietê, 16:9, `simulate=attention`), o degrau de 25% ficou visível sobre o mapa P&B, e o azul cobre boa parte das vias ao sul do ponto (70% dos trechos são grau alto). Esse volume é o ponto a validar na DEC-13.

**Proposta de 30/11/2026 (histórico):**

**Princípio:** **vermelho só para o que aconteceu de fato.** Risco e provável ficam na família do azul (água); o vermelho fica reservado à ocorrência confirmada, de modo que a cor mais forte nunca aparece por causa de uma previsão (antialarmismo, [docs/06](./06-criterios-horizonte-e-antialarmismo.md)). Evitar laranja/âmbar como cor de tipo, para não confundir com a cor da marca do anunciante na peça.

**Mapa, por trecho:** cada tipo é diferenciado por mais de um atributo ao mesmo tempo (cor, preenchimento, ícone e animação), para ser legível à distância e por quem tem daltonismo.

| Tipo | Cor | Preenchimento | Ícone | Animação | Grau |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Risco** | azul claro | **sem mancha de água**: contorno ou hachura discreta sobre o trecho suscetível (C6 do docs/06) | nenhum | respiração lenta | no máximo **2 graus** (moderado / alto), com estilos bem distintos (ex.: contorno simples × hachura) |
| **Provável** | azul intenso | mancha de água sólida com borda tracejada | gota | pulso moderado | um grau só |
| **Confirmado** | vermelho | mancha sólida | marcador no ponto da ocorrência | fixo, sem pulso | **intransitável** ganha ícone de bloqueio e rótulo |

**Visual por trecho, sem distinção de papel (decidido em 02/12/2026, [docs/11 §4.1](./11-matriz-decisao-motor-risco.md)):** dentro da visão do mapa, a via alvo e as vizinhas são analisadas e desenhadas pelos mesmos critérios de tipo (risco, provável, confirmado) e grau (moderado/alto, transitável/intransitável). A via alvo não tem destaque visual próprio; o único marcador do ponto é o pin "você está aqui". O papel alvo/vizinho só influencia o nível da cena (DEC-11) e a ordem das vias no texto (B-24).

O confirmado fica parado de propósito: o que é fato não "pisca"; o movimento fica para o que ainda é incerto. **A mancha de água só aparece em provável e confirmado**; o risco nunca imita água (corrigido em 30/11/2026 após auditoria, para alinhar ao C6). Ocorrência com **localização aproximada** (só pelo nome da via) aparece como rótulo/indicador, nunca como mancha na via inteira.

**Estrutura da peça (de cima para baixo):**
1. **Selo de nível da cena** (NORMAL, ATENÇÃO, ALERTA, **CRÍTICO**): calculado pela matriz de decisão do [docs/11](./11-matriz-decisao-motor-risco.md), informando a origem (ex.: "ALERTA — alagamento confirmado", "CRÍTICO — intransitável").
2. **Mapa fixo do ponto** com as manchas por trecho conforme a tabela, e rótulos curtos nas vias com ocorrência (R11).
3. **Legenda compacta** (R10b) mostrando **só os tipos presentes** no momento.
4. **Texto** priorizando confirmado → provável → risco, citando as vias e o que fazer (ex.: "R. X intransitável: use a Av. Y"). Quantidade de vias: DEC-14.
5. **Rodapé** com horário da última atualização e fonte (ex.: "CGE-SP • atualizado 15:05"), atendendo ao critério de transparência.

**Validação antes de decidir:** testar duas ou três variações num quadro real do relógio (9:16) e em 16:9, olhando à distância. Incluir o caso **provável pulsando × confirmado parado**: movimento atrai mais atenção que cor, e o olhar não deve ir primeiro para o incerto. Se isso acontecer, dar ao confirmado um sinal discreto de movimento (por exemplo, no ícone).

### 3.5 Contrato da API
- **R13 — Payload de vizinhança em `/v1/player/scene`:** expor a lista de ocorrências próximas (`streetName`, `status`, `distanceMeters`, `bearing`, `direction`, `reference`, `source`), e um estado por feature viária que substitua ou complemente `riskIntensity`. A mudança deve ser retrocompatível ou versionada, e documentada em `backend/API.md`. **Parte entregue (aditiva):** o estado por feature no PR 4B (`segmentState`, ao lado do `riskIntensity`) e as ocorrências localizadas no PR 4A (`decision.flooding.locatedPoints`); a lista completa com direção e rumo fica no B-25. **Entregue no PR 5A (16/12/2026, B-25):** `location.position`, `bearingDegrees`, `visible` e `withinRadius` por ocorrência, `sceneDriver.onTarget`/`withinRadius`, `decision.visibleOccurrence` e a aba Técnico com ocorrências, prováveis e trechos por estado. O `riskIntensity` segue ao lado do `segmentState` (retrocompatível).
- **Um motor nas saídas (PR 4D, B-45):** `by-coordinates` a até 30 m de um ponto preparado decide pelos trechos do ponto (mesmo nível do Player); `simulate=` ganhou cenários por trecho (provável na via alvo ou numa vizinha, intransitável na via alvo, intransitável numa vizinha fora do raio); toda decisão traz `coverage` (trechos preparados, histórico do piloto, estação a até 4 km). As vizinhas nos feeds continuam com a DEC-08 (B-26). As regiões ficam descontinuadas (DEC-25).

---

## 4. Decisões em Aberto

| Tema | Pergunta | Opções iniciais |
| :--- | :--- | :--- |
| Raio de influência | Qual distância define "vizinha relevante"? | Raio fixo (ex.: 1–2 km); raio por tipo de via; raio configurável por ativo OOH. **Decidido em 30/11/2026 (DEC-10, docs/11 §5):** área visível na câmera fixa (maior entre 9:16 e 16:9) + margem de 500 m, com todas as vias com nome |
| Geocodificação CGE | Como posicionar ocorrências sem coordenada? | Nominatim (`street` + `reference`); interseção com geometria OSM da via pelo `neighborhood`; tabela curada de pontos recorrentes |
| Peso alvo × vizinhas | Uma vizinha intransitável eleva a cena a `CRÍTICO`? | Máximo simples; máximo ponderado pela distância; severidade dupla (alvo / arredores). **Decidido em 03/12/2026 e revisto em 07/12/2026 (DEC-11, docs/11 §2.2 e §3):** trechos em risco nunca elevam a cena acima de ATENÇÃO; provável e confirmado a até 300 m elevam com o mesmo peso no alvo e nas vizinhas; CRÍTICO exige ocorrência intransitável localizada no trecho; fora do raio (visível) ou sem posição no bairro do ponto, só ATENÇÃO. Em vigor desde o PR 4A |
| Presunção no alvo | Manter a mancha presumida no alvo sem evidência? | **Decidido em 30/11/2026 (DEC-12):** sem mancha de água sem evidência local; a mancha de água só existe em provável e confirmado (§3.4.1, C6 do docs/06). **Revisto em 03/12/2026 (DEC-15):** o risco aparece em azul claro graduado, sem hachura; o vermelho só existe com ocorrência |
| Codificação visual risco × ocorrência | Qual combinação de atributos separa os tipos e os graus sem poluir o mapa P&B editorial? | Cor distinta por tipo (ex.: azul = risco, vermelho/âmbar = ocorrência); mesmo matiz com padrão diferente (tracejado × sólido); ícones ou rótulos sobre ocorrências; combinação desses atributos. **Recomendação registrada em §3.4.1** |
| Animação por tipo | O fluxo/pulso animado vale para os dois tipos? | Animação só em ocorrência real; animação em ambos com ritmos diferentes; risco estático. **Decidido em 03/12/2026 (DEC-15):** sem animação no risco e no provável; o azul se gradua por opacidade, largura e tom |
| Limite editorial | Quantas vias citar no texto? | 1–3 mais críticas/próximas; rotação entre ocorrências. **Registrado em 03/12/2026 (DEC-14):** uma via do tipo mais grave + "e outras N vias" (R7) |
| Feeds JSON/RSS | Os alertas de `/v1/alerts` e `/feed.xml` também passam a incluir vizinhas? | Sim, no mesmo contrato; só no Player |

---

## 5. Fora de Escopo desta Fase

- Cálculo de **rotas alternativas** (Google Maps Routes / OSRM). Esta fase só indica **o que evitar**, sem sugerir trajeto.
- Previsão de alagamento por trecho com modelos hidrológicos próprios.
- Integração com fontes pagas de tráfego e incidentes (Waze for Cities, TomTom, HERE).

---

## 6. Critérios de Aceite (Propostos)

- [ ] Com o alvo sem ocorrência e uma vizinha intransitável dentro do raio, a peça destaca a vizinha como confirmada, cita o nome dela no texto e **não** mostra "Via sem risco".
- [ ] Uma ocorrência CGE em outra zona, dentro do raio de influência, é considerada. Uma ocorrência na mesma zona, fora do raio, não eleva a severidade da cena.
- [ ] Ocorrências confirmadas e risco presumido são visualmente distinguíveis, no Preview OOH e no Modo Player Limpo.
- [ ] Dentro de cada tipo, o grau é legível: risco baixo × alto e ocorrência transitável × intransitável. Uma via presumida nunca aparece igual ou mais grave que uma ocorrência real, independentemente da severidade da cena.
- [ ] A peça exibe uma legenda compacta da linguagem visual nos formatos `9:16` e `16:9`.
- [ ] Ocorrências relevantes fora do enquadramento ganham indicador de direção e distância, ou a câmera passa a enquadrá-las.
- [ ] O payload de `/v1/player/scene` expõe as ocorrências próximas, documentado em `backend/API.md` e na aba Técnico.
- [ ] O replay histórico (`date`/`time`) e a simulação (`simulate=`) continuam funcionando com a nova lógica de vizinhança.
- [ ] Os gates obrigatórios do `backend/` e do `frontend/` passam com código de saída `0`.
