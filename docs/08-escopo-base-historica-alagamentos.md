# 08 — Escopo: Base Histórica de Alagamentos e Camada no Mapa Explorador

> **Status:** Proposto — viabilidade avaliada, fontes levantadas (consulta ao WFS do GeoSampa em 27/11/2026). Retenção das fontes (V-03), semântica das manchas (V-02) e termos de uso (V-07) validados em 30/11/2026 (seção 7.1). As cópias da Defesa Civil já são salvas pelo coletor da temporada (B-01/B-43).
> **Relacionados:** [04 — Vias Vizinhas](./04-escopo-alertas-vias-vizinhas.md) · [05 — Fontes em Tempo Real](./05-avaliacao-fontes-tempo-real.md) · [06 — Antialarmismo](./06-criterios-horizonte-e-antialarmismo.md) · [07 — GeoSampa](./07-avaliacao-geosampa-suscetibilidade.md)

Este documento registra a proposta de construir uma **base histórica de alagamentos por via** e exibi-la no **Mapa Explorador** como camada informativa discreta, com filtro de período acumulado (**6 meses, 1, 2, 3 e 5 anos**). Também registra as fontes gratuitas disponíveis para formar essa base.

---

## 1. Objetivo e Valor

- **Informar sem alarmar:** mostrar um fato passado ("esta via alagou 14 vezes em 2 anos"), e não uma previsão. Está alinhado aos critérios do [docs/06](./06-criterios-horizonte-e-antialarmismo.md).
- **Base reaproveitável** pelos outros escopos:
  - tabela de **pontos crônicos** e nível "provável" ([docs/05](./05-avaliacao-fontes-tempo-real.md));
  - **peso histórico calculado**, substituindo o `historicalRiskWeight` manual (G6 do [docs/07](./07-avaliacao-geosampa-suscetibilidade.md));
  - **ranking de vias vizinhas** ([docs/04](./04-escopo-alertas-vias-vizinhas.md)).
- **Escopo visual:** apenas o Mapa Explorador. O Player DOOH continua mostrando somente o estado presente.

---

## 2. Situação Atual

- **Não existe base histórica.** O CGE-SP é consultado dia a dia, sob demanda (`alagamentos.jsp?dataBusca=`), e o resultado é descartado após o cache. Não há persistência no backend (PostGIS está fora do escopo da PoC).
- O GeoSampa é consultado só na camada `mancha_inundacao_25` (fallback `area_inundavel`), sem dimensão de tempo.

---

## 3. Fontes Avaliadas

### 3.1 Já integradas — precisam ser guardadas e organizadas

| Fonte | Conteúdo | Papel na base |
| :--- | :--- | :--- |
| **CGE-SP** (`dataBusca`) | Uma página por dia, com zona, bairro, via, referência, janela horária e status (transitável/intransitável). **Sem coordenadas.** | **Espinha dorsal**: o histórico mais longo e o único com status de trânsito. Foco nos corredores monitorados pela CGE. Retenção: **desde pelo menos 02/02/2005** (V-03, seção 7.1). |

### 3.2 Novas no GeoSampa WFS (mesmo servidor já integrado)

| Camada | Conteúdo verificado | Valor |
| :--- | :--- | :--- |
| `geoportal:risco_ocorrencia_alagamento` e `geoportal:risco_ocorrencia_inundacao` | Ocorrências da **Defesa Civil publicadas no GeoSampa** (origem: sistema SIGRC), em **pontos georreferenciados** (EPSG:31983), com data (`dt_ocorrencia`, só o dia) e subprefeitura. Na consulta: 315 registros em cada, de jan a out/2026, com carga em 16/11/2026. | **Alto.** Resolve a localização. **O WFS mantém só o ano corrente**, recarregado em bloco uma vez por mês (V-03). Desde 30/11/2026, o coletor da temporada (B-43) salva cópias e acumula sem duplicar. Não tem horário, nome de via nem status de trânsito. As duas camadas são **conjuntos distintos**, sem identificador em comum; a contagem idêntica é coincidência (V-03). |
| `geoportal:mancha_inundacao_5`, `_25` e `_100` | Manchas de inundação **modeladas** por período de retorno de 5, 25 e 100 anos (Cadernos de Drenagem, SIURB/FCTH), em células de grade com profundidade máxima (V-02, [docs/07 §4.1](./07-avaliacao-geosampa-suscetibilidade.md)). | **Alto para o "onde".** Dá graus de suscetibilidade em vez de sim/não (responde a G2 e G9 do docs/07). Estática, fora do filtro de período. Não é histórico de ocorrências. |
| `geoportal:risco_hidrologico` | 793 áreas com grau de risco (ex.: `R2`), tipo de processo (ex.: `ALAGAMENTO`), bacia e data de vistoria. | **Médio.** Voltada a moradias (traz `qt_moradia`); contextualiza, mas não é específica de vias. |
| `geoportal:drenagem`, `hidrografia_restituida`, `bacia_hidrografica`, `caderno_drenagem` | Rede de drenagem, córregos (inclusive canalizados) e bacias. | **Médio.** Explica por que uma via alaga (G7 do docs/07). |
| `geoportal:sac_limpeza_enchente_evento` | Pedidos SP156 de "Limpeza da via pública após enchentes ou eventos", com logradouro e número. | **Baixo nesta camada** (175 registros, de 2020–2021). |

### 3.3 Externas ao GeoSampa

| Fonte | Avaliação |
| :--- | :--- |
| **SP156 — Portal de Dados Abertos** (desde 2012) | Pode conter o serviço "Limpeza da via pública após enchentes" em escala muito maior, por endereço. Georreferenciamento e cobertura **(a validar)**. |
| **Atlas Digital de Desastres / S2ID** (MIDR) | Granularidade municipal, sem nível de rua. **Pouco útil** para vias. |
| **Série de chuva da Prefeitura (1933–2025)** | Totais da cidade. Só contexto. |
| **CEMADEN** | Histórico de **chuva** por estação. Útil para calibrar limiares, não registra ocorrências. Limites de download **(a validar)**. |
| **Waze for Cities** | Histórico excelente, mas só via parceria institucional. |

---

## 4. Composição Proposta da Base

1. **CGE-SP (5 anos):** coleta única dos ~1.830 dias, com intervalo educado entre chamadas (~2–3 s, cerca de 1–1,5 h), reaproveitando o parser atual. Depois, coleta diária do **dia anterior (D-1)**, que também contorna o atraso de registro. **Entregue na etapa 3 (B-13, 02/12/2026):**
   - tabelas `cge_history_days` e `cge_history_occurrences` (migração v6), com o HTML bruto comprimido para reprocessar;
   - script retomável `npm run history:collect-cge`, com 2,5 s entre chamadas e conferência da data devolvida em todos os dias;
   - fonte `cge-history` no coletor, que recoleta D-1 e os dias recentes até ter a cópia final (depois das 06:00 do dia seguinte).
   - Detalhes em [`backend/docs/architecture.md` §3.1](../backend/docs/architecture.md) e operação no [docs/12 §5.1](./12-operacao-local-coletor.md).
2. **Ocorrências da Defesa Civil publicadas no GeoSampa (SIGRC, de agora em diante):** cópias periódicas das camadas de ocorrência do WFS do GeoSampa, deduplicadas por camada e `cd_identificador` (em operação desde 30/11/2026, B-43). A série desde 2013 existe só como download de arquivo no GeoSampa (formato a verificar). Os pontos também ajudam a **localizar ocorrências do CGE** (mesma data, mesma subprefeitura, mesma via próxima).
3. **Manchas de 5, 25 e 100 anos (GeoSampa):** camada estática graduada do "onde". Entra na base como contexto fixo, fora do filtro de período, por não ter data.
4. **SP156 (a validar):** possível histórico longo de enchentes por endereço.

### 4.1 Localização das ocorrências do CGE

| Abordagem | Como | Prós / Contras |
| :--- | :--- | :--- |
| **Por via** | Casar o nome normalizado (`normalizeStreetName`) com as vias OSM dentro do bairro. | Simples, mas numa via longa (Marginal, Av. do Estado) pinta quilômetros a partir de um único ponto. |
| **Por trecho** | Geocodificar "via + referência + bairro" e encaixar no segmento OSM mais próximo (~200–300 m de trecho). | Mais fiel, mas parte das referências vai falhar. |

**Recomendado:** por trecho, com fallback por via marcado como **"localização aproximada"**, apoio dos pontos SIGRC e uma **tabela curada** para pontos recorrentes que não casarem (a mesma dos pontos crônicos). Registrar a **taxa de ocorrências não localizadas** como métrica de qualidade.

#### 4.1.1 Medição e decisão (DEC-19, 02/12/2026)

**Amostra:**
- duas temporadas de chuva do CGE (dez–mar de 2024/25 e 2025/26): 242 dias de `dataBusca`, 88 com ocorrência, 962 ocorrências;
- nenhuma data devolvida errada (V-03);
- entram as ocorrências cuja via casa com uma via da área avaliada de algum dos 7 pontos, na mesma zona do CGE: 307 ocorrências (345 pares ocorrência × ponto), nos bairros CGE Sé, Mooca, Santo Amaro, Ipiranga, Pinheiros, Lapa, Butantã, Penha e Itaquera.

**Formato da referência:** ~87% é outra via (cruzamento), ~7% "altura do nº", o resto é texto livre ("MEIO DO MESMO" nos túneis, "PROX. METRO TATUAPÉ").

**Resultado por opção** (pares na área de um ponto, n = 172):

| Opção | No trecho | Observações |
| :--- | ---: | :--- |
| **Cruzamento na geometria guardada** (via × via de referência, ≤ 40 m, sem rede) | **116 (67%)**: 111 cruzamentos + 5 "meio do túnel" | 56 aproximadas: 27 "altura do nº", 21 referência na área sem cruzar a via, 8 texto livre. Exigiu casamento tolerante de nomes ("JOELMIR BETING" × OSM "Bething", "PTE ENG ARY TORRES") |
| Geocodificação "via + referência + bairro" (Nominatim) | ~1% | 106 de 120 pares sem resultado, 14 só com a via inteira |
| "Altura do nº" pelo Nominatim | 1 de 27 | 23 devolvem só a via |
| Apoio SIGRC (mesmo dia, ≤ 100 m da via) | 0 de 108 (2026) | Só 29 pontos SIGRC em 2026 a ≤ 2 km dos 7 pontos; o SIGRC se concentra na periferia |
| Tabela curada (pares recorrentes não resolvidos) | +12 de 56 | Levaria a ~74% |

**Fora da área:** 173 pares (139 ocorrências) casam a via, mas a referência não está na área do ponto: a ocorrência é em outra parte da mesma via (ex.: Av. do Estado × R. Guaporé, vista do ponto da 23 de Maio). Na checagem pelo Nominatim, 62 de 65 verificáveis ficam a mais de 1,8 km do ponto; 1 é erro de nome ("PC NICOLAU DAVID", praça a 347 m), caso para a tabela curada.

**Proximidade real:** das 116 no trecho, só 18 ficam a ≤ 300 m do ponto, 21 entre 300 m e 1 km e 77 a mais de 1 km. Isso confirma o D4: o casamento por nome conta ocorrências a quilômetros na mesma via.

**Decisão:**
- **Método:** cruzamento na geometria dos pontos preparados + "meio do túnel" + tabela curada versionada (`src/services/history/curated-occurrence-locations.ts`, que troca a referência por uma via do OSM ou fixa uma coordenada conferida).
- **O resto** fica `aproximada` (sem posição) ou `fora_do_piloto`.
- **Nominatim:** não entra em lote.
- **SIGRC:** é fonte própria da base histórica, não apoio de localização.
- **Implementação:** `locateCgeOccurrence` (`src/services/history/`), posições na tabela `cge_occurrence_locations` e relatório `npm run history:locate-report`. Na mesma amostra, o método implementado deixa no trecho 116 de 168 ocorrências na área (69%).

#### 4.1.2 Resultado nos 5 anos (02/12/2026)

**Coleta (B-13):**
- 1.827 dias (01/12/2021 a 01/12/2026), nenhuma falha, nenhuma data devolvida errada;
- 3.549 ocorrências, ~2,4 h com 2,5 s entre chamadas.

**Calibração do cruzamento (localizador v2).** Na base real, os pares "sem cruzamento" mostraram dois casos:
- entre 40 e 100 m, cruzamentos reais de avenidas largas ou com nós deslocados no OSM (ex.: Av. Mercúrio × R. da Cantareira a 95 m);
- acima de ~150 m, as duas vias estão na área mas o cruzamento fica fora dela (ex.: Av. Paulista × R. da Consolação a 932 m, vista do ponto da 23 de Maio).

O cruzamento passou a valer até **100 m**, e acima de **150 m** a ocorrência é `fora_do_piloto` (`cruzamento-fora-da-area`). "CD" (Conde) entrou na lista de títulos. Na amostra de duas temporadas, isso leva o trecho de 69% para **78%** (119 de 153 na área).

**Zona do CGE e casamento de nomes (localizador v3).** A consulta ao endpoint mostrou o mesmo cruzamento ora no trecho, ora fora do piloto. A causa é a zona: o CGE mudou a zona atribuída aos mesmos cruzamentos ao longo do tempo. Batista Pereira × Av. do Estado, por exemplo, aparece em Centro/Sé ou Zona Leste/Mooca até 2023 e em Zona Sudeste/Ipiranga depois. Também há bairros trocados, como Al. Santos × R. Peixoto Gomide em "Zona Oeste/Pinheiros". Com a exigência de zona, 62 ocorrências de 20 pares já localizados em outras datas ficavam fora. Mudanças:
- **Em ponto de outra zona, vale só o cruzamento resolvido na geometria** (via e referência casam e se cruzam a até 100 m dentro da área). Sem cruzamento (número, texto, "meio do túnel"), a zona continua decidindo.
- **Casamento de uma palavra contra duas ficou mais rígido:** a palavra precisa ser idêntica e nenhum dos nomes pode ter título. Sem a zona, apareceram casamentos falsos que ela escondia, como "R MATEUS MASCARENHAS" × "Rua Dom Mateus" e "R CEL MARIO DE AZEVEDO" × "Rua Tenente Azevedo". Os casamentos perdidos foram conferidos: eram falsos, exceto a sigla "S" de São ("AV S JOAO" × "Avenida São João"), que entrou nos títulos.

**Localização nos 5 anos** (localizador v3; 7 pontos curados e 1 ponto salvo pela tela; antes, com o v2, eram 630 na área, 527 no trecho e 16,3% não localizadas):

| | Na área | No trecho | Aproximadas | Não localizadas |
| :--- | ---: | ---: | ---: | ---: |
| **Total** | **755** | **659** | **96** | **12,7%** |
| Av. 23 de Maio / Jaceguaí | 195 | 166 | 29 | 14,9% |
| Av. Roberto Marinho | 148 | 142 | 6 | 4,1% |
| Av. Radial Leste | 130 | 108 | 22 | 16,9% |
| Marginal Pinheiros | 114 | 90 | 24 | 21,1% |
| Marginal Tietê / Lapa | 80 | 71 | 9 | 11,3% |
| Av. do Estado | 75 | 74 | 1 | 1,3% |
| Av. Washington Luís | 47 | 41 | 6 | 12,8% |

- **Fora do piloto:** 2.793 ocorrências no total (outras partes das mesmas vias ou vias fora das áreas), contando também os dois pontos salvos depois pela tela (R. Padre Adelino e Av. Álvaro Ramos, na região da Radial Leste).
- **Aproximadas restantes:** quase todas por "altura do nº". Só 6 pares se repetem, 2 vezes cada (12 ocorrências, 1,9% da área), todos de número. Por isso **a tabela curada fica vazia por enquanto**. O mecanismo está pronto, e o relatório aponta os candidatos.

**Agregação por trecho (B-15, 5 anos, localizador v3; mesmos 8 pontos):**
- 254 trechos com pelo menos um dia de alagamento e 694 dias-trecho (com o v2: 206 e 528);
- 23 dias-trecho vêm do SIGRC, que só tem 2026 por enquanto (B-49);
- nenhum dia sem cópia do CGE.
- Distribuição de dias por trecho: 1 dia em 148 trechos, 2 em 43 e **3 ou mais em 63**.
- Os mais recorrentes:
  - Av. Santo Amaro, no ponto da Roberto Marinho: 47 dias, 26 intransitáveis, a ~970 m;
  - R. Pres. Batista Pereira, no ponto da Av. do Estado: 33 dias, 24 intransitáveis, a 12 m;
  - Av. Alcântara Machado, no ponto da Radial Leste: 25 dias.

### 4.2 Armazenamento e API

- **Camada de armazenamento única (DEC-18, decidida em 30/11/2026):** SQLite nativo (`node:sqlite`) em `backend/data/`, a mesma usada pelo coletor da temporada. As ocorrências e os agregados por trecho (total, intransitáveis, data da última ocorrência) entram como novas tabelas por migração.
- **Agregados pré-calculados** para 6 meses, 1, 2, 3 e 5 anos, para que a troca de filtro não exija nova consulta.
- **Novo endpoint**, por exemplo `GET /v1/history/flooding?period=1y`, documentado em `backend/API.md`.
- **Volume estimado:** alguns milhares a dezenas de milhares de registros em 5 anos **(a confirmar com a coleta)**; agregado por trecho, poucos MB.
- **Entregue na etapa 3 (B-15, 02/12/2026):**
  - migração v8 com `segment_flood_history` (por ponto, trecho e período: dias com alagamento, intransitáveis, dias por fonte e último dia), `street_flood_history` (ocorrências aproximadas, por via), `point_history_quality` (trecho × aproximada) e `history_aggregations` (referência, cobertura e dias sem cópia do CGE);
  - os agregados são recalculados por inteiro com `npm run history:aggregate` e na tarefa diária do coletor; os períodos terminam ontem, a partir de hoje (DEC-17 afeta só o B-16);
  - `GET /v1/history/flooding?period=&pointId=` em [`backend/API.md`](../backend/API.md), sempre com a ressalva de subnotificação e a atribuição das fontes.

---

## 5. Proposta Visual no Mapa Explorador

- **Camada de linha nativa do MapLibre** sobre o estilo `positron`, abaixo dos rótulos, em **cinza/grafite translúcido**. Sem a mancha animada do deck.gl, para não competir com o azul do risco ao vivo nem com os pins.
- **Intensidade por frequência:** largura ou opacidade em poucas faixas (ex.: 1–2, 3–9, 10+ ocorrências).
- **Controles discretos:** toggle "Histórico de alagamentos" (desligado por padrão) e seletor `6m · 1a · 2a · 3a · 5a`, sempre acumulado.
- **Tooltip no hover:** ex.: "14 ocorrências (5 intransitáveis) • última em 16/01/2026".
- **Legenda** com a origem dos dados (ex.: "Fonte: CGE-SP / Defesa Civil via GeoSampa").
- **Opcional:** toggle separado para as manchas de suscetibilidade (5/25/100 anos), fora do filtro de período.

### 5.1 Ressalvas que a interface precisa deixar claras
- **Ausência de registro não significa que a via nunca alagou.** O CGE só registra os pontos que monitora e que os operadores reportam; há relatos de subnotificação.
- Alguns registros terão **localização aproximada**.

---

## 6. Esforço Estimado (Menor Custo Primeiro)

| Etapa | Esforço |
| :--- | :--- |
| **Salvar cópias periódicas das camadas SIGRC** (urgente, para não perder dados) | Baixo |
| Coleta dos 5 anos do CGE e coleta diária (D-1) | Baixo |
| Localização das ocorrências (geocodificação, encaixe no trecho, tabela curada) | **Alto** — principal risco de qualidade |
| Agregação por trecho e endpoint | Baixo a médio |
| Camada, filtros, tooltip e legenda no Explorador | Baixo a médio |

**Redução de risco:** piloto nos bairros dos 7 pontos curados, medindo a taxa de ocorrências localizadas antes de expandir para a cidade toda.

---

## 7. Decisões em Aberto

| Tema | Pergunta |
| :--- | :--- |
| Referência temporal | No modo Histórico do cabeçalho, o período conta a partir de hoje ou da data de replay selecionada? |
| ~~Persistência~~ | **Decidida (DEC-18, 30/11/2026):** SQLite nativo na camada de armazenamento única; PostGIS só como evolução futura (F-04). |
| ~~Retenção das fontes~~ | **Respondida (V-03, seção 7.1).** |
| ~~Peso entre fontes~~ | **Decidido em 02/12/2026 (B-15):** a unidade é o **dia com alagamento no trecho**. Um trecho conta um dia quando houver, naquela data, ao menos uma ocorrência do CGE localizada nele ou um ponto SIGRC a até 30 m. Vários registros no mesmo dia e trecho (sentidos, referências, CGE e SIGRC juntos) contam uma vez. Os dias por fonte (`cgeDays`, `sigrcDays`) e os intransitáveis (só CGE) ficam à parte. O SIGRC não tem horário nem via, então a coincidência no mesmo dia e trecho é a única forma segura de não contar duas vezes. Nos 7 pontos, as duas fontes quase não se sobrepõem (§4.1.1). |
| ~~Termos de uso~~ | **Respondida em parte (V-07, seção 7.1):** GeoSampa sob CC BY-SA 4.0; CGE sem licença publicada (pendência de autorização formal). |

### 7.1 Resultados das validações (30/11/2026)

**V-03 — Retenção:**
- **SIGRC no WFS:**
  - só o ano corrente: as 630 feições são de 2026 (04/01 a 28/10), todas com o mesmo `dt_carga` (16/11/2026);
  - pelos metadados, a atualização é **mensal**, por ETL e em bloco;
  - a série desde 2013 existe só como download de arquivo;
  - as camadas de alagamento e de inundação não compartilham nenhum `cd_identificador`;
  - a data não tem hora.
- **CGE `dataBusca`:**
  - devolve registros desde pelo menos **02/02/2005** (cerca de 21 anos); antes disso, todas as datas testadas deram "Não há registros", e o início exato da série não foi determinado;
  - a página não distingue "sem dado" de "sem alagamento";
  - **uma data inválida não gera erro: a página volta silenciosamente para o dia corrente.** Quem consulta dias passados precisa conferir o campo `dataBusca` devolvido. O gravador dos cenários do B-35 já faz isso, com `parseCgeFloodingPageDate`.
- **Consequências:**
  - a coleta histórica do B-13 é viável para 5 anos ou mais;
  - o B-01 deixa de ser suposição: uma carga mensal do SIGRC que não for copiada não volta pelo WFS.

**V-07 — Termos de uso:**
- **GeoSampa:**
  - licença explícita **CC BY-SA 4.0**, na página "Licença para uso de dados do GeoSampa" da Prefeitura;
  - permite reuso comercial, com **atribuição** e **compartilhamento pela mesma licença** nos dados derivados;
  - declara que os dados não são de domínio público;
  - o WFS informa `Fees=NONE` e `AccessConstraints=NONE` e não tem `robots.txt`.
- **CGE-SP:**
  - não há licença, termo de uso nem aviso de direitos autorais publicados;
  - o `robots.txt` permite `/v3/`, onde ficam `alagamentos.jsp`, `estacao.jsp` e a lista de estações;
  - o `robots.txt` proíbe `/p*` e `/c*`, o que inclui `/processo_cge.jsp` (histórico de 24 h por estação);
  - o coletor só usa caminhos permitidos.
- **Pendências:**
  - pedir ao CGE/SIURB autorização formal para uso em mídia DOOH comercial (por ofício ou e-SIC);
  - decidir como tratar o compartilhamento pela mesma licença nos dados derivados do GeoSampa expostos na API;
  - incluir a atribuição no Player e nas respostas JSON/RSS.
- **Atribuição sugerida:**
  - completa: "Dados de alagamentos e chuva: CGE — Centro de Gerenciamento de Emergências Climáticas (Prefeitura de São Paulo). Manchas de inundação e ocorrências: GeoSampa / Prefeitura de São Paulo (SIURB/FCTH; Defesa Civil/SIGRC), licença CC BY-SA 4.0.";
  - curta, para a peça: "Fontes: CGE-SP, GeoSampa/PMSP (CC BY-SA 4.0)".

---

## 8. Critérios de Aceite (Propostos)

- [ ] A base contém ocorrências do CGE dos últimos 5 anos (ou o máximo disponível) e é atualizada diariamente.
- [ ] As camadas de ocorrência da Defesa Civil publicadas no GeoSampa são salvas periodicamente e acumuladas sem duplicação.
- [ ] A taxa de ocorrências localizadas é medida e exposta; registros aproximados são identificados como tal.
- [ ] No Mapa Explorador, a camada histórica fica desligada por padrão, usa tons neutros e permite filtrar 6 meses, 1, 2, 3 e 5 anos (acumulado).
- [ ] O tooltip mostra contagem, intransitáveis e data da última ocorrência, e a legenda informa a origem e a ressalva de subnotificação.
- [ ] O Player DOOH não é afetado pela camada histórica.
- [ ] Os gates obrigatórios do `backend/` e do `frontend/` passam com código de saída `0`.

---

## Referências

- [GeoSampa — metadados "Alagamento (dados de Ocorrências)"](https://metadados.geosampa.prefeitura.sp.gov.br/geonetwork/srv/api/records/432c06b1-03a1-4b1f-9210-423e1b58e869)
- [Prefeitura de SP — dados abertos do SP156](https://prefeitura.sp.gov.br/web/inovacao/w/acesso_a_informacao/350229)
- [Atlas Digital de Desastres no Brasil](https://atlasdigital.mdr.gov.br)
- [Plataforma Clima Ambiente — CEMADEN datasets](https://plataforma-clima-ambiente-readthedocs.readthedocs.io/en/latest/cemaden_data.html)
- [Prefeitura de SP — precipitação pluviométrica 1933–2025](https://prefeitura.sp.gov.br/documents/d/licenciamento/precipitacao_pluviometrica_1933_2025)
