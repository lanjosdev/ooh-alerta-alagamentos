# 07 — Avaliação: Papel do GeoSampa (Suscetibilidade) na Inteligência de Risco

> **Status:** Avaliação — diagnóstico e papel proposto. A semântica das manchas (V-02) e o truncamento das consultas (V-08) foram validados em 30/11/2026 (seção 4.1).
> **Relacionados:** [04 — Vias Vizinhas](./04-escopo-alertas-vias-vizinhas.md) · [05 — Fontes em Tempo Real](./05-avaliacao-fontes-tempo-real.md) · [06 — Horizonte e Antialarmismo](./06-criterios-horizonte-e-antialarmismo.md)

O GeoSampa é **a principal fonte gratuita para responder "onde alaga"**, que é exatamente o que o foco nas vias vizinhas precisa. Hoje ele é tratado como um detalhe da mancha: ao mesmo tempo **subaproveitado** (não pesa na inteligência de risco) e **mal usado** (vira gatilho de mancha sem evidência).

---

## 1. O que o GeoSampa é e como é usado hoje

- **Natureza do dado:** camada **estática** de suscetibilidade, com polígonos de mancha de inundação ou área inundável da Prefeitura de São Paulo. Ela diz **onde** costuma alagar, mas não **quando**.
- **Coleta:** `GeoSampaWfsProvider` (`backend/src/providers/geosampa/geosampa-wfs-provider.ts`) consulta o WFS 2.0.0 ao vivo, com camada principal `geoportal:mancha_inundacao_25` e fallback `geoportal:area_inundavel`. A consulta usa um bbox de `500 m` ao redor do alvo, limite de `500` polígonos (`count`), timeout de `5 s` e cache TTL (`CACHE_TTL_GEOSAMPA_SECONDS`). Só roda na Capital; fora dela fica `skipped`.
- **Onde entra:** só em `matchRoadRisk` (`backend/src/services/player/match-road-risk.ts`), na cena do Player. Cada via OSM é testada com buffer de `20 m` contra os polígonos, e o resultado é binário (`inGeoSampaZone`). Esse valor tem dois efeitos:
  1. **Habilita a mancha em vias vizinhas.** Fora a via alvo, uma via só recebe mancha com ocorrência CGE ou estando em área GeoSampa.
  2. **Soma `+0,15` ao `riskIntensity`** (mancha um pouco mais larga e opaca).
- **Onde não entra:**
  - **Severidade:** `EvaluateRiskService` não recebe GeoSampa. O peso histórico (`historicalRiskWeight`) é um valor fixo por região, digitado à mão (`0,75`–`0,9` em `in-memory-region-repository.ts`), e só afeta o `riskScore`, não o nível.
  - **Editorial:** aparece apenas como crédito no selo de fontes (`build-player-editorial.ts`).
  - **`/v1/alerts` e `/feed.xml`:** não usam GeoSampa.
  - **Mapa:** os polígonos não são desenhados. A aba Técnico mostra só `geoSampaZonesCount`.

---

## 2. Deficiências

### 2.1 Subaproveitado

| # | Deficiência | Onde |
| :--- | :--- | :--- |
| G1 | **Não influencia a decisão de severidade.** A mesma previsão gera o mesmo nível dentro de uma mancha de inundação ou em terreno alto. Deveria ser o principal modulador entre "chuva na região" e "risco de alagamento nesta via". | `evaluate-risk-service.ts`, `get-location-alert-service.ts` |
| G2 | **Só há resposta binária.** Não importa a proporção da via dentro da mancha, a área afetada nem a distância até o ponto OOH. Não existe ranking de vizinhas por suscetibilidade. | `match-road-risk.ts` (`isRoadInGeoSampaZone`) |
| G3 | **A via inteira é pintada.** A mancha cobre todo o segmento OSM, e não só o trecho que cruza o polígono. O GeoSampa é o dado que permitiria **recortar o trecho baixo** (resolve D11 do docs/04). | `match-road-risk.ts`, `FloodGenerativeMap.tsx` |
| G4 | **Os pontos curados não são determinísticos nesse aspecto.** As vias curadas vêm de snapshot local, mas o GeoSampa é consultado ao vivo. Se o WFS falhar ou passar de `5 s`, as vizinhas perdem a mancha **silenciosamente** (fonte `error`, zonas vazias). | `get-player-scene-service.ts` (`fetchGeoSampaZones`) |
| G5 | **Área curta e truncamento confirmado (V-08).** O bbox tem ~`500 m` e o limite é de `500` polígonos. Como a camada é uma grade de células de dezenas de m², o limite corta a resposta justamente nos pontos de maior risco: 4 dos 7 pontos curados passam de 500 células na mancha de 25 anos (seção 4.1). | `geosampa-wfs-provider.ts` |
| G6 | **O peso histórico é manual.** O `historicalRiskWeight` poderia ser derivado do GeoSampa e do histórico CGE, em vez de definido à mão por região. **Resolvido pelo B-17 (02/12/2026):** o peso é calculado pela base histórica, por ponto preparado e por região, com piso de 0,75 (C11); os valores manuais foram removidos ([docs/11 §2.1](./11-matriz-decisao-motor-risco.md)) | `in-memory-region-repository.ts` |
| G7 | **Faltam camadas e cruzamentos:** histórico de pontos crônicos do CGE (docs/05) e outras camadas do GeoSampa. A consulta ao WFS confirmou camadas disponíveis e não usadas: ocorrências georreferenciadas da Defesa Civil (`risco_ocorrencia_alagamento`, `risco_ocorrencia_inundacao`), `risco_hidrologico`, `drenagem`, `hidrografia_restituida` e `bacia_hidrografica` (detalhes em [docs/08](./08-escopo-base-historica-alagamentos.md)). | — |

### 2.2 Mal usado

| # | Deficiência | Onde |
| :--- | :--- | :--- |
| G8 | **Vira gatilho de mancha.** A partir do nível 1, que pode vir só de previsão de grade, toda vizinha em área GeoSampa ganha mancha de alagamento sem ocorrência. Contradiz o antialarmismo: suscetibilidade indica **onde é provável**, não **que está alagando** (equivale a D10 do docs/04 e A5 do docs/06). | `match-road-risk.ts` (`calculateRiskIntensity`) |
| G9 | **A semântica da camada não estava documentada no código.** Validada em 30/11/2026 (V-02, seção 4.1): `mancha_inundacao_5`, `_25` e `_100` são manchas **modeladas** por período de retorno (5, 25 e 100 anos), não ocorrências passadas; `area_inundavel` é outra camada, mais grosseira (PDMAT3, 100 anos). Permite graduar a suscetibilidade (ver [docs/08](./08-escopo-base-historica-alagamentos.md)). | `geosampa-wfs-provider.ts` |

---

## 3. Papel Proposto

**Princípio:** o GeoSampa responde **"onde"**; as fontes dinâmicas (previsão, estações, ocorrências) respondem **"quando"**. Nenhum dos dois, sozinho, justifica mancha de alagamento.

| Camada de evidência (docs/05) | Papel do GeoSampa |
| :--- | :--- |
| **Risco** | A previsão de chuva só vira **risco de alagamento** de uma via se ela estiver em área suscetível. Fora dela, a peça mostra apenas "chuva forte na região". Assim, o GeoSampa **reduz** o alarmismo em vez de aumentá-lo. |
| **Provável** | Chuva **observada** (estações CGE / CEMADEN) sobre um trecho GeoSampa ou ponto crônico gera "alagamento provável". É a melhor evidência gratuita disponível no mesmo dia. |
| **Confirmado** | Contextualiza e localiza o trecho da ocorrência confirmada (recorte do trecho baixo). |

**Uso nas vias vizinhas (docs/04):**
- **Selecionar e ordenar** quais vizinhas monitorar e citar no texto (as mais suscetíveis e mais próximas).
- **Desenhar só o trecho baixo** da via, não o segmento inteiro.
- **Visual:** área suscetível sem chuva observada não ganha mancha de alagamento. No máximo, ganha um estilo discreto de "risco".

**Engenharia de dados:**
- Tratar o GeoSampa como dado estático: **snapshot ou pré-processamento** por ponto OOH (ou por célula da cidade), com o WFS ao vivo apenas como atualização.
- Pré-calcular por segmento OSM: proporção dentro da mancha, extensão afetada e distância ao ponto OOH.
- Derivar o peso histórico por ponto ou trecho a partir do GeoSampa e do histórico CGE, substituindo o `historicalRiskWeight` manual.

### 3.1 Graduação por trecho (B-21 e recorte do B-22, implementados)

Função pura `gradeSegmentSusceptibility` (`backend/src/services/points/grade-segment-susceptibility.ts`), com valores provisórios em `provisional-susceptibility-thresholds.ts` (revisão na calibração, B-42). As células vêm das manchas de 5, 25 e 100 anos lidas sem truncamento pelo `getFloodCells` (B-11, seção 4.1).

- **Amostragem:** a linha do trecho é amostrada a cada **5 m**. Cada amostra representa o intervalo entre os pontos médios até as amostras vizinhas.
- **Buffer:** uma amostra está na mancha se cai numa célula ou a até **20 m** dela, o mesmo buffer de hoje em `match-road-risk.ts`, que tolera o desalinhamento entre a via do OSM e a grade do GeoSampa.
- **Medidas por período de retorno:** extensão (m), fração do trecho e maior profundidade máxima (`qt_profundidade_maxima`) entre as células que tocam o trecho.
- **Grau** (parte GeoSampa do [docs/11 §2.1](./11-matriz-decisao-motor-risco.md)): **alto** com extensão ≥ **10 m** na mancha de 5 anos; **moderado** com extensão ≥ 10 m só nas de 25 ou 100 anos; senão, **nenhum**. O grau não muda o nível da cena (C4). O trecho crônico (B-17) entra depois.
- **Recorte do trecho baixo (B-22, parte backend):** `lowStretches` é um `MultiLineString` com as corridas contínuas de amostras dentro da **mancha mais ampla presente** (100 anos, se houver; senão 25; senão 5). Lacunas de até **15 m** são absorvidas e corridas menores que **10 m** são descartadas. O desenho fica para a etapa 5.
- **Fallback grosseiro:** `area_inundavel` (PDMAT3) entra como mancha de 100 anos marcada `coarse`, sem profundidade.
- **Índice:** grade regular de 50 m (`backend/src/utils/spatial-grid.ts`) e pré-filtro em graus. Nos 74 trechos da 23 de Maio, contra 53 mil células das três manchas, a graduação leva ~1,5 s.
- **Na preparação dos pontos (B-32, entregue em 01/12/2026):** o serviço único lê as três manchas na área avaliada inteira (quadro + 500 m) e gradua cada trecho de até 250 m, com um índice prévio das células para entregar a cada trecho só as próximas. O resultado fica **guardado no ponto** (snapshot por ponto, B-11): a cena não consulta o WFS ao vivo, e a falha do GeoSampa não altera os pontos curados. Nos 7 curados, de 202 a 606 trechos ficam em mancha (de 1.600 a 2.500 trechos avaliados por ponto, 500 a 680 vias com nome); na 23 de Maio, 424 dos 490 trechos em mancha têm grau alto. **No corredor alvo**, a mancha aparece em 5 pontos (de 3 a 51 trechos); a Washington Luís e a Radial Leste não têm nenhum trecho do alvo em mancha, só vizinhas.

---

## 4. Próximos Passos

1. ~~**Validar a semântica** de `mancha_inundacao_25` e `area_inundavel` nos metadados do GeoSampa.~~ Feito (V-02, seção 4.1). Levantar outras camadas úteis (hidrografia, relevo) continua em aberto.
2. ~~**Medir a cobertura** dos polígonos nos 7 pontos curados e o truncamento pelo limite de `500`.~~ Feito (V-08, seção 4.1).
3. ~~**Gerar snapshot** GeoSampa para os pontos curados.~~ Feito na etapa 2: a suscetibilidade por trecho fica guardada na preparação de cada ponto (revisão 2 dos curados, B-32).
4. **Redesenhar o papel na decisão** junto com os critérios C4 e C6 do docs/06 e com o nível "provável" do docs/05.

### 4.1 Resultados das validações (30/11/2026)

**V-02 — Semântica das manchas** (DescribeFeatureType, GetCapabilities e metadados GeoNetwork):
- `mancha_inundacao_5`, `_25` e `_100` são **manchas de inundação modeladas por período de retorno** (5, 25 e 100 anos). Cada camada tem um único valor em `qt_tempo_retorno`, e o título no GetCapabilities é "Mancha de Inundação - N anos".
- **Origem:** modelagem hidráulica dos Cadernos de Drenagem do Plano Diretor de Drenagem (SIURB/FCTH), complementada pelo histórico da SIURB onde ainda não há modelagem. Publicação em 26/03/2020; revisão vigente em 10/08/2026; atualização "conforme necessidade".
- **Não é histórico de ocorrências.** Cada feição é uma **célula de grade** de dezenas de m², com `qt_cota_inundacao` e `qt_profundidade_maxima`. A profundidade máxima pode servir como atributo de grau.
- **Totais:** 324.178 células (5 anos), 488.360 (25 anos) e 646.740 (100 anos).
- `area_inundavel` é **outra camada**: 53 polígonos da mancha de 100 anos do 3º Plano Diretor de Macrodrenagem do Alto Tietê (PDMAT3), com carga em 29/05/2026. Serve no máximo como fallback grosseiro de 100 anos.
- **Consequência para o B-21 e o docs/11 §2.1:** o grau "alto" pela mancha de 5 anos e "moderado" pelas de 25/100 anos fica sustentado pela semântica. O rótulo na interface deve ser "área com inundação modelada", não "área que já alagou".

**V-08 — Truncamento das consultas** (`resultType=hits`; a ordem de eixos lat,lon do backend está correta). Medição original com o bbox de ±500 m da cena atual: na mancha de 25 anos, `av-23-de-maio-jaceguai` (3.623 células), `marginal-tiete-lapa` (1.620), `av-radial-leste` (1.048) e `av-do-estado` (545) passam do limite de 500; `av-roberto-marinho` tem 39, `marginal-pinheiros` 2 e `av-washington-luis-congonhas` nenhuma.

Remedição em 30/11/2026 com a **área avaliada de ~1,5 km** do ponto (bbox de ±1.500 m), via `npm run geosampa:measure`:

| Ponto curado | 5 anos | 25 anos | 100 anos |
| :--- | ---: | ---: | ---: |
| `av-23-de-maio-jaceguai` | 14.227 | 18.352 | 20.473 |
| `marginal-tiete-lapa` | 9.470 | 11.858 | 14.281 |
| `av-do-estado` | 4.358 | 6.762 | 9.263 |
| `av-roberto-marinho` | 2.076 | 4.430 | 9.529 |
| `marginal-pinheiros` | 312 | 4.424 | 6.149 |
| `av-radial-leste` | 3.458 | 4.379 | 5.149 |
| `av-washington-luis-congonhas` | 907 | 1.013 | 1.208 |

- Com a paginação do `getFloodCells` (páginas de 1.000, até 4 em paralelo), as 21 leituras (7 pontos × 3 manchas) chegaram **completas**: no pior caso, 20.473 células em 21 páginas, em ~4 s. O WFS às vezes fecha a conexão sob carga; por isso cada página tem uma nova tentativa, e a falha vira `parcial` ou `erro`, sem derrubar a leitura.
- Na camada usada hoje pela cena (25 anos, ±500 m, `count=500`), **4 dos 7 pontos passam do limite de 500**: a resposta cobre só de 14% a 92% das células, e qualquer cálculo de área ou proporção fica enviesado pela ordem de retorno do servidor.
- Numa grade de 25 pontos pela cidade, 3 passam de 500 células na mancha de 25 anos (máximo de 1.747).
- Dois pontos curados quase não têm mancha modelada **junto ao ponto**: `av-washington-luis-congonhas` (zero nos três períodos em ±500 m) e `marginal-pinheiros`. Na área de ~1,5 km aparecem células, mas nenhuma toca os 34 trechos curados da Washington Luís (todos com grau "nenhum"). Sem histórico, esses trechos ficam "sem risco", então o B-17 (pontos crônicos) é o que define o grau ali.
- **Consequência para B-11, B-21 e B-32:** não consultar a mancha ao vivo com `count=500`. Pré-calcular por ponto (snapshot B-11), paginando por `startIndex`, ou pedir só atributos (`propertyName`) para área e profundidade máxima. Usar `resultType=hits` quando bastar a contagem. **Implementado no B-11** (`getFloodCells` e `countFloodCells`); a graduação está na seção 3.1.

---

## 5. Critérios de Aceite (Propostos)

- [ ] Com chuva prevista, uma via fora de área suscetível não recebe mancha nem texto de alagamento; a peça fala apenas em chuva na região.
- [ ] Área suscetível sem chuva observada nem ocorrência não recebe mancha de alagamento.
- [ ] Chuva observada sobre trecho suscetível gera o estado "provável", visualmente distinto de ocorrência confirmada.
- [ ] A mancha cobre o trecho da via dentro da área suscetível, não o segmento OSM inteiro.
- [x] Nos pontos curados, a falha do WFS ao vivo não altera o resultado (snapshot local, etapa 2).
- [ ] Os gates obrigatórios do `backend/` e do `frontend/` passam com código de saída `0`.
