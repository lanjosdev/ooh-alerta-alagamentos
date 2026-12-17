# 11 — Proposta: Matriz de Decisão do Motor de Risco por Trecho

> **Status:** Proposto (30/11/2026) — documento central da frente de inteligência. Consolida as regras que ligam **evidências → estado de cada trecho → nível da cena → texto e visual da peça**. Valores numéricos (limiares, prazos, raios) são **a calibrar** (DEC-22, B-35, B-42) e não estão decididos.
> **Já decidido:** ausência de mancha de água sem evidência local (DEC-12, §4); conjunto avaliado (DEC-10, §5); visual por trecho sem destaque da via alvo (02/12/2026, §4.1). **Etapa 1 entregue em 30/11/2026:** classes de evidência, intensidade recente, quarentena e estabilidade em memória sobre o motor por cena (§8.1). As demais seções são propostas para DEC-11, DEC-15 e DEC-22.
> **Origem:** auditoria da documentação do motor de risco (30/11/2026), revisada após a segunda e a terceira auditorias no mesmo dia.
> **Relacionados:** [04 — Vias Vizinhas](./04-escopo-alertas-vias-vizinhas.md) · [05 — Fontes em Tempo Real](./05-avaliacao-fontes-tempo-real.md) · [06 — Antialarmismo](./06-criterios-horizonte-e-antialarmismo.md) · [07 — GeoSampa](./07-avaliacao-geosampa-suscetibilidade.md) · [08 — Base Histórica](./08-escopo-base-historica-alagamentos.md) · [10 — Roadmap](./10-roadmap-e-backlog.md)

Sem uma matriz única, cada etapa do roadmap tende a reinventar a regra e o motor novo corre o risco de trocar um tipo de alarmismo por outro. Este documento é a referência para o B-20 (risco por trecho), B-23 (provável), B-24 (editorial), B-25 (payload), B-27 (visual) e para os feeds.

---

## 1. Classes de Evidência

| Classe | Exemplos | Pode subir o nível? |
| :--- | :--- | :--- |
| **Modelo** | Previsão Open-Meteo, aviso INMET (vigente e pertinente) | Sim, até **ATENÇÃO** sozinho. Dois modelos **não** são duas evidências independentes. |
| **Observação local** | Chuva medida em estação CGE **dentro do raio máximo** do trecho (**intensidade recente**, não acumulado), radar (futuro) | Sim. É a única observação que corrobora um modelo acima de ATENÇÃO. Sozinha, leva a cena no máximo a **ATENÇÃO** ("chuva forte agora na região"). |
| **Observação oficial da zona** | "Estado de Atenção" declarado pelo CGE para a zona | **Não** eleva acima de ATENÇÃO, nem somada a um modelo: as zonas do CGE são macrorregiões e o estado é declarado com frequência no verão, o que levaria a zona inteira a ALERTA sem evidência local (problema D4/A4). Só **reforça o texto** da ATENÇÃO. |
| **Ocorrência** | Alagamento registrado pelo CGE (ao vivo) | Sim, diretamente, quando **próxima** ao ponto (seção 3), com o teto definido pela qualidade da localização (seção 2.2). |
| **Estática** | Suscetibilidade GeoSampa (manchas 5/25/100), histórico CGE, **ocorrências da Defesa Civil (SIGRC)** e pontos crônicos | **Não corrobora** um modelo nem sobe o nível por si. **Indica onde** o "provável" vale (trecho crônico ou suscetível) e define o **grau** do risco (seção 2.1). |

O SIGRC entra como **estático**: não tem horário, nome de via nem status de trânsito e é publicado em lote ([docs/08 §3.2](./08-escopo-base-historica-alagamentos.md)), então não confirma nada ao vivo.

**Regra de corroboração (C4 refinado):** acima de ATENÇÃO só com **modelo + observação local**, ou com **ocorrência** ou **provável** próximos. "Previsão + GeoSampa", "previsão + INMET" e "previsão + Estado de Atenção da zona" ficam em ATENÇÃO. A única forma de o dado estático influir no nível é **localizar** uma observação local, formando o "provável".

**Histórico só aumenta (C11):** ausência de registro no histórico **nunca reduz** o peso de um trecho, por causa da subnotificação (especialmente em ruas residenciais, pouco monitoradas pelo CGE).

**Leituras implausíveis:** uma leitura de estação muito acima das estações vizinhas no mesmo ciclo, ou um salto incompatível com a leitura anterior, fica em **quarentena** (não forma "provável") até ser confirmada no ciclo seguinte ou por outra estação. A estabilidade em ciclos consecutivos (C7) já atenua picos; a quarentena evita que um defeito de sensor isolado gere ALERTA.

**Latência acumulada do "provável":** a quarentena (ciclo seguinte) e a estabilidade (ciclos consecutivos) se somam, e o "provável" pode levar **de 10 a 15 min** para aparecer depois do início da chuva intensa. Esse atraso é calibrado junto com a métrica de antecedência (seção 8, DEC-22).

---

## 2. Estado de Cada Trecho

| Tipo do trecho | Quando | Grau (dentro do tipo) | Validade (C10) |
| :--- | :--- | :--- | :--- |
| **Sem risco** | Nenhuma evidência aplicável | — | — |
| **Risco** | Modelo indica chuva forte nas próximas horas **e** o trecho é suscetível (estática) | **Moderado** ou **alto** (seção 2.1), com estilos bem distintos | Enquanto o modelo sustentar, com estabilidade (C7) |
| **Provável** | **Observação local** de chuva intensa recente (estação dentro do raio máximo) sobre trecho crônico ou suscetível, sem registro CGE ainda | Um grau | **Expira** se a intensidade recente cair abaixo do limiar por N min sem renovação (a calibrar), com decaimento |
| **Confirmado** | Ocorrência CGE ao vivo **localizada no trecho** | Transitável / **intransitável** | Até o encerramento pela fonte, **com prazo máximo** e rebaixamento quando a chuva observada cessou há X min (o CGE também atrasa o encerramento). Sem estação dentro do raio máximo, usa a estação mais próxima só para o rebaixamento |

### 2.1 Grau do risco (onde o histórico pesa)

| Grau | Critério |
| :--- | :--- |
| **Alto** | Trecho **crônico** (histórico CGE ou ocorrências SIGRC recorrentes no trecho, B-17) **ou** dentro da mancha de **5 anos** do GeoSampa |
| **Moderado** | Trecho só dentro das manchas de **25 ou 100 anos**, sem histórico de ocorrências |

**Trecho crônico (B-17, 02/12/2026, provisório da DEC-22):** pelo menos **3 dias com alagamento em 5 anos** no trecho. Conta o CGE localizado no trecho (DEC-19) e o SIGRC a até 30 m, com cada dia contado uma vez (docs/08 §7). O limiar está em `backend/src/services/history/provisional-history-thresholds.ts`.
- **Distribuição dos 5 anos (localizador v3):** dos 254 trechos com alagamento nos 7 pontos e no ponto salvo, 148 tiveram 1 dia, 43 tiveram 2 dias e **63 tiveram 3 ou mais** (crônicos), com até 47 dias num trecho.
- **Por que 3 fica:** 3 dias separa os trechos recorrentes dos eventos isolados sem marcar quase tudo como crônico (25% dos trechos com registro).
- **Revisão:** pela DEC-22, na calibração (B-42). Pela C11, a falta de registro nunca rebaixa um trecho: ele fica "sem registro", não "não crônico confirmado". O grau **alto** por cronicidade e o "provável" sobre trecho crônico entram no motor na etapa 4 (B-20, B-23).

O grau muda o **estilo** do trecho e a ordem em que as vias aparecem no texto; **não muda o nível da cena** (C4). Enquanto a semântica das manchas não for confirmada (V-02) e a base histórica não existir (B-17), todo trecho suscetível conta como **moderado**. O mesmo critério de recorrência define os trechos crônicos onde o "provável" vale.

### 2.2 Qualidade da localização das ocorrências

Uma ocorrência CGE pode estar localizada no trecho (B-14) ou casada só pelo nome da via (localização aproximada). A localização aproximada aparece como **rótulo/indicador** na via, **nunca como mancha na via inteira** (manteria o problema D11/G3), e permite que o B-20 avance antes de o B-14 estar completo. Para não recriar o D4 (ocorrência a quilômetros na mesma avenida), o teto de cada ocorrência depende da localização:

| Localização da ocorrência | Efeito na cena (DEC-11, decidida em 03/12/2026 e revista em 07/12/2026) |
| :--- | :--- |
| **No trecho** (B-14), dentro do raio de proximidade | Até **CRÍTICO** (intransitável) ou **ALERTA** (transitável) |
| **No trecho**, fora do raio e **visível no quadro** | **ATENÇÃO**, nunca mais |
| **No trecho**, fora do quadro | Não eleva; fica na aba técnica (e no indicador fora do quadro do B-29, etapa 5) |
| **Aproximada**, no **mesmo bairro** do ponto ou num **bairro limítrofe** | **ATENÇÃO**, mesmo se intransitável, porque a posição é incerta. A proposta era ALERTA; no replay, gerou 3 falsos alarmes, todos de túneis e praças com referência "ALTURA DO N. 1" (TN Max Feffer, R. Jorge Duprat, TN S. João Paulo II, Pça. da Bandeira) |
| **Aproximada**, em **outro bairro**, ou **fora do piloto** | **Não eleva e não aparece na peça**; fica só na aba técnica. Como a posição é incerta, mostrá-la sugeriria um local possivelmente errado |

Uma ocorrência aproximada **não tem posição**, portanto **não tem distância** até o ponto. O texto cita a via e o bairro (ex.: "Alagamento na Av. X, região de Pinheiros"), nunca uma distância.

**Expectativa:** como o CRÍTICO exige localização no trecho, uma via intransitável sem posição aparece no máximo como ATENÇÃO. É conservador e intencional, e deve ser considerado nas demonstrações.

**Validade do confirmado (PR 4C, B-44, DEC-22 provisória):** aplicada às ocorrências que elevam, antes da decisão, e registrada em `location.validity`:
- **prazo máximo:** mais de 6 h desde o início registrado pelo CGE → teto ATENÇÃO (`prazo_esgotado`); a ocorrência segue pintada e citada;
- **rebaixamento:** mais de 2 h e a estação do local sem chuva (intensidade efetiva < 1 mm/h) há 60 min → o teto cai um nível (`rebaixado`): CRÍTICO vira ALERTA, ALERTA vira ATENÇÃO. A estação é a do raio de 4 km ou, sem nenhuma, a mais próxima (só para isso). Sem dado (rotina reiniciada há pouco, estação fora do ar ou replay), não rebaixa;
- o piso é ATENÇÃO: o que só garantia ATENÇÃO ou ficava na aba técnica não muda.

**Localização entregue para o histórico (B-14, DEC-19, 02/12/2026):** `locateCgeOccurrence` (`backend/src/services/history/`) devolve `trecho`, `aproximada` ou `fora_do_piloto`.
- `trecho`: cruzamento da via com a referência, meio do túnel ou tabela curada. Na amostra de duas temporadas, 69% das ocorrências na área dos 7 pontos.
- `aproximada`: via na área, posição não resolvida.
- `fora_do_piloto`: outra parte da mesma via, ou via fora das áreas.

Detalhes no [docs/08 §4.1.1](./08-escopo-base-historica-alagamentos.md).

**Uso ao vivo (PR 4A, 07/12/2026):** `locateLiveOccurrences` (`backend/src/services/segments/`) aplica o mesmo localizador às ocorrências do dia, com um índice só do ponto da cena (ponto salvo ou clique preparado, a mesma área). A ocorrência no trecho cai num `segmentId` (snap de 30 m, o mesmo da agregação histórica), que é o único trecho com mancha. Sem preparação (vias da consulta rápida), a ocorrência casa só pelo nome das vias a até o raio e vale como aproximada. A zona do CGE não filtra a proximidade; ela só aparece dentro da regra v3 do localizador. O resultado sai em `decision.flooding.locatedPoints`.

A comparação de bairro usa o `neighborhood` do `FloodingPoint`, tolerante a acentos, caixa e barras ("Sé" casa com "Sé / Centro"). Os bairros do ponto ficam no vocabulário do CGE:
- **próprio:** o da estação CGE mais próxima;
- **limítrofes:** os bairros do CGE com **≥ 3 ocorrências no trecho** na área do ponto em 5 anos (provisório, DEC-22), lidos do histórico localizado (`cge_occurrence_locations`, em cache de 10 min). O replay usa o snapshot versionado `point-cge-neighborhoods.json` (`npm run history:neighborhoods`);
- **clique sem histórico:** só o próprio.

O mínimo de 3 ocorrências filtra a maior parte dos bairros trocados pelo CGE (ex.: São Mateus no ponto da 23 de Maio).

### 2.3 Estados canônicos (contrato da API)

Nomes únicos para o motor, o payload de `/v1/player/scene` (R13/B-25), os feeds e o frontend:

| Campo | Valores |
| :--- | :--- |
| `segmentState` | `sem_risco`, `risco_moderado`, `risco_alto`, `provavel`, `confirmado_transitavel`, `confirmado_intransitavel` |
| `location` (ocorrências) | `trecho`, `aproximada` (`fora_do_piloto` só na base histórica e na aba técnica) |
| `evidenceOrigin` (selo e aba técnica) | `previsao`, `observacao`, `provavel`, `confirmado` (o `observacao_zona` previsto aqui não foi implementado: a observação na zona não tem ramo próprio no motor; corrigido no PR 5A) |

Os nomes antigos do docs/04 R4 (`presumido`, `confirmado-*`) ficam substituídos por estes.

**No payload desde o PR 4B (07/12/2026):** cada trecho de `/v1/player/scene` traz `segmentState` (o `provavel` entrou no PR 4C), `evidenceOrigin` e a **propensão** estática, separada do estado do momento: `propensity { chronic, floodDays5y, susceptibilityGrade }`. O `riskIntensity` continua só no confirmado (DEC-15).
- **Risco:** modelo de chuva forte **e** trecho suscetível (GeoSampa) ou crônico; grau **alto** com trecho crônico ou na mancha de 5 anos, senão **moderado** (§2.1). O estado não muda o nível da cena.
- **Confirmado:** a ocorrência ativa localizada no trecho que conta na cena (a mesma da mancha).
- **Provável (PR 4C, B-23):** trecho **crônico** (≥ 3 dias com alagamento em 5 anos) com observação local ativa (estável, fora de quarentena, leitura de até 15 min) na estação CGE a até 4 km do **ponto médio do trecho**. Trecho só suscetível nunca forma provável. Sem mancha (`riskIntensity = 0`, DEC-15) e com `evidenceOrigin: 'provavel'`. Os trechos prováveis do momento saem em `decision.flooding.probableSegments` (com distância, `withinRadius`, via alvo, dias em 5 anos e estação). A validade é a permanência da estação: o provável vale até 30 min depois que a intensidade efetiva cai abaixo de 15 mm/h, sem prazo próprio. Só em tempo real, com a rotina de evidências; o replay não tem estações.
- **Crônico:** os dias com alagamento em 5 anos vêm da mesma agregação do histórico (B-15), recalculada por cena com a posição guardada de cada ocorrência, até a véspera do dia da cena. Assim o ponto salvo e o clique preparado na mesma área têm o mesmo histórico. Nos 10 pontos preparados, o cálculo bate com o `segment_flood_history` (de 5 a 15 trechos crônicos por ponto). `chronic: null` significa sem registro ou fora da base (C11), nunca "não crônico confirmado".

---

## 3. Nível da Cena (DEC-11, decidida em 03/12/2026)

O backend mantém os **4 níveis** (`NORMAL`, `ATENCAO`, `ALERTA`, `CRITICO`).

| Situação no conjunto avaliado | Nível da cena |
| :--- | :--- |
| Nenhum modelo acima do limiar, nenhuma observação, nenhuma ocorrência | NORMAL |
| Só modelo (com ou sem trechos em risco) | ATENÇÃO |
| Só observação (local ou da zona), sem trecho suscetível e sem modelo | ATENÇÃO |
| Modelo + Estado de Atenção da zona (sem observação local) | ATENÇÃO (texto reforçado) |
| Ocorrência **localizada no trecho**, visível, mas fora do raio de proximidade | no mínimo **ATENÇÃO** |
| Ocorrência **aproximada** no bairro do ponto ou num limítrofe (revisão de 07/12/2026) | no mínimo **ATENÇÃO**, nunca mais |
| Modelo + **observação local** | ALERTA |
| Trecho **provável** na via alvo ou em vizinha próxima | ALERTA |
| Trecho **confirmado** na via alvo ou em vizinha próxima | ALERTA (transitável) / **CRÍTICO** (intransitável); as duas exigem localização no trecho |

**Vizinha próxima:** trecho dentro do **raio de proximidade** (menor que a área avaliada, a calibrar na DEC-22). Fora desse raio, um trecho visível é exibido com seu estado e só pode levar a cena a ATENÇÃO, para que nunca apareça uma mancha vermelha com o selo NORMAL.

**Regra das vizinhas:** trechos em **risco** (alvo ou vizinhas) **nunca elevam a cena acima de ATENÇÃO**; só **provável** e **confirmado** próximos elevam. Isso evita que, com mais vizinhas avaliadas, quase sempre exista algum trecho em risco e a peça viva em alerta.

**Implementação (PR 4B, 07/12/2026):** a tabela é a função pura `decideSceneLevel` (`backend/src/services/segments/decide-scene-level.ts`), usada pelo `EvaluateRiskService` na cena e nas regiões. Ela devolve o nível, a origem e o **motivo da cena** (`decision.sceneDriver`): `kind` (`ocorrencia`, `ocorrencia_fora_do_raio`, `ocorrencia_aproximada`, `chuva_intensa`, `chuva_agora`, `previsao`, `sem_risco`), a via citada, quantas outras vias, qualidade da localização, distância, bairro, início e grau. A via citada é a do tipo que decide a cena, pelo critério corredor alvo → mais próxima → mais dias com alagamento em 5 anos; as outras vias contam vias distintas, não trechos. Os textos leem o `sceneDriver` sem recalcular. Os sinais estabilizados de chuva saem em `decision.signals`. As métricas dos cenários ficaram idênticas. **No PR 4C**, o motivo ganhou o `kind` `provavel`: provável a até o raio leva a cena a ALERTA (no lugar da "chuva intensa" genérica); fora do raio não soma nada à ATENÇÃO da observação local. Com confirmado no mesmo nível ou acima, o confirmado manda no título e na via citada. A via citada do provável segue o mesmo critério (via alvo → mais próxima → mais dias em 5 anos).

---

## 4. Saída na Peça (texto, selo e visual)

Tabela reescrita em 03/12/2026 com os títulos, textos e tempos verbais do pacote de texto e legenda (DEC-14, B-24, B-28). Os três ramos marcados com **(etapa 4)** entram nos PRs 4B e 4C, com testes; o resto é a direção da etapa 5.

| Situação | Selo | Título e texto | Visual dos trechos (ver docs/04 §3.4.1) |
| :--- | :--- | :--- | :--- |
| NORMAL | NORMAL | Conteúdo do estado "sem risco" (DEC-09). Muda se a camada sutil dos crônicos entrar | Mapa limpo |
| ATENÇÃO por previsão | ATENÇÃO — previsão | "ATENÇÃO PARA CHUVA FORTE"; "Previsão de chuva forte nas próximas horas" (fala de chuva, no futuro; nunca "pode alagar" no título) | Risco em azul claro graduado nos trechos baixos suscetíveis ou crônicos (DEC-15); nunca vermelho |
| ATENÇÃO por observação ou Estado de Atenção | ATENÇÃO — chuva agora | "CHUVA FORTE AGORA"; "Chuva forte agora na região" / "CGE em estado de atenção na zona" | Igual à linha anterior |
| ATENÇÃO por ocorrência no trecho fora do raio, visível **(entregue no PR 4B)** | ATENÇÃO — alagamento próximo | "ALAGAMENTO A 1,2 KM"; "Alagamento na Av. X (CGE, desde 15:38)." e, com previsão, "Previsão de chuva forte nas próximas horas." | Vermelho no trecho da ocorrência; indicador de direção e distância, se fora do quadro (B-29) |
| ATENÇÃO por ocorrência aproximada no bairro **(entregue no PR 4B)** | ATENÇÃO — alagamento na região | "ALAGAMENTO REGISTRADO"; "Alagamento na Av. X, região de Pinheiros (CGE, desde 15:38).", nunca com distância; com previsão, acrescenta "Previsão de chuva forte nas próximas horas." | Sem mancha (não há posição); rótulo na via na etapa 5 |
| ALERTA por modelo + observação local | ALERTA — chuva intensa | "ALERTA DE CHUVA INTENSA"; "Chuva intensa agora na região" (sem citar via como alagada) | Risco em azul graduado; sem vermelho |
| ALERTA por provável **(entregue no PR 4C)** | ALERTA — provável | "CHUVA INTENSA AGORA"; "R. X costuma alagar: evite." ou "R. X e outras 2 vias costumam alagar: evite." (agora, nunca "nas próximas horas") | Na etapa 4, sem mancha (`riskIntensity = 0`, DEC-15); na etapa 5, azul ~95–97% com gota estática |
| ALERTA por confirmado transitável no trecho | ALERTA — confirmado | "ALAGAMENTO REGISTRADO"; "Alagamento na R. X (CGE, desde 15:38)." | Vermelho no trecho, com marcador |
| CRÍTICO | CRÍTICO — intransitável | "ALAGAMENTO INTRANSITÁVEL"; "R. X intransitável desde 15:38: use a Av. Y" | Vermelho mais largo, com marcador e ícone de bloqueio |

**Regras do texto (DEC-14, B-24):**
- cita no máximo **uma via** do tipo que decide a cena e soma "e outras N vias", contando vias, não trechos; a via citada segue corredor alvo → mais próxima → mais dias com alagamento em 5 anos;
- ordem de gravidade: confirmado intransitável → confirmado transitável → provável → risco alto → risco moderado; linha 2, opcional e só se couber, com o resumo coletivo pela cor ("Vias em azul costumam alagar com esta chuva");
- o azul fala de chuva (futuro no risco, agora no provável); o vermelho fala de alagamento agora, com a fonte (CGE) e o horário de início: diz **desde quando**, nunca **até quando**; "pode alagar agora" não é usado; "nas próximas horas" nunca aparece no provável nem no confirmado;
- vias em risco nunca são citadas pelo nome; o vermelho nunca divide o título com o azul; o texto não cresce com o número de manchas.

**Legenda (B-28):** duas entradas, o azul em degradê ("Pode alagar") e o vermelho ("Alagamento (CGE)"); só aparece quando há mancha e mostra só as cores presentes; o ícone de bloqueio só aparece com intransitável. A tela com a lista de vias a evitar fica fora do escopo.

O selo sempre informa a **origem** (`evidenceOrigin`), atendendo ao C8. Quando houver mais de uma origem, prevalece a mais forte (confirmado → provável → observação → previsão).

### 4.1 Visual por trecho, sem distinção de papel (decidido em 02/12/2026)

Dentro da visão do mapa, a via alvo e as vizinhas são analisadas e desenhadas pelos **mesmos critérios**:
- **tipo:** risco, provável ou confirmado;
- **grau:** moderado/alto no risco, transitável/intransitável no confirmado.

**A via alvo não tem destaque visual próprio** (nem cor, largura, contorno ou rótulo exclusivos). O único marcador do ponto é o pin "você está aqui". O papel alvo/vizinho (`role`, `isPrimaryCorridor`) só influencia:
- o **nível da cena** (DEC-11, §3);
- a **ordem das vias no texto** (B-24).

Consequência: dois pontos vizinhos que mostram o mesmo trecho desenham esse trecho igual, qualquer que seja a via alvo de cada um.

**A força da mancha vem do trecho, não da cena (decidido em 03/12/2026).** Vale para o vermelho já no PR 4A e para o azul na etapa 5:
- a chuva (previsão ou chuva medida) só liga ou desliga a mancha e define o tipo (risco ou provável);
- o grau vem do próprio trecho (crônico, GeoSampa, ocorrência);
- nem o nível da cena nem a força da chuva mudam o desenho do trecho.

**No PR 4A**, o `riskIntensity` do payload passou a ser fixo pelo grau da ocorrência (`CONFIRMED_RISK_INTENSITY`: transitável 0,7, intransitável 1), sem o antigo `SEVERITY_BASE` que somava o nível da cena: a mesma ocorrência tem o mesmo valor em ATENÇÃO, ALERTA ou CRÍTICO. **No PR 5B (B-27)**, o frontend deixou de aplicar o nível da cena: o desenho sai só do `segmentState` de cada trecho (azul em 3 degraus no trecho baixo, o provável no trecho inteiro, vermelho no confirmado), sem animação. Valores em [docs/04 §3.4.1](./04-escopo-alertas-vias-vizinhas.md).

---

## 5. Conjunto Avaliado (DEC-10, decidida em 30/11/2026)

- **Mínimo:** todos os trechos **visíveis na câmera fixa** do ponto, usando a **maior área entre 9:16 e 16:9**. Uma via que aparece na peça sem ter sido avaliada parece "sem risco", o que é um erro silencioso.
- **Margem de 500 m** além do quadro para ocorrências fora da tela, exibidas como indicador de direção e distância (R12). Elas levam a cena no máximo a ATENÇÃO (§3). Nos 7 pontos curados, os `bounds` da câmera têm cerca de 1,1 a 1,5 km de lado.
- **Medição na etapa 2 (01/12/2026):** o quadro **visível** é maior que os `bounds`, porque o `fitBounds` preenche a tela inteira. Em 16:9 um `bounds` quadrado de 1,5 km vira ~2,6 × 1,5 km, e em 9:16, ~1,5 × 2,6 km. A união dos dois formatos (a "maior área") tem de 2,2 a 3,4 km de lado nos 7 pontos, e a área avaliada (cada quadro + 500 m) alcança ~2 km do ponto. O serviço de preparação (B-32) reproduz o `fitBounds` do frontend (mesmo padding e bearing) em telas de referência de 1920 × 1080 e 1080 × 1920, e usa a união como área avaliada, sem o retângulo inteiro em volta. Resultado: de 1.600 a 2.500 trechos (500 a 680 vias com nome) por ponto curado.
- **Tipos de via:** todas as vias **com nome**, inclusive as residenciais, que alagam e são subnotificadas pelo CGE (C11). Ficam de fora só vias sem nome, de serviço e não carroçáveis.
- **Não confundir com o raio de proximidade** (DEC-22): o conjunto avaliado define o que é mostrado e avaliado; a "vizinha próxima", que pode levar a cena acima de ATENÇÃO, é um raio menor, ainda a calibrar.
- **Sentido da tela (prioridade baixa):** quando a exibidora informar a face/sentido (DEC-04), priorizar no texto as vias à frente do fluxo de quem vê a tela.

---

## 6. Estabilidade por Evidência

- A estabilidade (C7) é guardada **por evidência da cidade** (por estação, por ocorrência CGE, por célula de previsão), e não por ponto OOH.
- Consequência: **clique livre, ponto salvo e ponto importado** herdam o mesmo estado estável. A retomada após reinício depende só das evidências, não de cada ponto.
- **Coletor da temporada (B-43):** guarda os dados brutos (leituras das estações, página de alagamentos do CGE, cópias do SIGRC). É urgente e independe do desenho do motor.
- **Rotina de evidências da cidade (B-47):** dentro do backend, lê a cada ciclo as estações (base da intensidade recente, já que o `recentDeltaMm` só existe com leituras anteriores da mesma estação), as ocorrências e as previsões, aplica a quarentena de leituras implausíveis e guarda o estado estável de cada evidência (B-06).
- O monitoramento por ponto (B-39) só **consome** esse resultado, para a **linha do tempo** e o **relatório de campanha**.
- **Entregue no PR 4E (07/12/2026, B-47, B-06 e B-48):**
  - **Estado gravado:** a cada ciclo, o estado das estações e a estabilidade de cada evidência vão para o armazenamento numa transação (migração v10), e o ciclo fica registrado.
  - **Retomada conservadora:** no reinício, o estado volta só se tiver até 1 ciclo (5 min). Mais velho, é descartado e as evidências precisam ser confirmadas de novo (a previsão leva de novo até 10 min). A lacuna entre o último ciclo e o reinício fica registrada (`gap_minutes`).
  - **CEMADEN na observação local:** os postos do CEMADEN entram como estações, lidos do que o coletor gravou (sem nova chamada ao CEMADEN). Medição ausente vale como sem chuva, porque o posto só manda a cada 10 min quando chove. A observação local passa a ser a da estação mais próxima com leitura recente das duas redes, e a cobertura mostra `cemadenWithinRadius`.
  - Métricas dos cenários idênticas (o replay não usa a rotina).
- **Entregue no PR 4F (07/12/2026, B-39):** o monitoramento dos pontos salvos roda depois de cada ciclo da rotina e avalia cada ponto pela mesma cena do Player, sem estado próprio de estabilidade. Grava só as mudanças de nível ou de origem, o resumo diário e cada execução (migração v11), e a linha do tempo mostra as lacunas sem monitoramento ([docs/09 §5.5](./09-escopo-cadastro-pontos-ooh.md)). Métricas idênticas.

---

## 7. Um Motor, Várias Saídas

- Player, feeds `/v1/alerts` e `/feed.xml` e regiões usam **o mesmo motor por trecho**; a diferença é só o formato de saída (DEC-08 decide se os feeds listam vizinhas).
- O `simulate=` passa a ter **cenários por trecho** (ex.: provável na vizinha, confirmado intransitável no alvo).
- **Indicador de cobertura/confiança por ponto**, na aba técnica, quando o "provável" opera com menos dados:
  - ponto fora da área do piloto (base histórica e pontos crônicos ainda não cobertos);
  - **nenhuma estação dentro do raio máximo**: o "provável" nunca acontece no ponto, e a cena só chega a ALERTA por ocorrência confirmada.
- **Entregue no PR 4D (07/12/2026, B-45):**
  - **Regiões:** a ocorrência no bairro da região é **aproximada**, com teto ATENÇÃO, pela mesma regra da cena (sem exceção no código). As regiões deixam de chegar a ALERTA ou CRÍTICO por ocorrência e ficam descontinuadas (DEC-25); a remoção vai no B-51.
  - **`by-coordinates`:** a coordenada a até 30 m de um ponto preparado usa os trechos, os bairros e o histórico dele, com o mesmo nível e a mesma origem do Player. Sem ponto preparado, só modelo e observação local.
  - **`simulate=` por trecho:** `probable-target`, `probable-neighbor`, `confirmed-impassable-target` e `confirmed-neighbor-outside-radius`, num trecho real da cena e pela mesma matriz. O provável simulado só nasce em trecho crônico, como o real.
  - **Cobertura:** `coverage: { prepared, pilotHistory, stationWithinRadius }` em toda decisão, mostrado na aba Técnico. No banco real, a Roberto Marinho tem `stationWithinRadius: false`: só chega a ALERTA por ocorrência confirmada.
  - Métricas dos cenários idênticas (3/3/0, 0 falsos alarmes, 3 episódios, 4,3%).

---

## 8. Métricas dos Cenários de Referência (B-35)

- **Acerto:** alerta (ALERTA ou CRÍTICO) emitido até **X h antes** de uma ocorrência dentro de um raio **Y** do trecho (valores a calibrar).
- **Falso alarme:** ALERTA ou CRÍTICO sem ocorrência no raio Y em até Z h.
- **Alerta perdido:** ocorrência no raio Y sem ALERTA prévio.
- **Antecedência:** tempo entre o primeiro ALERTA e o registro da ocorrência.
- **Cansaço de alerta:** % do tempo em ATENÇÃO ou acima, por ponto. Capta a "peça que vive em atenção", risco típico do verão.
- **Falso alarme só onde o CGE monitora:** por causa da subnotificação, ausência de ocorrência em trecho não monitorado não conta como falso alarme.
- Regra de regressão: falso alarme, alerta perdido e cansaço de alerta não pioram entre etapas.

### 8.1 Implementação provisória (etapa 0, 30/11/2026)

> **Distância do pin à borda do quadro (PR 5A, 16/12/2026, insumo da DEC-22 / B-42):** medida nos 10 pontos preparados, a partir do quadro fixo da câmera (`computeCameraFrame`, o mesmo que gera os `frameRings`), só leitura do banco. O raio de 300 m **não muda** na etapa 5.
>
> | Ponto | 16:9 (larg. × alt.) | menor distância 16:9 | 9:16 (larg. × alt.) | menor distância 9:16 |
> | :--- | :--- | ---: | :--- | ---: |
> | av-roberto-marinho | 3374 × 1898 m | 899 m | 1808 × 3215 m | 900 m |
> | marginal-pinheiros | 3378 × 1900 m | 875 m | 1537 × 2733 m | 606 m |
> | av-washington-luis-congonhas | 3303 × 1858 m | 895 m | 1743 × 3098 m | 864 m |
> | av-23-de-maio-jaceguai | 2909 × 1637 m | 798 m | 1390 × 2471 m | 628 m |
> | marginal-tiete-lapa | 2202 × 1239 m | 402 m | 1684 × 2994 m | 823 m |
> | av-do-estado | 3301 × 1857 m | 884 m | 1445 × 2569 m | 674 m |
> | av-radial-leste | 3124 × 1757 m | 851 m | 1666 × 2962 m | 825 m |
> | rua-hassib-mofarrej-c3a91d | 2915 × 1640 m | 792 m | 1570 × 2791 m | 785 m |
> | rua-padre-adelino-c01aa3 | 2915 × 1640 m | 792 m | 1570 × 2791 m | 785 m |
> | avenida-alvaro-ramos-2b8050 | 2915 × 1640 m | 792 m | 1570 × 2791 m | 785 m |
>
> O pin coincide com o centro da câmera em todos os pontos. A menor distância vai de **402 m** (Marginal Tietê, 16:9, borda de cima) a 900 m. Ou seja, o círculo de 300 m cabe inteiro no quadro dos dois formatos, e de 90% a 97% da área visível fica fora do raio (o círculo tem 0,28 km², contra 2,7 a 6,4 km² de quadro), onde uma ocorrência só garante ATENÇÃO. Os três pontos criados pelo clique têm o mesmo tamanho de quadro.


O B-35 está implementado em `backend/src/scenarios/`, conforme [`backend/docs/architecture.md` §3.3](../backend/docs/architecture.md).

**Valores provisórios** (em `provisional-thresholds.ts`, parte da DEC-22):

| Parâmetro | Valor provisório |
| :--- | :--- |
| Passo do replay | 15 min, ao longo do dia inteiro |
| Alerta | ALERTA ou CRÍTICO |
| Cansaço | ATENÇÃO ou acima |
| **X** (antecedência máxima de um acerto) | 2 h |
| **Z** (janela do falso alarme) | 3 h após o início do episódio de alerta; vale se houver ocorrência próxima ativa nesse intervalo |
| Tolerância de registro | 15 min: um alerta até 15 min depois do início oficial ainda é acerto, com antecedência negativa |
| **Y** (proximidade) | Até o B-14 posicionar as ocorrências, vale a ocorrência do CGE cuja via casa com uma via curada da cena (alvo ou vizinha) ou com um apelido do ponto, **na mesma zona do CGE**. Sem a exigência de zona, uma via longa como a Av. das Nações Unidas contaria ocorrências a quilômetros do ponto. **Desde a etapa 2:** corredor alvo, vias com trecho a até 300 m ou apelido, na mesma zona (ver "Etapa 2" abaixo). **Desde a etapa 4 (PR 4A):** ocorrência localizada no trecho a até 300 m ("Y por posição", `ocorrencia-no-trecho-a-300m`); o Y por nome fica só informativo (ver "Etapa 4 — 4A" abaixo) |
| "Só onde o CGE monitora" | Os 7 pontos curados contam como monitorados |

**Cenários:** 8 dias reais de dez/2025 a mar/2026, escolhidos por varredura do CGE e da chuva do Open-Meteo na Sé:
- 4 com alagamento nas vias dos pontos: 07/01, 13/01, 17/01 e 27/01/2026;
- 2 de chuva sem ocorrência nessas vias: 03/02 e 10/02/2026;
- 2 secos: 01/03 e 16/03/2026.

A categoria "seco com aviso INMET" fica para quando houver avisos coletados, porque o replay não usa o INMET.

**Baseline do motor atual:**

| Métrica | Valor |
| :--- | ---: |
| Ocorrências próximas | 9 |
| Acertos | 9 |
| Alertas perdidos | 0 |
| Episódios de alerta | 33 |
| Falsos alarmes | **24 (73% dos episódios)** |
| Cansaço de alerta | 10% do tempo em ATENÇÃO ou acima (até 33% num ponto, em dia de chuva) |

Os falsos alarmes se concentram em dias de chuva, inclusive nos dias de "chuva sem ocorrência". É o problema que a etapa 1 ataca.

**Limitações conhecidas:**
- **O replay é otimista.** O motor vê a ocorrência desde o **início oficial** da janela do CGE, e não desde o momento em que o CGE a registrou. Até o V-01 medir esse atraso, a antecedência e os acertos são superestimados.
- **Com o motor atual, a antecedência tende a 0 ou fica negativa.** Ele só chega a ALERTA quando vê a ocorrência. As antecedências positivas da baseline vêm de alertas por previsão que coincidiram com a ocorrência.
- **Entradas ausentes no replay:** INMET, estações e GeoSampa. As estações dependem do histórico que o coletor (B-43) passou a construir. O GeoSampa ainda não entra no nível da cena e volta com o B-21.

**Etapa 1 — antes e depois (30/11/2026).** Antialarmismo no motor atual (B-02 a B-07, B-46, B-47 v1, B-06 v1), medido com `npm run scenarios:report` e baseline regravada com `--update-baseline`:

| Métrica | Antes (etapa 0) | Depois (etapa 1) |
| :--- | ---: | ---: |
| Ocorrências próximas | 9 | 9 |
| Acertos | 9 | 9 |
| Alertas perdidos | 0 | 0 |
| Episódios de alerta | 33 | 8 |
| Falsos alarmes | 24 (73%) | **0** |
| Cansaço de alerta | 10% (até 33% num ponto) | **4,2%** (até 20,8% num ponto, em 03/02) |
| Antecedência dos acertos | até 96 min (alertas por previsão que coincidiram) | de −13 a +11 min |

O que explica a mudança:
- **Previsão sozinha deixou de chegar a ALERTA** (B-05). Isso derrubou os episódios por previsão e **também as antecedências positivas** da baseline, que vinham de alertas por previsão que coincidiram com a ocorrência. Antecedência real só virá com a observação local (estações, ausentes do replay) e com o provável (B-23).
- **Ocorrência só eleva quando é próxima.** Até o B-19, "próxima" é a ocorrência do CGE na mesma zona cuja via casa com uma via da cena ou um apelido do ponto (ou, nos feeds de região, cujo bairro casa com a região). Ocorrências em outras vias da zona ficam só na aba técnica. Decisão de 30/11/2026, junto com: "Perigo Potencial" do INMET só reforça o texto; intransitável casado pelo nome da via continua CRÍTICO até o teto por localização do B-44.
- **Atenção à leitura do falso alarme:** essa regra de proximidade **é a mesma** do Y provisório das métricas (seção acima). O falso alarme por ocorrência cai a zero **por construção**: o replay mede a coerência entre motor e métrica, não a qualidade da proximidade. A validação real vem com o V-01 (atraso do CGE), com a posição das ocorrências (B-14) e com a calibração (B-42).
- **Estabilidade (B-06 v1) quase não muda o replay:** sem ela o cansaço seria 4,3%. Sensibilidade da previsão (confirmação/permanência): 0/0 min → 4,3%; 0/30 → 4,6%; 10/0 → 3,9%; **10/30 → 4,2% (adotado)**; 20/30 → 3,8%. A permanência de 30 min fica por causa da oscilação em tempo real (C7), que o replay de 15 min mal capta.
- **O replay ainda não mede B-02, B-03 nem B-46/B-47**, porque não tem INMET nem estações. Esses itens têm testes unitários e entram na medição quando o coletor tiver dias de chuva com avisos e leituras.

**Etapa 2 — trechos e proximidade (01/12/2026).** Os pontos passam a ter os trechos do conjunto avaliado (B-12, B-32), com papel (alvo ou vizinho) e distância até o ponto. Isso muda a regra provisória de proximidade, que antes casava a ocorrência com as **2 a 5 vias curadas** de cada ponto:
- **Nova regra (motor e Y das métricas, a mesma função `collectProximityStreetNames`):** a ocorrência do CGE é próxima quando casa pelo nome com o **corredor alvo**, com uma via que tem **algum trecho a até R** do ponto ou com um apelido do ponto, **na mesma zona do CGE**. Na peça, a mancha de água acende só nos trechos a até 300 m do ponto, seja da via alvo ou vizinha. Sem a posição da ocorrência (B-14), pintar a via alvo até a borda do quadro faria dois pontos vizinhos mostrarem manchas diferentes para a mesma ocorrência (D11). Ajuste de 01/12/2026, depois de conferir o ponto da Radial Leste e cliques ao lado dele; não muda o nível da cena nem os cenários.
- **Calibração de R** (`npm run scenarios:calibrate-proximity`, motor e Y juntos):

| R | Ocorrências | Acertos | Perdidos | Falsos alarmes | Episódios | Passos em ATENÇÃO+ | Cansaço |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 m (só o alvo) | 7 | 7 | 0 | 0 | 7 | 213 | 4,0% |
| 150 m | 9 | 9 | 0 | 0 | 9 | 227 | 4,2% (27/01: 16 → 20) |
| **300 m (adotado)** | **10** | **10** | **0** | **0** | **9** | **231** | **4,3%** |
| 500 e 750 m | 10 | 10 | 0 | 0 | 9 | 231 | 4,3% |

- **Por que 300 m, e não o menor raio que não piora nada (0 m):** com 0 m, duas ocorrências reais da baseline deixam de ser próximas (Av. Santo Amaro, no ponto da Roberto Marinho, e R. Melo Freire, na Radial Leste). As métricas não pioram só porque o Y encolhe junto com o motor (coerência por construção, ver a etapa 1). Com 150 m a R. Melo Freire também sai. **300 m é o menor raio que mantém as 9 ocorrências da baseline.** Ele acrescenta a R. Pres. Batista Pereira (rua residencial a menos de 150 m do ponto da Av. do Estado, 27/01), com acerto. Essa ocorrência é a origem dos 4 passos a mais em ATENÇÃO+ (227 → 231, 4,2% → 4,3%): **alerta correto para uma ocorrência real**, não falso alarme. Decisão de 01/12/2026; baseline regravada com `--update-baseline`.
- **Antes e depois:** ocorrências 9 → 10, acertos 9 → 10, perdidos 0 → 0, falsos alarmes 0 → 0, episódios 8 → 9, cansaço 4,2% → 4,3%.
- **O grau GeoSampa não entra no nível da cena:** o replay usa a suscetibilidade guardada nos pontos (revisão 2), e um teste garante que o nível é o mesmo com e sem manchas (C4).
- **Limite conhecido:** a distância é a do **trecho de via** até o ponto, não a da ocorrência (o CGE não traz coordenadas). Uma via longa com trecho a menos de 300 m continua casando ocorrências em outros pontos dela, contidas pela exigência da mesma zona. O B-14 (ocorrência posicionada no trecho) resolve isso.

**Etapa 3 — Y por posição, informativo (02/12/2026).** Com o B-14, o `scenarios:report` mede as mesmas cenas também com o "Y por posição": ocorrência localizada no trecho (DEC-19) a até 300 m do ponto (`findPositionedNearbyOccurrences`).

| | Ocorrências | Acertos | Perdidos | Episódios | Falsos alarmes | Cansaço |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| Y atual (nome, 300 m, mesma zona) — **régua da regressão** | 10 | 10 | 0 | 9 | 0 | 4,3% |
| Y por posição (trecho a ≤ 300 m) — informativo | 3 | 3 | 0 | 9 | 6 | 4,3% |

- Só 3 das 10 ocorrências da baseline estão a ≤ 300 m do ponto: Av. do Estado × R. Pres. Batista Pereira (a 12 m, duas vezes) e a Ponte do Piqueri (167 m).
- As demais ficam a 1,1–1,8 km (Radial × R. Silva Jardim, Av. Santo Amaro × R. dos Brasões, R. Melo Freire × R. Apucarana) ou fora da área do ponto.
- Os 6 falsos alarmes são o D4 que o motor por nome ainda comete. A régua muda; o motor, não.
- **Decisão de 02/12/2026:** a régua da regressão e a baseline continuam no Y atual, e o Y por posição é só informativo. Ele vira régua na etapa 4, junto com o motor por trecho (B-18/B-20/B-44), para não gravar uma baseline "pior" causada só pela troca da régua. A etapa 4 deve zerar esses falsos alarmes.

**Etapa 3 — peso histórico calculado (B-17, 02/12/2026).**
- **O que mudou:** o `historicalRiskWeight` manual das regiões (0,70 a 0,90) deu lugar ao peso calculado pela base histórica:
  - ponto preparado: dias-trecho em 5 anos a até 300 m do ponto;
  - região: dias com ocorrência do CGE no bairro, em relação à região com mais dias;
  - fórmula `0,75 + 0,25 × min(1, dias/K)`, com piso de 0,75 (C11).
- **Efeito no motor:** o peso só desloca o `riskScore` dentro da faixa do nível (`evaluate-risk-service.ts`). Muda o texto "Nível X (score/100)", o `<ooh:riskScore>` do RSS e a ordem da visão da cidade, **nunca o nível**.
- **Cenários:** as métricas usam só o nível, e a baseline não muda (10/10, 0 perdidos, 0 falsos alarmes, 4,3%). O replay usa as regiões em memória, que ficam na base de 0,75.
- **Valores com os 5 anos (localizador v3):**
  - **Pontos:**
    - Av. do Estado: 1,00 (44 dias-trecho a ≤ 300 m);
    - Roberto Marinho: 1,00 (12);
    - Marginal Tietê: 0,975 (9);
    - Marginal Pinheiros: 0,80 (2);
    - 23 de Maio, Radial Leste e Washington Luís: 0,75 (nenhum registro a ≤ 300 m; os trechos crônicos dessas áreas ficam a mais de 300 m, o mesmo retrato do "Y por posição").
  - Com o v2, que exigia a zona do CGE, eram 1,00 (26), 0,875 (5) e 0,825 (3) ([docs/08 §4.1.2](./08-escopo-base-historica-alagamentos.md)).
  - **Regiões:**
    - Sé/Centro: 1,00 (197 dias);
    - Lapa, Santo Amaro, Pinheiros, Itaquera, Butantã, Mooca, Penha, Santana e Vila Mariana: de 0,87 a 0,92;
    - Vila Prudente e Ipiranga: ~0,81.

**Etapa 4 — 4A: ocorrências ao vivo posicionadas e régua por posição (B-18, B-19, 07/12/2026).**
- **O que mudou no motor:**
  - as ocorrências do dia são localizadas nos trechos da cena (seção 2.2) e recebem o teto por localização (DEC-11);
  - a zona do CGE deixou de filtrar a proximidade;
  - a mancha acende só no trecho da ocorrência que conta na cena (as só técnicas não pintam), com força fixa pelo grau (seção 4.1);
  - as regiões seguem pelo bairro da região até o B-45 (PR 4D).
- **Troca de régua no mesmo PR:** o Y por posição virou a régua, e a baseline foi regravada. Trocar o motor sem trocar a régua mostraria 7 "perdidos", que são as próprias ocorrências do D4; trocar a régua sem o motor gravaria 6 falsos alarmes.
- **Antes e depois, na régua por posição:**

  | Motor | Ocorrências | Acertos | Perdidos | Episódios | Falsos alarmes | Cansaço |
  | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
  | Por nome (até a etapa 3) | 3 | 3 | 0 | 9 | 6 | 231 passos (4,3%) |
  | Por posição (4A) | 3 | 3 | 0 | 3 | **0** | 229 passos (4,3%) |

  - O Y por nome, agora informativo, mostra 10 ocorrências, 3 acertos e 7 "perdidos": são as ocorrências a 1,1–1,9 km ou fora da área, que pela DEC-11 não elevam a cena.
  - Por dia, o cansaço subiu em 13/01 (25 → 30 passos) e caiu em 27/01 (20 → 13). Em 13/01, os confirmados visíveis fora do raio (Radial × R. Silva Jardim, Salim Farah Maluf × R. Ulisses Cruz, Glicério × Teixeira Leite) passaram a dar ATENÇÃO pela DEC-11, no lugar do ALERTA/CRÍTICO por nome.
- **Revisão da DEC-11 (07/12/2026):** a aproximada no bairro do ponto ou num limítrofe ficou com teto ATENÇÃO. Com o teto ALERTA da proposta, o replay tinha 3 falsos alarmes (TN Max Feffer, R. Jorge Duprat, TN S. João Paulo II e Pça. da Bandeira, todos com "ALTURA DO N. 1"). Só aba técnica daria 218 passos de cansaço, mas tiraria da peça um alagamento real na região.
- **Visível:** fora do raio, o confirmado só garante ATENÇÃO se o trecho estiver no quadro (ou no corredor alvo). Sem essa exigência, uma ocorrência a 2 km na R. Bresser levava dois pontos a ATENÇÃO num dia de chuva sem ocorrência próxima (03/02: 68 → 100 passos).
- **Banco real (13/01, 20:30):** Radial Leste em ATENÇÃO com 2 confirmados visíveis a ~1 km e 2 fora do quadro na aba técnica; 23 de Maio em ATENÇÃO (Glicério a 883 m); cerca de 350 ms por cena com o índice em cache.

**Etapa 4 — 4C: provável e validade (B-23, B-44, 07/12/2026).**
- **Provável** (seção 2.3): trecho crônico + observação local ativa na estação do trecho; a até o raio, ALERTA com o texto "CHUVA INTENSA AGORA" (seção 4). Validade = permanência da estação (30 min), travada por teste.
- **Confirmado** (seção 2.2): prazo de 6 h e rebaixamento de um nível com a estação sem chuva há 60 min. A rotina de evidências passou a guardar, por estação, a última leitura com chuva (≥ 1 mm/h).
- **Métricas:** idênticas (3/3/0, 0 falsos alarmes, 3 episódios, 4,3%). O replay não tem estações (sem provável e sem rebaixamento), e nenhuma ocorrência dos cenários passa de 6 h no momento avaliado.
- **Banco real:** trechos crônicos a até 300 m, candidatos ao provável: Av. do Estado 2 (R. Pres. Batista Pereira e a própria avenida), Roberto Marinho 1 (Vd. Eng. Antonio Moliterno), Marginal Tietê 1; Marginal Pinheiros, Washington Luís, 23 de Maio e Radial Leste nenhum (só ALERTA por confirmado, como previsto nos riscos da etapa). Sem chuva no dia da verificação, nenhum provável ao vivo; os replays de 07/01, 13/01 e 27/01 ficaram com os mesmos níveis do 4B.

**Valores provisórios da etapa 1** (parte da DEC-22; em `backend/src/services/evidence/provisional-evidence-thresholds.ts` e `evaluate-risk-service.ts`):

| Parâmetro | Valor provisório |
| :--- | :--- |
| Modelo "chuva forte nas próximas horas" | chance nas próximas 2 h ≥ 60% e pico ≥ 5 mm/h (antigo limiar da ATENÇÃO) |
| INMET como modelo | vigente, de chuva e grau "Perigo" ou acima |
| Intensidade recente | delta do acumulado na janela de ~15 min, em mm/h, com zeramento tratado |
| Decaimento | meia-vida de 15 min |
| "Chuva forte" observada | intensidade efetiva ≥ 15 mm/h |
| Raio máximo da estação | 4 km (a estação mais próxima até 12 km segue só para nome e zona) |
| Quarentena | no primeiro ciclo forte: salto > 25 mm num ciclo ou todas as vizinhas até 10 km abaixo de 1/4 do valor; liberada por chuva do ciclo seguinte ≥ metade do limiar ou por vizinha |
| Leitura velha | mais de 3 ciclos (15 min) não vale como observação |
| Estabilidade (confirmação / permanência) | previsão 10 / 30 min; INMET 0 / 30 min; estação 10 / 30 min; ocorrências fora do tracker na v1 (o CGE já atrasa o encerramento) |
| Validade do provável (PR 4C) | a permanência da estação: 30 min depois que a intensidade efetiva cai abaixo de 15 mm/h |
| Prazo do confirmado (PR 4C) | 6 h desde o início do CGE, depois teto ATENÇÃO |
| Rebaixamento do confirmado (PR 4C) | um nível, com a ocorrência há mais de 2 h e a estação sem chuva (< 1 mm/h) há 60 min |
| Ciclo da rotina de evidências | 5 min (`EVIDENCE_ROUTINE_INTERVAL_SECONDS`) |
| Monitoramento dos pontos (PR 4F) | 5 min (`MONITORING_INTERVAL_SECONDS`), depois do ciclo da rotina; lacuna com mais de 2 intervalos sem execução |

---

## 9. Decisões em Aberto

| Tema | Pergunta |
| :--- | :--- |
| Limiares | Intensidade recente (mm em N min) que define "chuva intensa" por estação; limiar do modelo para "chuva forte". **Caminho de calibração da chuva que define o provável: a V-11** (janelas de 15 a 120 min antes de cada ocorrência, chuva antecedente e pontos de rio, com as leituras do coletor; o cadastro no CEMADEN, DEC-24, daria 5 anos). **Desde 08/12/2026:** fontes abertas para os 5 anos já registrados (INMET horário, planilhas diárias do CGE, Open-Meteo histórico, IMERG) e o B-54, que guarda a chuva antes de cada alagamento histórico e leva o limiar por ponto ao motor. Hoje o limiar é único para todos os trechos |
| Validades | Prazo de expiração do provável e prazo máximo do confirmado sem encerramento. **Provisório (03/12/2026):** provável 30 min após a intensidade cair abaixo de 15 mm/h; confirmado com prazo máximo de 6 h e rebaixamento de um nível após 2 h com a estação sem chuva (< 1 mm/h) há 60 min |
| Bairros limítrofes | Mínimo de ocorrências no trecho para um bairro do CGE contar como limítrofe. **Provisório: 3 em 5 anos** (etapa 4, seção 2.2) |
| Raio máximo da estação | Distância máxima entre estação e trecho para a observação valer como local |
| Raio de proximidade | Distância que define "vizinha próxima" (eleva a cena acima de ATENÇÃO). **Provisório: 300 m** (etapa 2, seção 8.1) |
| Quarentena | Diferença em relação às estações vizinhas e salto entre leituras que caracterizam leitura implausível |
| Métricas | Valores de X, Y e Z das métricas de acerto |

Todos fazem parte da DEC-22 no [docs/10](./10-roadmap-e-backlog.md). O raio de proximidade tem valor provisório de **300 m** desde a etapa 2 (seção 8.1). Os valores provisórios das métricas (X, Y e Z) estão na seção 8.1. Qualquer mudança neles exige regravar a baseline dos cenários (`npm run scenarios:report -- --update-baseline`) e registrar o motivo aqui.

---

## 10. Critérios de Aceite (Propostos)

- [x] Nenhuma combinação só de modelos, dados estáticos e Estado de Atenção da zona eleva a cena acima de ATENÇÃO (etapa 1; o Estado de Atenção da zona ainda não é lido).
- [x] Observação de estação fora do raio máximo não forma "provável" (PR 4C, testado).
- [x] Leitura implausível de uma estação isolada não forma "provável" antes de ser confirmada (PR 4C: leitura em quarentena ou ainda não estável não forma provável, testado).
- [x] Ocorrência com localização aproximada em outro bairro não eleva a cena e não aparece na peça; no mesmo bairro ou em bairro limítrofe, não passa de ATENÇÃO e o texto não cita distância (PR 4A e 4B).
- [x] CRÍTICO só ocorre com ocorrência intransitável localizada no trecho (PR 4A).
- [x] Uma ocorrência confirmada visível no mapa nunca aparece com o selo NORMAL (PR 4A: nível ATENÇÃO; PR 4B: texto de alagamento, não de previsão).
- [x] No nível ATENÇÃO, e no ALERTA por modelo + observação, a peça não desenha mancha de água (etapa 1, B-07).
- [x] O provável expira sem renovação da observação; o confirmado tem prazo máximo (PR 4C: permanência de 30 min da estação; confirmado com 6 h e rebaixamento, testados).
- [x] A chuva observada usa intensidade recente, não o acumulado do período (etapa 1, B-46).
- [ ] Ausência de histórico nunca reduz o peso de um trecho; o grau do risco segue a seção 2.1. (Etapa 3: o peso calculado nunca fica abaixo da base de 0,75. PR 4B: grau alto por cronicidade no estado do trecho, e falta de registro fica `chronic: null`.)
- [x] Todo trecho visível na câmera fixa é avaliado (etapa 2, B-12/B-32: união dos quadros 16:9 e 9:16 + 500 m).
- [x] Trechos em risco nunca elevam a cena acima de ATENÇÃO (etapa 1: a suscetibilidade ainda não entra no nível).
- [x] Clique livre e ponto salvo no mesmo local, no mesmo instante, mostram o mesmo estado (PR 4A: ocorrências; PR 4B: histórico do trecho pela posição guardada, testado).
- [ ] O payload, os feeds e o frontend usam os estados canônicos da seção 2.3. (PR 4B: no payload da cena; PR 4C: com o provável, inclusive no `evidenceOrigin` do JSON e do `<ooh:evidenceOrigin>`; feeds por trecho no 4D; frontend no B-27.)
- [ ] Cada situação da seção 4 tem selo, texto e visual definidos.
- [x] Os pontos salvos são monitorados continuamente, com linha do tempo que mostra as mudanças e os períodos sem monitoramento, sem estados inventados (PR 4F, B-39, testado e conferido no banco real).
- [ ] A via alvo e as vizinhas são desenhadas pelos mesmos critérios de tipo e grau, sem destaque visual próprio para a via alvo; o único marcador do ponto é o pin "você está aqui" (§4.1).
