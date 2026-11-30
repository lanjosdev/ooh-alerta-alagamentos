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
| G6 | **O peso histórico é manual.** O `historicalRiskWeight` poderia ser derivado do GeoSampa e do histórico CGE, em vez de definido à mão por região. | `in-memory-region-repository.ts` |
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

---

## 4. Próximos Passos

1. ~~**Validar a semântica** de `mancha_inundacao_25` e `area_inundavel` nos metadados do GeoSampa.~~ Feito (V-02, seção 4.1). Levantar outras camadas úteis (hidrografia, relevo) continua em aberto.
2. ~~**Medir a cobertura** dos polígonos nos 7 pontos curados e o truncamento pelo limite de `500`.~~ Feito (V-08, seção 4.1).
3. **Gerar snapshot** GeoSampa para os pontos curados, com o mesmo padrão determinístico das geometrias OSM.
4. **Redesenhar o papel na decisão** junto com os critérios C4 e C6 do docs/06 e com o nível "provável" do docs/05.

### 4.1 Resultados das validações (30/11/2026)

**V-02 — Semântica das manchas** (DescribeFeatureType, GetCapabilities e metadados GeoNetwork):
- `mancha_inundacao_5`, `_25` e `_100` são **manchas de inundação modeladas por período de retorno** (5, 25 e 100 anos). Cada camada tem um único valor em `qt_tempo_retorno`, e o título no GetCapabilities é "Mancha de Inundação - N anos".
- **Origem:** modelagem hidráulica dos Cadernos de Drenagem do Plano Diretor de Drenagem (SIURB/FCTH), complementada pelo histórico da SIURB onde ainda não há modelagem. Publicação em 26/03/2020; revisão vigente em 10/08/2026; atualização "conforme necessidade".
- **Não é histórico de ocorrências.** Cada feição é uma **célula de grade** de dezenas de m², com `qt_cota_inundacao` e `qt_profundidade_maxima`. A profundidade máxima pode servir como atributo de grau.
- **Totais:** 324.178 células (5 anos), 488.360 (25 anos) e 646.740 (100 anos).
- `area_inundavel` é **outra camada**: 53 polígonos da mancha de 100 anos do 3º Plano Diretor de Macrodrenagem do Alto Tietê (PDMAT3), com carga em 29/05/2026. Serve no máximo como fallback grosseiro de 100 anos.
- **Consequência para o B-21 e o docs/11 §2.1:** o grau "alto" pela mancha de 5 anos e "moderado" pelas de 25/100 anos fica sustentado pela semântica. O rótulo na interface deve ser "área com inundação modelada", não "área que já alagou".

**V-08 — Truncamento das consultas** (`resultType=hits` com o mesmo bbox de ±500 m do backend; a ordem de eixos lat,lon do backend está correta):

| Ponto curado | 5 anos | 25 anos | 100 anos |
| :--- | ---: | ---: | ---: |
| `av-23-de-maio-jaceguai` | **3.114** | **3.623** | **3.940** |
| `marginal-tiete-lapa` | **1.367** | **1.620** | **2.113** |
| `av-radial-leste` | **887** | **1.048** | **1.154** |
| `av-do-estado` | 189 | **545** | **1.077** |
| `av-roberto-marinho` | 30 | 39 | 58 |
| `marginal-pinheiros` | 0 | 2 | 8 |
| `av-washington-luis-congonhas` | 0 | 0 | 0 |

- Na camada usada hoje (25 anos), **4 dos 7 pontos passam do limite de 500**: a resposta cobre só de 14% a 92% das células, e qualquer cálculo de área ou proporção fica enviesado pela ordem de retorno do servidor.
- Numa grade de 25 pontos pela cidade, 3 passam de 500 células na mancha de 25 anos (máximo de 1.747).
- Dois pontos curados quase não têm mancha modelada: `av-washington-luis-congonhas` (zero nos três períodos) e `marginal-pinheiros`. Sem histórico, todos os seus trechos ficariam "sem risco", então o B-17 (pontos crônicos) é o que define o grau ali.
- **Consequência para B-11, B-21 e B-32:** não consultar a mancha ao vivo com `count=500`. Pré-calcular por ponto (snapshot B-11), paginando por `startIndex`, ou pedir só atributos (`propertyName`) para área e profundidade máxima. Usar `resultType=hits` quando bastar a contagem.

---

## 5. Critérios de Aceite (Propostos)

- [ ] Com chuva prevista, uma via fora de área suscetível não recebe mancha nem texto de alagamento; a peça fala apenas em chuva na região.
- [ ] Área suscetível sem chuva observada nem ocorrência não recebe mancha de alagamento.
- [ ] Chuva observada sobre trecho suscetível gera o estado "provável", visualmente distinto de ocorrência confirmada.
- [ ] A mancha cobre o trecho da via dentro da área suscetível, não o segmento OSM inteiro.
- [ ] Nos pontos curados, a falha do WFS ao vivo não altera o resultado (snapshot local).
- [ ] Os gates obrigatórios do `backend/` e do `frontend/` passam com código de saída `0`.
