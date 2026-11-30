# 10 — Roadmap e Backlog Consolidado

> **Status:** Documento vivo — **ponto de entrada para planos de implementação**. Revisar sempre que uma decisão for tomada ou uma investigação concluída.
> **Última revisão:** 27/11/2026.
> **Consolida:** [04](./04-escopo-alertas-vias-vizinhas.md) · [05](./05-avaliacao-fontes-tempo-real.md) · [06](./06-criterios-horizonte-e-antialarmismo.md) · [07](./07-avaliacao-geosampa-suscetibilidade.md) · [08](./08-escopo-base-historica-alagamentos.md) · [09](./09-escopo-cadastro-pontos-ooh.md)

Este documento reúne em um só lugar o backlog deduplicado, a ordem sugerida, as dependências, as decisões pendentes e as investigações de validação. Os detalhes de cada item continuam nos documentos de origem; aqui ficam só a referência e o encadeamento.

---

## 1. Como Usar

1. Seguir a **ordem de execução** (seção 2). Antes de planejar uma etapa, conferir o **status** de cada item (seção 3) e as **decisões** (seção 6) e **investigações** (seção 7) de que ele depende.
2. Itens `pronto para planejar` podem virar plano de implementação imediatamente.
3. Itens que dependem do cliente **não têm prazo nem estimativa de compromisso**; o roadmap mostra só a ordem e as dependências.
4. Ao concluir um item, decisão ou investigação, atualizar este documento e o documento de origem.

### 1.1 Legenda de status

| Status | Significado |
| :--- | :--- |
| `pronto` | Pronto para planejar. Não depende de decisão nem de investigação pendente. |
| `decisão` | Depende de uma decisão pendente (`DEC-xx`). |
| `investigação` | Depende de uma investigação de validação (`V-xx`). |
| `aprovação` | Só começa após a aprovação do projeto pelo cliente. |
| `item` | Depende da conclusão de outro item do backlog (`B-xx`). |

### 1.2 Identificadores

- `B-xx`: item do backlog (este documento).
- `DEC-xx`: decisão pendente (este documento).
- `V-xx`: investigação de validação (este documento).
- `D`, `R` (docs/04), `A`, `C` (docs/06), `G` (docs/07): identificadores dos documentos de origem, citados para rastreabilidade.

**Esforço** é uma ordem de grandeza relativa (`baixo` / `médio` / `alto`), não uma estimativa de prazo.

---

## 2. Ordem de Execução — Frente de Inteligência

> **Decidido em 27/11/2026.** Esta é a frente prioritária: um motor mais sólido e menos alarmante no dia presente, separando **risco** de **ocorrência real**, com as **vias vizinhas** na mesma importância da via alvo, uso maior do **GeoSampa**, **base histórica** consultável e **mancha só nos trechos afetados** (não na via, avenida ou marginal inteira).
>
> As **fases** (seção 3) agrupam os itens por tema. As **etapas** abaixo definem a **ordem de execução** desta frente, e cada etapa corresponde a um plano de implementação (branch e PR próprios).

### 2.1 Princípio: o trecho de via como unidade

O motor passa a raciocinar por **trecho de via** (algo como 100–300 m), e não pela cena inteira nem pela via inteira. É no trecho que se cruzam a suscetibilidade (GeoSampa), o histórico, a ocorrência real e o risco de chuva. A mancha também é desenhada por trecho, e as vias vizinhas passam a ser apenas "outros trechos com estado próprio". Por isso as etapas vão **da base de dados à saída na peça**.

### 2.2 Etapas

| # | Etapa | Itens | Entrega | Decisões antes de começar |
| :-: | :--- | :--- | :--- | :--- |
| **0** | **Medição, armazenamento e coleta urgente** | B-36, B-01, B-35; investigações V-02, V-03, V-07, V-08 | Camada de armazenamento única definida, cópias periódicas da camada da Defesa Civil rodando, dúvidas sobre as fontes resolvidas e um conjunto de dias reais para testar | DEC-18 |
| **1** | **Antialarmismo no motor atual** | B-02 a B-07 (B-06 na primeira versão, em memória) | Menos falso alarme já na próxima versão, sem mudar a arquitetura | DEC-12 |
| **2** | **Trechos, suscetibilidade e pontos salvos** | B-08, B-09, B-12, B-11, B-21, B-22 (recorte, backend), B-32, B-37, B-38 | Cada cena passa a ter a lista de trechos (alvo e vizinhos) com a suscetibilidade graduada do GeoSampa; clique livre e catálogo usam o mesmo serviço de preparação; os 7 pontos vivem no armazenamento e novos pontos podem ser salvos pela tela | DEC-10 |
| **3** | **Base histórica e localização** | B-13, B-14 (piloto nos 7 pontos), B-15, B-17 | Ocorrências do CGE e da Defesa Civil posicionadas nos trechos, pontos crônicos e peso histórico calculado | DEC-19 |
| **4** | **Motor de evidência por trecho e monitoramento** | B-18, B-19, B-20, B-23, B-39 (com a versão completa do B-06) | Cada trecho recebe tipo (risco, provável ou confirmado), grau e origem. A severidade da cena passa a ser o máximo entre os trechos. Os pontos salvos são avaliados continuamente, com linha do tempo de estados | DEC-11, DEC-15 |
| **5** | **Saída na peça DOOH** | B-25, B-24, B-27, B-28, B-29, B-22 (desenho, frontend) | Mancha só nos trechos afetados, dois eixos visuais, legenda, rótulos nas vias e texto citando as vizinhas | DEC-13, DEC-14 |
| **6** | **Prontidão para a campanha** | B-42, B-40, B-41; B-30, B-31, B-33, B-34 (após aprovação) | Limiares calibrados com temporadas de chuva anteriores, controle operacional, relatório de fim de campanha e importação dos pontos oficiais | DEC-01, DEC-09, DEC-20, DEC-21 |
| ↳ | **Camada histórica no Explorador** | B-16 | Linhas cinzas com filtro de 6 meses a 5 anos (uso interno, prioridade baixa) | DEC-17 |

### 2.3 Ordem e paralelismo

- **As etapas 0 e 1 começam já e andam em paralelo.** A etapa 1 é a vitória mais rápida contra o alarmismo e não depende de nada novo.
- **A etapa 2 pode começar junto com a 1.** Ela só toca na geometria e no GeoSampa, não na lógica de alerta.
- **A etapa 3 começa quando V-03 e V-07 forem respondidas.** O B-14 é o item de maior risco, por isso o piloto nos 7 pontos vem antes de expandir para a cidade toda.
- **A etapa 4 precisa das etapas 2 e 3.** É o coração da aplicação.
- **A etapa 5** desenha o que a etapa 4 decide. O B-16 pode correr em paralelo assim que o B-15 existir.
- **A etapa 6 fecha a prontidão para a estreia.** A calibração (B-42), o controle operacional (B-40) e o relatório (B-41) não dependem da aprovação; a importação dos pontos oficiais (B-30, B-31, B-33, B-34) sim.
- **Cada etapa é medida contra os cenários de referência (B-35):** falso alarme e alerta perdido não podem piorar em relação à etapa anterior.

### 2.4 Ajustes de agrupamento

- **B-08, B-09 e B-12 viram fundação** (etapa 2), e não apenas "paridade com o clique livre": a via alvo correta e as vizinhas sem filtro por nome são pré-requisito do motor por trecho. A paridade com o clique livre vem como consequência.
- **B-22 é dividido em dois momentos:** o recorte geométrico do trecho entra na etapa 2 (backend) e o desenho, na etapa 5 (frontend).
- **A DEC-18 (persistência) sobe para a etapa 0.** B-01 (cópias da Defesa Civil) e B-06 (estabilidade) já precisam guardar estado; uma camada de armazenamento única (B-36) evita que cada etapa invente sua forma de salvar.
- **B-32 (serviço único de preparação) sobe para a etapa 2** e deixa de depender da aprovação: resolve a paridade com o clique livre e é a base dos pontos salvos e da importação.
- **B-06 é dividido em duas versões:** em memória, só para os pontos consultados, na etapa 1; completa, guardada e alimentada pelo monitoramento contínuo (B-39), na etapa 4.
- **A fase 6 encolhe:** armazenamento, status de revisão e preparação passam a vir das etapas 0 e 2. Sobram a planilha, o processamento e a revisão em lote.
- **Base de trechos da cidade inteira (F-05) e PostGIS (F-04) saem do caminho** para a campanha de até 4 meses com pontos fixos.

### 2.5 Limite de expectativa sobre o dia presente

Só com fontes gratuitas, o tipo **confirmado** continua dependendo do CGE, que registra com atraso ([docs/05](./05-avaliacao-fontes-tempo-real.md)). Quem cobre essa lacuna no dia presente é o nível **provável** (chuva observada sobre trecho crônico ou suscetível). Ele precisa da base histórica (etapa 3) e do GeoSampa graduado (etapa 2), e é por isso que essas etapas vêm antes do motor.

### 2.6 Acompanhamento ao vivo como produto

- **O que o cliente pede é o acompanhamento do dia atual** da via alvo e das vizinhas de cada ponto, com visualização fixa por ponto (mudam só textos e manchas). Por isso o **monitoramento contínuo (B-39) é parte central do produto**, não um extra.
- **O replay histórico é ferramenta de desenvolvimento e testes** (B-35, calibração), não funcionalidade para o cliente.
- **Desenvolvimento local, sem servidor 24 h:** o monitoramento roda dentro do backend enquanto ele estiver no ar, registra os períodos sem monitoramento e retoma de forma conservadora. A hospedagem 24 h (DEC-20) não bloqueia o desenvolvimento, mas é obrigatória antes de demonstração ao vivo ou piloto.
- Detalhes em [docs/09 §5](./09-escopo-cadastro-pontos-ooh.md).

### 2.7 Campanha de até 4 meses

- **Perdem importância:** PostGIS, base de trechos da cidade inteira, salvar ponto pela tela (útil no desenvolvimento) e a camada histórica do Explorador.
- **Ganham importância:** período do ano da campanha (DEC-21), calibração antes da estreia (B-42), robustez e controle operacional (B-40), hospedagem por 4 meses (DEC-20) e relatório de fim de campanha (B-41).
- **O que precisa estar pronto antes da estreia:** antialarmismo, trechos, motor por trecho, monitoramento, calibração, controle operacional e importação dos pontos oficiais.

---

## 3. Backlog por Fase

As fases 1 e 2 não dependem do cliente e podem andar em paralelo. Na fase 6, só a importação dos pontos oficiais depende da aprovação do projeto. A ordem de execução da frente de inteligência está na seção 2.

### Fase 0 — Ação urgente e fundação

| ID | Item | Origem | Camada | Esforço | Status | Depende de |
| :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| B-36 | **Camada de armazenamento única** (JSON ou SQLite) usada por pontos, estados do monitoramento, cópias da Defesa Civil e base histórica, com contrato de repositório | docs/09 §5.2 | backend | médio | `decisão` | DEC-18 |
| B-01 | **Salvar cópias periódicas das camadas de ocorrência da Defesa Civil publicadas no GeoSampa** (WFS: `risco_ocorrencia_alagamento`, `risco_ocorrencia_inundacao`), deduplicando por `cd_identificador`. A camada parece guardar só o ano corrente: cada atualização perdida é dado que não volta. | docs/08 §3.2, §6 | backend (script) | baixo | `pronto` | — |
| B-35 | **Cenários de referência**: conjunto de dias reais (com alagamento registrado, secos com aviso INMET, de chuva sem ocorrência) rodados via replay como teste de regressão, medindo falso alarme e alerta perdido por ponto | seção 2 | backend (testes) | médio | `pronto` | — |

### Fase 1 — Correções antialarmismo de baixo custo

| ID | Item | Origem | Camada | Esforço | Status | Depende de |
| :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| B-02 | Avisos INMET só contam dentro da janela `inicio`–`fim` | A1 / C2 | backend | baixo | `pronto` | — |
| B-03 | Avisos INMET só contam se relacionados a chuva/alagamento | A2 / C3 | backend | baixo | `pronto` | — |
| B-04 | Textos em escala de horas ("nas próximas horas") e linguagem proporcional por nível (ATENÇÃO fala em chuva, não em alagamento) | C1 / C6 | backend | baixo | `pronto` | — |
| B-05 | Corroboração: nenhum sinal isolado acima de ATENÇÃO | A3 / A6 / A8 / C4 | backend | médio | `pronto` | — |
| B-06 | Estabilidade: subir após ciclos consecutivos, descer com histerese. **Primeira versão em memória** (pontos consultados, perde-se no reinício); **versão completa** guardada e alimentada pelo monitoramento (B-39) | A7 / C7 | backend | médio | `pronto` (v1) / `item` (completa) | B-39 (completa) |
| B-07 | Mancha só com evidência local: tratar a mancha presumida na via alvo e em áreas GeoSampa sem evidência | D8 / D10 / A5 / G8 / R5 / C6 | backend + frontend | médio | `decisão` | DEC-12 |

### Fase 2 — Paridade catálogo × clique livre (base do serviço de preparação de pontos)

| ID | Item | Origem | Camada | Esforço | Status | Depende de |
| :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| B-08 | Via alvo pela **distância até a linha**, ignorando vias sem nome e agrupando as pistas do mesmo corredor | docs/09 §6 | backend | médio | `pronto` | — |
| B-09 | **Tabela global de apelidos** (números por extenso, abreviações, títulos) para o casamento com o CGE | docs/09 §4, §6 | backend | baixo–médio | `pronto` | — |
| B-10 | Aviso visível quando a geometria viária falha (em vez de peça sem mancha em silêncio) | docs/09 §6, D17 | backend + frontend | baixo | `pronto` | — |
| B-11 | Snapshot GeoSampa local para os pontos curados | G4 | backend | baixo | `pronto` | — |
| B-12 | Extração de vias sem filtro por nome, com raio de influência ampliado e ruas residenciais | D1 / D2 / D6 / R3 | backend | médio | `decisão` | DEC-10 |
| B-37 | **Seed dos 7 pontos curados no armazenamento**, com dados exatamente como estão, marcados como revisados; teste de cena idêntica antes e depois; seed versionado no repositório | docs/09 §5.3 | backend | baixo–médio | `item` | B-36 |
| B-38 | **Salvar ponto pela tela** a partir de clique ou busca (ajuste da via alvo, nome, rascunho, origem/campanha) | docs/09 §5.4 | backend + frontend | médio | `item` | B-32, B-36 |

### Fase 3 — Base histórica de alagamentos

| ID | Item | Origem | Camada | Esforço | Status | Depende de |
| :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| B-13 | Coleta dos 5 anos do CGE + coleta diária (D-1) | docs/08 §4 | backend (script) | baixo | `investigação` | V-03, V-07 |
| B-14 | Localização das ocorrências CGE (por trecho, fallback por via marcado como aproximado, apoio SIGRC, tabela curada), com piloto nos bairros dos 7 pontos | docs/08 §4.1 | backend | **alto** | `item` / `decisão` | B-13, DEC-19 |
| B-15 | Agregação por trecho e endpoint `GET /v1/history/flooding?period=` | docs/08 §4.2 | backend | médio | `item` | B-14, B-36 |
| B-16 | Camada histórica discreta no Mapa Explorador (cinza, filtro 6m–5a, tooltip, legenda) | docs/08 §5 | frontend | médio | `item` / `decisão` | B-15, DEC-17 |
| B-17 | Tabela de pontos crônicos e peso histórico calculado (substitui `historicalRiskWeight` manual) | docs/05 §2, G6 | backend | médio | `item` | B-14 |

### Fase 4 — Vizinhança e risco por via

| ID | Item | Origem | Camada | Esforço | Status | Depende de |
| :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| B-18 | Ocorrências CGE ao vivo posicionadas (reaproveita B-14) | R1 / D3 | backend | médio | `item` | B-14 |
| B-19 | Vizinhança por distância, sem filtro por zona CGE | R2 / D4 / D5 / A4 / C5 | backend | médio | `item` / `decisão` | B-18, DEC-10 |
| B-20 | Risco por via (estado próprio por via; severidade da cena = máximo, preservando a origem) | R4 / D7 | backend | médio–alto | `item` / `decisão` | B-19, DEC-11 |
| B-21 | GeoSampa graduado na decisão (manchas 5/25/100, proporção da via na mancha) | G1 / G2 / G9 | backend | médio | `investigação` | V-02 |
| B-22 | Recorte do trecho baixo da via (não pintar o segmento OSM inteiro). Recorte geométrico na etapa 2, desenho na etapa 5 | R6 / D11 / G3 | backend + frontend | médio | `item` | B-21 |
| B-23 | Nível **"provável"**: chuva observada sobre ponto crônico / trecho suscetível | docs/05 §4, docs/07 §3 | backend | médio | `item` / `decisão` | B-17, B-21, DEC-15 |
| B-24 | Editorial com vias afetadas, orientação de desvio e estado normal correto | R7 / R8 / R9 / D12 / D13 / D14 | backend | médio | `item` / `decisão` | B-20, DEC-14 |
| B-25 | Payload de vizinhança em `/v1/player/scene` + `backend/API.md` + aba Técnico | R13 | backend + frontend | médio | `item` | B-20 |
| B-26 | Vizinhas nos feeds `/v1/alerts` e `/feed.xml` | docs/04 §4 | backend | médio | `decisão` | DEC-08, B-20 |

### Fase 5 — Linguagem visual

| ID | Item | Origem | Camada | Esforço | Status | Depende de |
| :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| B-27 | Dois eixos independentes (tipo: risco → provável → confirmado; grau dentro de cada tipo), sem multiplicar pela severidade da cena | R10 / D9 / D18–D22 | frontend (+ backend) | médio | `item` / `decisão` | B-20, B-23, DEC-13 |
| B-28 | Legenda compacta na peça (9:16, 16:9 e Player Limpo) | R10b / D23 | frontend | baixo | `item` | B-27 |
| B-29 | Rótulos nas vias afetadas e indicador de ocorrências fora do quadro | R11 / R12 / D15 / D16 / D17 | frontend | médio | `item` | B-25 |

### Fase 6 — Cadastro e importação dos pontos da campanha

| ID | Item | Origem | Camada | Esforço | Status | Depende de |
| :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| B-30 | Modelo de planilha + roteiro da conversa técnica com a exibidora | docs/09 §3 | produto | baixo | `aprovação` | DEC-01 |
| B-31 | Importação, validação, relatório de pendências e **processamento em lote** (fila com intervalo e retomada) | docs/09 §4 (etapa 1), §4.1 | backend | médio | `aprovação` / `item` | DEC-01, B-30, B-32 |
| B-32 | Serviço único de preparação de pontos (etapas 2–6), usado também pelo clique livre. **Executado na etapa 2** (seção 2) | docs/09 §4, §4.1 | backend | alto | `item` | B-08, B-09, B-11, B-12 |
| B-33 | **Revisão em lote** (lista com filtro por status e pendência) e publicação por campanha. Armazenamento, status e versões vêm de B-36/B-38 | docs/09 §4 (etapas 7–8) | backend + frontend | médio | `aprovação` / `item` | DEC-01, DEC-07, B-36, B-38 |
| B-34 | Frontend escalável: contador dinâmico, agrupamento de marcadores e busca | docs/09 §4 | frontend | médio | `decisão` | DEC-03 |

> B-32 pode começar antes da aprovação, porque também resolve a paridade do clique livre.

### Fase 7 — Monitoramento e operação da campanha

| ID | Item | Origem | Camada | Esforço | Status | Depende de |
| :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| B-39 | **Monitoramento contínuo** dos pontos salvos dentro do backend (variáveis de ambiente, ciclo de 5 min, só mudanças de estado e resumo diário, registro de períodos sem monitoramento, retomada conservadora, linha do tempo do ponto na API) | docs/09 §5.5 | backend | médio | `item` | B-36, B-37 |
| B-40 | **Controle operacional**: forçar um ponto ao estado normal, pausar alertas, corrigir textos sem nova versão; aviso à equipe quando uma fonte falha | docs/09 §5.6 | backend + frontend | médio | `item` | B-39 |
| B-41 | **Relatório de fim de campanha** a partir do registro do monitoramento (alertas por ponto, antecedência em relação ao CGE, confirmações) | docs/09 §5.6 | backend | baixo–médio | `item` | B-39 |
| B-42 | **Calibração antes da estreia**: rodar temporadas de chuva anteriores (base histórica + cenários de referência) e ajustar limiares | docs/09 §5.6 | backend | médio | `item` / `decisão` | B-13, B-35, B-20, DEC-21 |

### Evolução futura (fora do escopo atual)

| ID | Item | Origem | Depende de |
| :--- | :--- | :--- | :--- |
| F-01 | Geração de imagem/vídeo no servidor por ponto, com **data de validade obrigatória** | docs/09 §7 | DEC-02 |
| F-02 | Fontes de confirmação e antecipação pagas ou por parceria (Waze for Cities, TomTom/HERE, Tomorrow.io, CEMADEN, SAISP) | docs/05 §3 | DEC-05, DEC-06, V-04, V-05 |
| F-03 | Rotas alternativas (Google Routes / OSRM) | docs/04 §5 | — |
| F-04 | Migração para PostGIS (dispensável para a campanha de até 4 meses) | docs/03 §5, docs/09 | DEC-18 |
| F-05 | **Base de trechos da cidade inteira**: cruzar uma vez a malha viária de SP com as manchas do GeoSampa (488 mil polígonos na de 25 anos e 647 mil na de 100 anos, em 27/11/2026), gerando atributo por trecho; elimina Overpass e GeoSampa em tempo de consulta. Variante incremental: cache persistente por quadrícula | docs/09 §5.6 | — |

---

## 4. Mapa de Equivalência (itens repetidos entre documentos)

| Problema | Identificadores de origem | Item do backlog |
| :--- | :--- | :--- |
| Mancha presumida na via alvo / área GeoSampa sem evidência | D8, D10, A5, G8, R5, C6 | B-07 |
| Vizinhança por zona CGE em vez de distância | D4, D5, A4, C5, R2 | B-19 |
| Pintar a via inteira em vez do trecho | D11, G3, R6 | B-22 |
| Risco presumido indistinguível de ocorrência real | D9, D18–D22, R10 | B-27 |
| GeoSampa fora da decisão / só binário | G1, G2, G9 | B-21 |
| Peso histórico manual | G6, docs/05 §2 | B-17 |

---

## 5. Suposições Explícitas

| Suposição | Usada em | Confirmada por |
| :--- | :--- | :--- |
| Volume de dezenas (não milhares) de pontos na primeira campanha | B-33, B-34 | DEC-03 |
| Entrega da peça em HTML5 ao vivo | Todo o Player | DEC-02 |
| Camada de armazenamento em JSON ou SQLite basta para a PoC e para a campanha | B-36 e dependentes | DEC-18 |
| Campanha de até 4 meses, com pontos fixos e visualização fixa por ponto | Seção 2.7, F-04, F-05 | DEC-21 |
| O replay histórico é ferramenta de desenvolvimento e testes, não funcionalidade para o cliente | B-35, B-42 | — |
| A camada SIGRC guarda só o ano corrente | B-01 | V-03 |

---

## 6. Decisões Pendentes

### 6.1 Cliente / negócio

| ID | Decisão | Bloqueia | Origem |
| :--- | :--- | :--- | :--- |
| DEC-01 | Aprovação do projeto e envio da lista de pontos | B-30, B-31, B-33 | docs/09 |
| DEC-02 | Os players da exibidora aceitam HTML5 + WebGL + rede aberta, ou só imagem/vídeo via CMS? | F-01; suposição de entrega | docs/01, docs/09 |
| DEC-03 | Volume de pontos da campanha | B-34; viabilidade da revisão ponto a ponto | docs/09 |
| DEC-04 | O inventário da exibidora tem coordenadas e face/sentido das telas? | Qualidade de B-31/B-32 | docs/09 |
| DEC-05 | Caminho para parcerias institucionais (Waze for Cities, CEMADEN, SAISP) | F-02 | docs/05 |
| DEC-06 | Orçamento para APIs pagas (incidentes de tráfego, nowcasting) | F-02 | docs/05 |
| DEC-07 | Quem revisa os pontos e qual o prazo entre receber a lista e publicar | B-33 | docs/09 |
| DEC-08 | Os feeds JSON/RSS também passam a incluir as vias vizinhas? | B-26 | docs/04 |
| DEC-09 | O que a tela exibe no estado "sem risco" (campanha normal ou nada) | Integração com o CMS, F-01, etapa 6 | docs/09 §7 |
| DEC-20 | Hospedagem do backend ligada 24 h durante os 4 meses da campanha (não bloqueia o desenvolvimento local) | Demonstração ao vivo, piloto, estreia | docs/09 §5.5 |
| DEC-21 | Em que meses do ano a campanha roda (chuvas fortes de SP concentradas de dezembro a março) | B-42; peso do estado "sem risco" | docs/09 §5.6 |

### 6.2 Equipe

| ID | Decisão | Bloqueia | Origem |
| :--- | :--- | :--- | :--- |
| DEC-10 | Raio de influência ("vizinha relevante") | B-12, B-19 | docs/04 §4 |
| DEC-11 | Peso alvo × vizinhas na severidade da cena | B-20 | docs/04 §4 |
| DEC-12 | Manter a mancha presumida no alvo sem evidência? (remover / estilo "presumido" / só no nível 3) | B-07 | docs/04 §4 |
| DEC-13 | Codificação visual risco × provável × confirmado e animação por tipo. **Proposta registrada** (vermelho só para confirmado; risco e provável em azul; ícone e animação por tipo), pendente de validação em quadro real | B-27 | docs/04 §3.4.1, §4 |
| DEC-14 | Quantas vias citar no texto da peça | B-24 | docs/04 §4 |
| DEC-15 | Como exibir o "provável" em relação ao confirmado. **Proposta registrada** (azul intenso, borda tracejada, ícone de gota e pulso moderado), pendente de validação | B-23, B-27 | docs/05 §6, docs/04 §3.4.1 |
| DEC-16 | Qual fonte prevalece quando colaborativo e CGE divergem | F-02 | docs/05 §6 |
| DEC-17 | Referência temporal da camada histórica no modo Histórico (hoje ou data do replay) | B-16 | docs/08 §7 |
| DEC-18 | Persistência: JSON ou SQLite na camada de armazenamento única (PostGIS só como evolução futura). **Decidir na etapa 0** | B-36 e dependentes (B-01, B-06 completa, B-15, B-37 a B-39), F-04 | docs/08 §7, docs/09 §5.2, §8 |
| DEC-19 | Método de localização das ocorrências CGE (geocodificação, tabela curada, combinação) | B-14 | docs/05 §2, docs/08 §4.1 |

---

## 7. Investigações de Validação

| ID | Investigação | Desbloqueia | Origem |
| :--- | :--- | :--- | :--- |
| V-01 | Medir o atraso real de registro do CGE num dia de chuva (cópias a cada 5 min) | Priorização de F-02 e B-23 | docs/05 §5 |
| V-02 | Confirmar a semântica de `mancha_inundacao_5/25/100` e `area_inundavel` nos metadados | B-21 | G9, docs/08 |
| V-03 | Verificar a retenção da camada SIGRC e até quantos anos o CGE mantém consulta (`dataBusca`) | B-01, B-13 | docs/08 §7 |
| V-04 | Testar a cobertura real de alagamentos em SP no TomTom (e HERE) na cota gratuita | F-02 | docs/05 §5 |
| V-05 | Verificar cobertura, resolução e termos da REDEMET e do RainViewer | F-02 | docs/05 §3.2 |
| V-06 | Verificar se o SP156 (dados abertos) tem o serviço de enchente com endereço georreferenciado | Composição da base em B-13/B-14 | docs/08 §3.3 |
| V-07 | Verificar termos de uso para coleta automatizada e reuso comercial do CGE e do GeoSampa | B-13 | docs/08 §7 |
| V-08 | Medir o truncamento das consultas ao GeoSampa (limite de 500 polígonos por consulta) em qualquer ponto, não só nos 7 curados | B-11, B-21, B-32 | docs/07 §4 |

---

## 8. Fluxo de Dependências (resumo)

```mermaid
flowchart LR
  B01[B-01 Cópias Defesa Civil via GeoSampa] --> B14
  B35[B-35 Cenários de referência] -.mede.-> B20
  B36[B-36 Armazenamento] --> B37[B-37 Seed dos 7 pontos] --> B39[B-39 Monitoramento contínuo]
  B36 --> B38[B-38 Salvar ponto pela tela]
  B39 --> B40[B-40 Controle operacional]
  B39 --> B41[B-41 Relatório da campanha]
  B35 --> B42[B-42 Calibração]
  V03[V-03 Retenção] --> B13
  V07[V-07 Termos] --> B13
  B13[B-13 Coleta CGE] --> B14[B-14 Localização]
  B14 --> B15[B-15 Endpoint histórico] --> B16[B-16 Camada Explorador]
  B14 --> B17[B-17 Pontos crônicos]
  B14 --> B18[B-18 Ocorrências posicionadas] --> B19[B-19 Vizinhança por distância] --> B20[B-20 Risco por via]
  V02[V-02 Semântica GeoSampa] --> B21[B-21 GeoSampa graduado] --> B22[B-22 Trecho baixo]
  B17 --> B23[B-23 Provável]
  B21 --> B23
  B20 --> B24[B-24 Editorial]
  B20 --> B25[B-25 Payload] --> B29[B-29 Rótulos]
  B20 --> B27[B-27 Dois eixos]
  B23 --> B27 --> B28[B-28 Legenda]
  B08[B-08 Via alvo] --> B32[B-32 Serviço de preparação]
  B09[B-09 Apelidos] --> B32
  B11[B-11 Snapshot GeoSampa] --> B32
  B12[B-12 Vias sem filtro] --> B32
  B32 --> B33[B-33 Revisão e publicação]
  B32 --> B38
```
