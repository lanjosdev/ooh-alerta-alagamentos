# 10 — Roadmap e Backlog Consolidado

> **Status:** Documento vivo — **ponto de entrada para planos de implementação**. Revisar sempre que uma decisão for tomada ou uma investigação concluída.
> **Última revisão:** 08/12/2026: registrado o **replay do motor** (B-52), que mostra um dia passado como o monitoramento ao vivo o teria mostrado (fiel desde 30/11/2026 pelo que o coletor gravou, aproximado antes), e a previsão emitida para todos os pontos salvos (B-53). Também em 08/12/2026: a **altura da água** fica fora do motor. A profundidade modelada do GeoSampa não entra no grau (§5), e a única medição real nas vias, a dos sensores do Sistema Urano (SMSUB), não tem acesso público e ficou como fonte futura no F-02 e na DEC-05. Revisão anterior, 02/12/2026: decidido o **visual por trecho, sem distinção de papel**. A via alvo e as vizinhas são desenhadas pelos mesmos critérios de tipo e grau, sem destaque próprio para a via alvo; o único marcador do ponto é o pin "você está aqui" ([docs/11 §4.1](./11-matriz-decisao-motor-risco.md)). Entra no B-27 e na DEC-13. Revisão anterior, 01/12/2026: **etapa 2 concluída** (B-08, B-09, B-11, B-12, B-21, B-22 recorte, B-32, B-37 e B-38 entregues; B-10 em versão mínima). Raio de proximidade provisório de 300 m. Revisão anterior, 30/11/2026: incorpora as três rodadas de auditoria da documentação do motor de risco. A **etapa 0 foi entregue**: DEC-18 decidida, B-36, B-43, B-01 e B-35 concluídos, e V-02, V-03, V-07, V-08 e V-09 respondidas. O V-01 segue em andamento.
> **Consolida:** [04](./04-escopo-alertas-vias-vizinhas.md) · [05](./05-avaliacao-fontes-tempo-real.md) · [06](./06-criterios-horizonte-e-antialarmismo.md) · [07](./07-avaliacao-geosampa-suscetibilidade.md) · [08](./08-escopo-base-historica-alagamentos.md) · [09](./09-escopo-cadastro-pontos-ooh.md) · [11](./11-matriz-decisao-motor-risco.md)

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
| `concluído` | Entregue. Os detalhes estão no documento de origem. |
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
| **0** | **Medição, armazenamento e coleta urgente** — **entregue em 30/11/2026** | B-36, B-43 (inclui B-01), B-35; investigações V-01, V-02, V-03, V-07, V-08, V-09 | Camada de armazenamento única definida, coletor da temporada de chuvas rodando (cópias da Defesa Civil, página de alagamentos do CGE e leituras das estações), dúvidas sobre as fontes resolvidas e um conjunto de dias reais com métricas definidas para testar. **Resultado:** SQLite nativo; coletor em operação desde 30/11/2026 (com avisos INMET e previsão emitida); 8 cenários com baseline; V-01 aguarda o primeiro dia de chuva coletado | — (DEC-18 decidida em 30/11/2026) |
| **1** | **Antialarmismo no motor atual** — **entregue em 30/11/2026** | B-02 a B-07 (B-06 na primeira versão; B-07 só remove a mancha sem evidência), B-47 (primeira versão, em memória), B-46 | Menos falso alarme já na próxima versão, sem mudar a arquitetura. **Resultado:** motor por classes de evidência, avisos INMET vigentes e de chuva, textos em horas, mancha só com ocorrência próxima e rotina de evidências em memória. Nos cenários, falsos alarmes caíram de 24 (em 33 episódios) para 0 (em 8), o cansaço de 10% para 4,2% e os acertos ficaram em 9 de 9 ([docs/11 §8.1](./11-matriz-decisao-motor-risco.md)). A queda do falso alarme vem sobretudo da proximidade provisória, que coincide com a regra das métricas | — (DEC-12 decidida em 30/11/2026) |
| **2** | **Trechos, suscetibilidade e pontos salvos** — **entregue em 01/12/2026** (PRs 2A a 2E) | B-08, B-09, B-12, B-11, B-21, B-22 (recorte, backend), B-32, B-37, B-38 | Cada cena passa a ter a lista de trechos (alvo e vizinhos) com a suscetibilidade graduada do GeoSampa; clique livre e catálogo usam o mesmo serviço de preparação; os 7 pontos vivem no armazenamento e novos pontos podem ser salvos pela tela. **Resultado até o 2D:** de 1.600 a 2.500 trechos por ponto curado, grau GeoSampa por trecho guardado no ponto, clique livre com o mesmo serviço e proximidade por corredor alvo + vias a até 300 m. Cenários: 10 de 10 acertos, 0 perdidos, 0 falsos alarmes e cansaço de 4,3% (uma ocorrência real a mais, [docs/11 §8.1](./11-matriz-decisao-motor-risco.md)). **2E:** pontos salvos pela tela (clique, busca ou coordenadas), com edição mínima e arquivamento | — (DEC-10 decidida em 30/11/2026) |
| **3** | **Base histórica e localização** | B-13, B-14 (piloto nos 7 pontos), B-15, B-17 | Ocorrências do CGE e da Defesa Civil posicionadas nos trechos, pontos crônicos e peso histórico calculado | DEC-19 |
| **4** | **Motor de evidência por trecho e monitoramento** — **entregue em 07/12/2026** (PRs 4A a 4F encadeados) | B-18, B-19, B-20, B-23, B-44, B-45, B-39 (com as versões completas do B-06 e do B-47) | Cada trecho recebe estado canônico (risco moderado/alto, provável ou confirmado), origem e validade, seguindo a matriz de decisão ([docs/11](./11-matriz-decisao-motor-risco.md)). Trechos em risco nunca elevam a cena acima de ATENÇÃO; o teto de cada ocorrência depende da qualidade da localização. Um motor só para Player e feeds. Os pontos salvos são avaliados continuamente, com linha do tempo de estados. **4A (B-18, B-19, teto por localização, régua por posição):** as ocorrências ao vivo são localizadas nos trechos pelo localizador v3, e a zona do CGE deixa de filtrar a proximidade. Na régua por posição, os falsos alarmes caíram de 6 para 0, os episódios de 9 para 3 e o cansaço de 231 para 229 passos (4,3%), com 3 de 3 acertos ([docs/11 §8.1](./11-matriz-decisao-motor-risco.md)). **4B (B-20):** estado e propensão de cada trecho no payload, nível pela função `decideSceneLevel` com o motivo da cena (`sceneDriver`) e os textos de ocorrência fora do raio e aproximada; métricas idênticas. **4C (B-23, B-44):** provável (trecho crônico + chuva forte medida agora na estação do trecho) leva a ALERTA com "CHUVA INTENSA AGORA"; o confirmado ganhou prazo de 6 h e rebaixamento com a estação sem chuva; métricas idênticas. **4D (B-45):** regiões, `by-coordinates` e feeds pelo mesmo motor (regiões com teto ATENÇÃO por ocorrência e descontinuadas pela DEC-25), `by-coordinates` com os trechos do ponto preparado a até 30 m, `simulate=` por trecho e indicador de cobertura na aba Técnico; métricas idênticas. **4E (B-47, B-06, B-48):** estado da rotina de evidências gravado a cada ciclo (migração v10), retomada conservadora de até 1 ciclo com a lacuna registrada, e os postos do CEMADEN na observação local; métricas idênticas. **4F (B-39):** monitoramento contínuo dos pontos salvos (migração v11), depois de cada ciclo da rotina de evidências, gravando só as mudanças de nível ou de origem, o resumo diário e cada execução; linha do tempo na API (`GET /v1/player/points/:id/timeline`) com as lacunas sem monitoramento; métricas idênticas | DEC-11 e DEC-15 (decididas em 03/12/2026), DEC-25 (07/12/2026) |
| **5** | **Saída na peça DOOH** | B-25, B-24, B-27, B-28, B-29, B-22 (desenho, frontend); B-51 (limpeza das regiões, DEC-25), na etapa 5 ou 6 | Mancha só nos trechos afetados, dois eixos visuais, legenda, rótulos nas vias e texto citando as vizinhas | DEC-13, DEC-14 |
| **6** | **Prontidão para a campanha** | B-42, B-40, B-41; B-30, B-31, B-33, B-34 (após aprovação) | Limiares calibrados com temporadas de chuva anteriores, controle operacional, relatório de fim de campanha e importação dos pontos oficiais | DEC-01, DEC-09, DEC-20, DEC-21 |
| ↳ | **Camada histórica no Explorador** | B-16 | Linhas cinzas com filtro de 6 meses a 5 anos (uso interno, prioridade baixa) | DEC-17 |

### 2.3 Ordem e paralelismo

- **As etapas 0 e 1 começam já e andam em paralelo.** A etapa 1 é a vitória mais rápida contra o alarmismo e não depende de nada novo.
- **A etapa 2 pode começar junto com a 1.** Ela só toca na geometria e no GeoSampa, não na lógica de alerta.
- **A etapa 3 está liberada:** V-03 e V-07 foram respondidas em 30/11/2026. A autorização formal do CGE para uso comercial (DEC-23) não bloqueia a coleta para uso interno. O B-14 é o item de maior risco, por isso o piloto nos 7 pontos vem antes de expandir para a cidade toda.
- **A etapa 4 precisa da etapa 2 e só em parte da etapa 3.** O B-20 começa com a localização aproximada (por nome da via, exibida como rótulo e não como mancha); o B-14 aumenta a precisão depois, sem bloquear o motor. É o coração da aplicação.
- **A etapa 5** desenha o que a etapa 4 decide. O B-16 pode correr em paralelo assim que o B-15 existir.
- **A etapa 6 fecha a prontidão para a estreia.** A calibração (B-42), o controle operacional (B-40) e o relatório (B-41) não dependem da aprovação; a importação dos pontos oficiais (B-30, B-31, B-33, B-34) sim.
- **Cada etapa é medida contra os cenários de referência (B-35):** falso alarme e alerta perdido não podem piorar em relação à etapa anterior, com as métricas definidas no [docs/11 §8](./11-matriz-decisao-motor-risco.md).
- **Temporada de chuvas (iniciada em dezembro):** o coletor (B-43) está em operação desde 30/11/2026, antes do motor novo e sem esperar o desenho da rotina de evidências (B-47). Ele só coleta enquanto estiver rodando (desenvolvimento local, sem servidor 24 h), e os períodos sem coleta ficam registrados. A rotina de operação está no [docs/12](./12-operacao-local-coletor.md). Cada dia sem coletar é dado de campo perdido para o B-35 e o B-42.

### 2.4 Ajustes de agrupamento

- **B-08, B-09 e B-12 viram fundação** (etapa 2), e não apenas "paridade com o clique livre": a via alvo correta e as vizinhas sem filtro por nome são pré-requisito do motor por trecho. A paridade com o clique livre vem como consequência.
- **B-22 é dividido em dois momentos:** o recorte geométrico do trecho entra na etapa 2 (backend) e o desenho, na etapa 5 (frontend).
- **A DEC-18 (persistência) sobe para a etapa 0.** B-01 (cópias da Defesa Civil) e B-06 (estabilidade) já precisam guardar estado; uma camada de armazenamento única (B-36) evita que cada etapa invente sua forma de salvar.
- **B-32 (serviço único de preparação) sobe para a etapa 2** e deixa de depender da aprovação: resolve a paridade com o clique livre e é a base dos pontos salvos e da importação.
- **B-06 é dividido em duas versões:** em memória na etapa 1; completa na etapa 4. **A estabilidade é guardada por evidência** (estação, ocorrência, célula de previsão), não por ponto, para que clique livre e pontos salvos se comportem igual ([docs/11 §6](./11-matriz-decisao-motor-risco.md)). Ela roda dentro da rotina de evidências (B-47). O monitoramento por ponto (B-39) serve à linha do tempo e ao relatório.
- **Coleta separada do motor:** o coletor bruto (B-43) é urgente e simples; a rotina de evidências (B-47), que aplica intensidade recente, quarentena e estabilidade, acompanha o B-06 nas etapas 1 e 4. Assim a coleta não espera o desenho da estabilidade.
- **B-07 na etapa 1 só remove a mancha sem evidência.** O contorno ou hachura do risco depende da validação visual (DEC-13) e é desenhado na etapa 5 (B-27), evitando retrabalho.
- **A matriz de decisão ([docs/11](./11-matriz-decisao-motor-risco.md)) é pré-requisito da etapa 4:** classes de evidência, estado por trecho, validade, nível da cena (com os 4 níveis, incluindo CRÍTICO) e saída na peça.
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
| B-36 | **Camada de armazenamento única** usada por pontos, estados do monitoramento, cópias da Defesa Civil e base histórica, com contrato de repositório. **Entregue:** SQLite nativo (`node:sqlite`), WAL, migrações versionadas e repositórios em `src/repositories/sqlite/` ([`backend/docs/architecture.md` §3.1](../backend/docs/architecture.md)) | docs/09 §5.2 | backend | médio | `concluído` | — |
| B-43 | **Coletor da temporada de chuvas** (dados brutos): leituras periódicas das estações CGE (base de V-09 e da calibração), cópias da página de alagamentos do CGE (mede o atraso de registro e de encerramento, V-01) e cópias da camada da Defesa Civil (B-01). Não decide nada: só guarda. **Entregue:** `npm run collect:season`, em operação desde 30/11/2026. Inclui avisos INMET e previsão emitida para os 7 pontos, registro dos períodos sem coleta (`collect:status`) e relatório do V-01 (`report:cge-latency`) | docs/11 §6, docs/05 §5 | backend (script) | baixo | `concluído` | — |
| B-01 | **Salvar cópias periódicas das camadas de ocorrência da Defesa Civil publicadas no GeoSampa** (WFS: `risco_ocorrencia_alagamento`, `risco_ocorrencia_inundacao`), deduplicando por camada e `cd_identificador`. O WFS guarda só o ano corrente, com carga mensal em bloco (V-03): cada carga perdida é dado que não volta. **Entregue** dentro do B-43 (a cada 6 h) | docs/08 §3.2, §6 | backend (script) | baixo | `concluído` | — |
| B-35 | **Cenários de referência**: conjunto de dias reais (com alagamento registrado, secos com aviso INMET, de chuva sem ocorrência) rodados via replay como teste de regressão, medindo acerto, falso alarme (só onde o CGE monitora), alerta perdido, antecedência e **cansaço de alerta** por ponto ([docs/11 §8](./11-matriz-decisao-motor-risco.md)). **Entregue:** 8 dias com baseline (9 ocorrências próximas, 0 perdidas, 24 falsos alarmes em 33 episódios de alerta, cansaço de 10%) e valores provisórios ([docs/11 §8.1](./11-matriz-decisao-motor-risco.md)). Baseline regravada ao fechar a etapa 1 (0 falsos alarmes em 8 episódios, cansaço de 4,2%). **Régua trocada no PR 4A (07/12/2026):** o Y passa a ser a ocorrência localizada no trecho a até 300 m ("Y por posição"), e o Y por nome fica só informativo. A baseline foi regravada com 3 ocorrências, 3 acertos e 0 falsos alarmes em 3 episódios. "Seco com aviso INMET" entra quando houver avisos coletados | seção 2, docs/11 §8 | backend (testes) | médio | `concluído` (calibração pela DEC-22) | — |
| B-48 | **Coletar o JSON público do CEMADEN** no coletor da temporada: 79 postos na capital, leitura a cada 10 min, sem cadastro. Dobra a densidade da rede de chuva observada, mas o endpoint não traz coordenadas (é preciso obtê-las uma vez). **Entregue em 30/11/2026:** fonte `cemaden-stations` (10 min, tabela `cemaden_readings`, uma linha por medição) e catálogo dos 79 postos com coordenadas, gerado da camada do mapa interativo (`npm run cemaden:stations`). Cerca de 24 postos estão parados há meses. Entra na rotina de evidências (B-47 completa) e na calibração (B-42). **Na rotina desde o PR 4E:** a rotina lê as medições gravadas pelo coletor, sem nova chamada ao CEMADEN. O posto só manda a cada 10 min quando chove (sem chuva, uma por hora), então medição ausente vale como sem chuva. A intensidade é a soma numa janela de 30 min terminada 10 min antes do ciclo, com a mesma quarentena e estabilidade do CGE. No banco real, 53 postos ativos no primeiro ciclo, e a Av. do Estado passou a ter observação pelo posto Ipiranga (2,1 km). A Roberto Marinho continua sem estação a até 4 km (Vila Clementino a 4,04 km) | docs/05 §2.1 | backend (script) | baixo | `concluído` | — |

### Fase 1 — Correções antialarmismo de baixo custo

| ID | Item | Origem | Camada | Esforço | Status | Depende de |
| :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| B-02 | Avisos INMET só contam dentro da janela `inicio`–`fim`. **Entregue:** vigência checada no momento da avaliação (`inEffect`); avisos fora da janela seguem só na aba técnica | A1 / C2 | backend | baixo | `concluído` | — |
| B-03 | Avisos INMET só contam se relacionados a chuva/alagamento. **Entregue:** `rainRelated` pelo tipo do evento (chuvas intensas, acumulado de chuva, tempestade, alagamento, inundação) | A2 / C3 | backend | baixo | `concluído` | — |
| B-04 | Textos em escala de horas ("nas próximas horas") e linguagem proporcional por nível (ATENÇÃO fala em chuva, não em alagamento). **Entregue** na peça, nos feeds e no Player, por nível e origem da evidência | C1 / C6 | backend | baixo | `concluído` | — |
| B-05 | Corroboração por **classes de evidência**: nenhum sinal isolado acima de ATENÇÃO; dois modelos não somam; dado estático só qualifica. **Entregue:** modelo + observação local leva a ALERTA; ocorrência só eleva quando **próxima** (via da cena ou bairro da região, na mesma zona do CGE), regra provisória até o B-19; INMET "Perigo Potencial" só reforça o texto (decidido em 30/11/2026). **Desde o PR 4A (07/12/2026),** na cena a ocorrência só eleva quando localizada no trecho a até 300 m; CRÍTICO exige intransitável no trecho (DEC-11) | A3 / A6 / A8 / C4 | backend | médio | `concluído` | — |
| B-46 | Chuva observada pela **intensidade recente** (`recentDeltaMm`, com decaimento) em vez do acumulado do período. O `recentDeltaMm` só existe com leituras anteriores da mesma estação, por isso depende da rotina de evidências (B-47). **Entregue:** janela de ~15 min com zeramento tratado, meia-vida de 15 min, "chuva forte" ≥ 15 mm/h e estação até 4 km (valores provisórios) | A9 / C9 | backend | baixo–médio | `concluído` (calibração pela DEC-22) | B-47 |
| B-47 | **Rotina de evidências da cidade** dentro do backend: a cada ciclo lê estações, ocorrências e previsões; calcula a intensidade recente; aplica a **quarentena de leituras implausíveis**; guarda o estado estável **por evidência** (B-06). Primeira versão em memória (etapa 1); completa e guardada no armazenamento (etapa 4). O B-39 só consome esse resultado por ponto. **Completa no PR 4E (07/12/2026):** migração v10 (`evidence_states`, `station_evidence_states`, `evidence_routine_runs`); estado gravado a cada ciclo numa transação; retomada só com estado de até 1 ciclo, senão as evidências são confirmadas de novo; cada ciclo registrado com `start_kind` e a lacuna (`gap_minutes`); postos do CEMADEN lidos do que o coletor gravou (B-48). No banco real, v10 aplicada depois do backup `data/backup-antes-v10.sqlite`, e o reinício 14 s depois registrou `retomada` | docs/11 §1, §6 | backend | médio | `concluído` | B-36 |
| B-06 | Estabilidade: subir após ciclos consecutivos, descer com histerese, **por evidência** (estação, ocorrência, célula de previsão), não por ponto. **Primeira versão em memória** (perde-se no reinício); **versão completa** guardada pela rotina de evidências (B-47) | A7 / C7, docs/11 §6 | backend | médio | `concluído` (previsão 10/30 min, INMET 0/30 min, estação 10/30 min de confirmação/permanência; ocorrências fora. **Completa no PR 4E:** o estado é gravado pela rotina e restaurado no reinício, só as evidências observadas nas últimas 2 h) | B-47, B-36 |
| B-07 | Mancha só com evidência local: **remover** a mancha de água na via alvo e em áreas GeoSampa sem evidência. O contorno ou hachura do risco fica para o B-27 (etapa 5), após a validação visual. **Entregue** no backend (`riskIntensity > 0` só com ocorrência próxima na via); o frontend já desenhava só `riskIntensity > 0` e não mudou | D8 / D10 / A5 / G8 / R5 / C6 | backend + frontend | baixo–médio | `concluído` | — (DEC-12 decidida) |

### Fase 2 — Paridade catálogo × clique livre (base do serviço de preparação de pontos)

| ID | Item | Origem | Camada | Esforço | Status | Depende de |
| :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| B-08 | Via alvo pela **distância até a linha**, ignorando vias sem nome e agrupando as pistas do mesmo corredor. **Entregue:** `anchorTargetCorridor` (`src/services/points/`), função pura com confiança `ok` (≤ 30 m), `incerto` (≤ 150 m) ou `sem_via` e lista de candidatos; ignora vias sem nome, "Via sem nome", `service` e alças sem nome. O clique livre usa a âncora para marcar as pistas da via alvo e para o título; ancorar os 7 pontos curados dá o mesmo corredor da curadoria (teste de paridade) | docs/09 §6 | backend | médio | `concluído` | — |
| B-09 | **Tabela global de apelidos** (números por extenso, abreviações, títulos) para o casamento com o CGE. **Entregue:** `normalizeStreetName` converte cardinais por extenso até 9999 em dígitos ("Vinte e Três de Maio" → "23 DE MAIO"); `GLOBAL_STREET_ALIASES` e `expandStreetAliases` (`src/utils/street-aliases.ts`) reúnem os nomes de um mesmo corredor (Roberto Marinho/Água(s) Espraiada(s), Marginais, Radial Leste) e entram em `collectSceneStreetNames` (nível da cena) e no casamento de cada via com o CGE (`matchedCge`, mancha). Cenários sem mudança (9/9, 0 falsos alarmes, cansaço de 4,2%) | docs/09 §4, §6 | backend | baixo–médio | `concluído` | — |
| B-10 | Aviso visível quando a geometria viária falha (em vez de peça sem mancha em silêncio). **Versão mínima entregue (PR 2D):** sem vias carregadas, a peça em NORMAL diz "VIAS INDISPONÍVEIS NO MOMENTO" em vez de "TRÂNSITO LIVRE • SEM ALAGAMENTOS", os demais níveis ganham o aviso no texto, e o frontend não troca o título pelo rótulo do mapa. Encontrado ao conferir cliques ao lado da Radial Leste com o Overpass público fora do ar. **Falta:** uma alternativa para casar ocorrências sem as vias (ex.: rótulo da via clicada ou extrato local do OSM) | docs/09 §6, D17 | backend + frontend | baixo | `concluído` (versão mínima) / `item` (alternativa sem vias) | — |
| B-11 | Snapshot GeoSampa local para os pontos curados. Deve paginar (`startIndex`) ou pré-calcular por atributos: o limite de 500 trunca a mancha de 25 anos em 4 dos 7 pontos (V-08, [docs/07 §4.1](./07-avaliacao-geosampa-suscetibilidade.md)). **Entregue (PR 2C):** `GeoSampaWfsProvider.getFloodCells(bbox, período)` lê as manchas de 5, 25 e 100 anos sem truncamento (páginas de 1.000 por `startIndex` até `numberMatched`, em paralelo com limite, só geometria e profundidade máxima, orçamento de tempo e status `completo` / `parcial` / `erro`) e `npm run geosampa:measure` mede a cobertura na área avaliada de ~1,5 km (até 20.473 células, 21 páginas, ~4 s). Guardar o resultado por ponto fica com o serviço de preparação (B-32). **Etapa 2D:** a suscetibilidade por trecho fica guardada na preparação de cada ponto (revisão 2 dos curados); a cena não consulta o WFS ao vivo | G4 | backend | baixo | `concluído` | — |
| B-12 | Extração de vias sem filtro por nome, com raio de influência ampliado e ruas residenciais. Conjunto definido pela DEC-10: quadro da câmera fixa + 500 m, todas as vias com nome. **Entregue (PR 2D):** `getNamedRoadsInBbox` (Overpass, `["name"]`, inclusive residential e living_street) e recorte real na área avaliada, que é a união dos quadros 16:9 e 9:16 (reproduzindo o `fitBounds` do frontend) + 500 m. De 1.600 a 2.500 trechos por ponto curado. O quadro visível é maior que o estimado na DEC-10 (2,2 a 3,4 km de lado, [docs/11 §5](./11-matriz-decisao-motor-risco.md)) | D1 / D2 / D6 / R3 | backend | médio | `concluído` | — (DEC-10 decidida) |
| B-37 | **Seed dos 7 pontos curados no armazenamento**, com dados exatamente como estão, marcados como revisados; teste de cena idêntica antes e depois; seed versionado no repositório. **Entregue:** migração v3 com `ooh_points` e `ooh_point_revisions`, API lendo do SQLite e cena idêntica nos 8 cenários (baseline sem mudança) | docs/09 §5.3 | backend | baixo–médio | `concluído` | B-36 |
| B-38 | **Salvar ponto pela tela** a partir de clique ou busca (ajuste da via alvo, nome, rascunho, origem/campanha). **Entregue (PR 2E):** salvar por clique, busca ou coordenadas coladas ("lat, lon"); `POST/PATCH/DELETE /v1/player/points`. **Escopo ampliado em 01/12/2026** com edição mínima (nome e campanha sem nova preparação; coordenadas com nova preparação e nova escolha da via alvo) e **arquivar** em vez de excluir (migração v5, `archived_at`), só para pontos de origem `tela` (os 7 curados ficam protegidos). Editar via alvo e câmera, revisão e publicação ficam no B-33 | docs/09 §5.4 | backend + frontend | médio | `concluído` | B-32, B-36 |

### Fase 3 — Base histórica de alagamentos

| ID | Item | Origem | Camada | Esforço | Status | Depende de |
| :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| B-13 | Coleta dos 5 anos do CGE + coleta diária (D-1). O `dataBusca` vai até 2005 e volta para hoje em data inválida: conferir a data devolvida (V-03). **Entregue (PR 3A, 02/12/2026):** migração v6 (`cge_history_days`, `cge_history_occurrences`, com HTML bruto comprimido), script retomável `npm run history:collect-cge` (2,5 s entre chamadas, data devolvida conferida) e fonte `cge-history` no coletor (D-1 e os últimos 7 dias até a cópia final, depois das 06:00 do dia seguinte). Operação no [docs/12 §5.1](./12-operacao-local-coletor.md) | docs/08 §4 | backend (script) | baixo | `concluído` (uso comercial depende da DEC-23) | — |
| B-14 | Localização das ocorrências CGE (por trecho, fallback por via marcado como aproximado, apoio SIGRC, tabela curada), com piloto nos bairros dos 7 pontos. **Entregue (PR 3B, 02/12/2026), método da DEC-19:**<br>• cruzamento da via com a referência na geometria guardada dos pontos preparados (≤ 40 m, sem rede), "meio do túnel" e tabela curada versionada; o resto fica `aproximada` (sem posição) ou `fora_do_piloto`;<br>• casamento tolerante de nomes (`src/utils/street-match.ts`), separado do motor;<br>• posições na migração v7 (`cge_occurrence_locations`), `npm run history:locate` e `npm run history:locate-report` (taxa de não localizadas por ponto e bairro);<br>• nos 5 anos, com o localizador calibrado (v2: cruzamento até 100 m; acima de 150 m fica fora do piloto; v3: em outra zona do CGE vale o cruzamento resolvido na geometria, e o casamento de uma palavra ficou mais rígido): **755 ocorrências na área dos pontos, 659 no trecho, não localizadas 12,7%**. A tabela curada ficou vazia porque só sobram pares de número, sem repetição relevante ([docs/08 §4.1.2](./08-escopo-base-historica-alagamentos.md)) | docs/08 §4.1 | backend | **alto** | `concluído` (piloto nos 7 pontos) | B-13, DEC-19 |
| B-15 | Agregação por trecho e endpoint `GET /v1/history/flooding?period=`. **Entregue (PR 3C, 02/12/2026):** unidade "dia com alagamento no trecho", em que CGE localizado e SIGRC a ≤ 30 m contam uma vez por dia ([docs/08 §7](./08-escopo-base-historica-alagamentos.md)); períodos 6m/1a/2a/3a/5a até ontem; aproximadas por via; taxa de não localizadas por ponto; migração v8 e `npm run history:aggregate`, que também roda na tarefa diária; contrato em [`backend/API.md`](../backend/API.md) | docs/08 §4.2 | backend | médio | `concluído` | B-14, B-36 |
| B-16 | Camada histórica discreta no Mapa Explorador (cinza, filtro 6m–5a, tooltip, legenda) | docs/08 §5 | frontend | médio | `item` / `decisão` | B-15, DEC-17 |
| B-17 | Tabela de pontos crônicos e peso histórico calculado (substitui `historicalRiskWeight` manual). **Entregue (PR 3D, 02/12/2026):**<br>• trecho **crônico** com ≥ 3 dias com alagamento em 5 anos (provisório, DEC-22), marcado em `GET /v1/history/flooding`;<br>• peso calculado `0,75 + 0,25 × min(1, dias/K)`, por ponto (dias-trecho a ≤ 300 m, K = 10) e por região (dias com ocorrência no bairro do CGE, relativo à região com mais dias); sem registro, fica na base de 0,75 (C11);<br>• migração v9 `historical_weights`; os valores manuais das regiões foram removidos;<br>• o peso só desloca o `riskScore`, nunca o nível (cenários sem mudança);<br>• nos 5 anos (localizador v3): 63 trechos crônicos de 254 com registro; pesos dos pontos de 0,75 a 1, das regiões de 0,81 a 1 ([docs/11 §2.1 e §8.1](./11-matriz-decisao-motor-risco.md)) | docs/05 §2, G6 | backend | médio | `concluído` (limiar provisório) | B-14 |
| B-49 | **Importar a série histórica SIGRC desde 2013** (download de arquivo no GeoSampa; o WFS só tem o ano corrente) para os pontos crônicos e a localização das ocorrências. **Fica para depois (decisão de 02/12/2026, etapa 3):** o SIGRC quase não cobre os 7 pontos (29 pontos em 2026 a ≤ 2 km; 23 dos 528 dias-trecho em 5 anos) e não ajudou a localizar o CGE. Volta com a expansão do B-31 | docs/08 §4, §7.1 | backend (script) | baixo–médio | `investigação` | V-10 |

### Fase 4 — Vizinhança e risco por via

| ID | Item | Origem | Camada | Esforço | Status | Depende de |
| :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| B-18 | Ocorrências CGE ao vivo posicionadas. Primeira versão por nome da via (localização aproximada, exibida como rótulo); precisão por trecho quando o B-14 estiver pronto. **Entregue (PR 4A, 07/12/2026):**<br>• cada ocorrência do dia é localizada nos trechos da cena pelo localizador v3 (`locateLiveOccurrences`, sem alterar o localizador), com um índice só do ponto, em cache por ponto e preparação;<br>• a ocorrência no trecho cai num `segmentId` (snap de 30 m, o mesmo da agregação histórica), e só esse trecho recebe a mancha;<br>• o clique preparado usa a mesma área do ponto salvo (paridade); sem preparação, a ocorrência casa só pelo nome das vias a até o raio e fica aproximada, sem mancha;<br>• novo `decision.flooding.locatedPoints` com qualidade, distância, trechos, teto e efeito | R1 / D3 | backend | médio | `concluído` | — |
| B-19 | Vizinhança por distância, sem filtro por zona CGE. **Entregue (PR 4A, 07/12/2026):** a proximidade é a distância do ponto à posição da ocorrência no trecho (300 m, DEC-22). A zona do CGE só aparece dentro da regra v3 do localizador (referências que não são cruzamento). O teto de cada ocorrência segue a DEC-11. As regiões mantiveram o casamento por bairro até o B-45 (PR 4D), que as passou para a mesma regra da cena (aproximada, teto ATENÇÃO) | R2 / D4 / D5 / A4 / C5 | backend | médio | `concluído` | — |
| B-20 | Risco por trecho (estado próprio; nível da cena pela matriz do docs/11, preservando a origem). Começa com localização aproximada, sem esperar o B-14 completo. **Entregue no PR 4B (07/12/2026):** `segmentState`, `evidenceOrigin` e `propensity` por trecho na cena (o provável entra no 4C com o B-23); `decideSceneLevel` e `sceneDriver` (docs/11 §2.3 e §3); propensão por cena com a mesma agregação do B-15, igual para clique e ponto salvo | R4 / D7 / docs/11 | backend | médio–alto | `concluído` | B-19, DEC-11 |
| B-21 | GeoSampa graduado na decisão (manchas modeladas de 5/25/100 anos, proporção da via na mancha; a profundidade máxima por célula pode graduar o risco). V-02 confirmou a semântica e V-08 exige consulta sem truncamento. **Entregue (PR 2C):** função pura `gradeSegmentSusceptibility` (`src/services/points/`): amostras a cada 5 m, buffer de 20 m, extensão, fração e profundidade máxima por período; **alto** com ≥ 10 m na mancha de 5 anos, **moderado** com ≥ 10 m só nas de 25/100 anos ([docs/07 §3.1](./07-avaliacao-geosampa-suscetibilidade.md)). O grau não muda o nível da cena. **Etapa 2D:** cada trecho da cena traz `susceptibility` (grau, períodos, profundidade, trecho baixo); teste garante o mesmo nível com e sem mancha | G1 / G2 / G9 | backend | médio | `concluído` | — |
| B-22 | Recorte do trecho baixo da via (não pintar o segmento OSM inteiro). Recorte geométrico na etapa 2, desenho na etapa 5. **Recorte entregue (PR 2C):** `lowStretches` (MultiLineString) com as corridas contínuas na mancha mais ampla presente, juntando lacunas ≤ 15 m e descartando corridas < 10 m ([docs/07 §3.1](./07-avaliacao-geosampa-suscetibilidade.md)) | R6 / D11 / G3 | backend + frontend | médio | `concluído` (recorte, backend) / `item` (desenho, etapa 5) | B-21 |
| B-23 | Nível **"provável"**: chuva observada (intensidade recente, estação dentro do raio máximo) sobre ponto crônico / trecho suscetível. Os trechos crônicos (B-17) e a suscetibilidade (B-21) já existem. **Decidido em 03/12/2026:** só o **trecho crônico** (≥ 3 dias com alagamento em 5 anos) forma o provável; o trecho só suscetível fica em risco alto ou moderado, no máximo ATENÇÃO. Sai no estado do trecho, no selo (`evidenceOrigin: 'provavel'`) e no texto, com `riskIntensity = 0` (DEC-15). Calibração da chuva pela V-11. **Entregue no PR 4C (07/12/2026):** observação local ativa na estação a até 4 km do ponto médio do trecho crônico; a até 300 m leva a cena a ALERTA, fora do raio não soma; `segmentState: 'provavel'`, `decision.flooding.probableSegments` e motivo `provavel` | docs/05 §4, docs/07 §3, docs/11 §2 | backend | médio | `concluído` | B-17, B-21, B-46 |
| B-24 | Editorial com vias afetadas, orientação de desvio e estado normal correto. **Etapa 4 (com testes):** três ramos de texto, em `build-player-editorial.ts` e `build-ooh-message-service.ts`:<br>• ocorrência no trecho fora do raio (ATENÇÃO, **entregue no PR 4B**): título "ALAGAMENTO A 1,2 KM", texto "Alagamento na Av. X (CGE, desde 15:38)." e, com previsão, "Previsão de chuva forte nas próximas horas.";<br>• ocorrência aproximada no bairro do ponto ou num limítrofe (ATENÇÃO pela DEC-11 revista, **entregue no PR 4B**): "Alagamento na Av. X, região de Pinheiros (CGE, desde 15:38).", nunca com distância;<br>• provável (ALERTA, **entregue no PR 4C**): título "CHUVA INTENSA AGORA", texto "R. X costuma alagar: evite." ou "R. X e outras 2 vias costumam alagar: evite.".<br>**Registrado para a etapa 5 (vocabulário e tempo verbal):** o azul fala de chuva, no futuro para o risco ("nas próximas horas", "pode alagar") e no agora para o provável ("chuva intensa agora", "costuma alagar"); o vermelho fala de alagamento agora, com a fonte (CGE) e o horário de início, sem prazo de fim ("desde", nunca "até"); no título, a previsão fala de chuva ("ATENÇÃO PARA CHUVA FORTE"), nunca de "pode alagar"; "pode alagar agora" não é usado; "nas próximas horas" nunca aparece no provável nem no confirmado. **Em aberto:** o texto do NORMAL muda se a camada sutil dos crônicos entrar (DEC-09) | R7 / R8 / R9 / D12 / D13 / D14 | backend | médio | `item` (ramos na etapa 4; editorial na etapa 5) | B-20, DEC-14 |
| B-25 | Payload de vizinhança em `/v1/player/scene` + `backend/API.md` + aba Técnico | R13 | backend + frontend | médio | `item` | B-20 |
| B-26 | Vizinhas nos feeds `/v1/alerts` e `/feed.xml` | docs/04 §4 | backend | médio | `decisão` | DEC-08, B-20 |
| B-44 | **Validade dos estados** (provável expira sem renovação; confirmado com prazo máximo), **histórico só aumenta** e **teto por qualidade da localização** (bairro, bairro limítrofe, trecho). **Parte entregue no PR 4A (07/12/2026):** teto por localização na cena (no trecho a ≤ 300 m até CRÍTICO; no trecho fora do raio visível, ou aproximada no bairro do ponto ou limítrofe, só ATENÇÃO; o resto técnico) e bairros limítrofes do ponto. **Validades entregues no PR 4C (07/12/2026):** provável com a permanência da estação (30 min); confirmado com prazo de 6 h (depois, teto ATENÇÃO) e rebaixamento de um nível com mais de 2 h e a estação sem chuva (< 1 mm/h) há 60 min (`location.validity`). Histórico só aumenta: `chronic: null` sem registro (PR 4B) | A10 / A11 / C10 / C11, docs/11 §2 | backend | médio | `concluído` | B-20, B-47 |
| B-45 | **Um motor, várias saídas**: Player, feeds e regiões usam o motor por trecho e os **estados canônicos** (docs/11 §2.3); `simulate=` com cenários por trecho; indicador de cobertura/confiança por ponto na aba técnica (fora do piloto ou sem estação no raio máximo). **Entregue (PR 4D, 07/12/2026):**<br>• **regiões:** a ocorrência no bairro da região é aproximada, com teto ATENÇÃO (DEC-11 revista), sem exceção no código; as regiões deixam de chegar a ALERTA ou CRÍTICO por ocorrência e ficam descontinuadas (DEC-25). O `selectNearbyOccurrences` foi removido;<br>• **`by-coordinates`:** a coordenada a até 30 m de um ponto preparado usa os trechos dele (mesmo nível e origem do Player, com teste de paridade); sem ponto, só modelo e observação, sem Overpass no request;<br>• **`simulate=` por trecho** (`probable-target`, `probable-neighbor`, `confirmed-impassable-target`, `confirmed-neighbor-outside-radius`): estado injetado num trecho real e decidido pelo mesmo `decideSceneLevel`; o provável só em trecho crônico, como o real; região ou cena sem trecho que sirva retorna 400;<br>• **cobertura** (`coverage: { prepared, pilotHistory, stationWithinRadius }`) em toda decisão, com indicador na aba Técnico.<br>No banco real, a Roberto Marinho aparece sem estação a até 4 km, como previsto | docs/11 §7 | backend + frontend | médio | `concluído` | B-20 |
| B-51 | **Limpeza das regiões (DEC-25)**, num PR próprio depois da etapa 4 (etapa 5 ou 6):<br>• saem as rotas `/v1/regions`, `/v1/alerts/regions*`, `/v1/alerts/feed.xml` (regiões) e `/v1/alerts/regions/:id/feed.xml`;<br>• no frontend, saem o botão "Regiões SP (12)" e a visão da cidade por região no Explorador;<br>• saem os pesos históricos por região (B-17) e a reserva de peso pela região mais próxima no clique livre (fica a base de 0,75);<br>• o feed consolidado passa a ser o dos pontos da campanha (DEC-02, DEC-08);<br>• se fizer falta, uma visão da cidade informativa (ocorrências do CGE ao vivo e estações com chuva, sem nível de alerta) substitui o painel de regiões | DEC-25 | backend + frontend | médio | `item` | B-45 |

### Fase 5 — Linguagem visual

| ID | Item | Origem | Camada | Esforço | Status | Depende de |
| :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| B-27 | Dois eixos independentes (tipo: risco → provável → confirmado; grau dentro de cada tipo), sem multiplicar pela severidade da cena. **Sem distinção de papel (decidido em 02/12/2026):** via alvo e vizinhas desenhadas pelos mesmos critérios, sem destaque visual para a via alvo; o único marcador do ponto é o pin "você está aqui"; o papel só pesa no nível da cena (DEC-11) e na ordem das vias no texto (B-24) ([docs/11 §4.1](./11-matriz-decisao-motor-risco.md)). **Direção decidida em 03/12/2026 (DEC-15):** risco e provável em azul graduado por opacidade, largura e tom, sem animação (moderado ~25%, alto ~55–60%, provável ~95–97%, em degraus e só no trecho baixo); vermelho só no confirmado, mais largo e com marcador. Saem a hachura, a borda tracejada, o pulso e o ciano. No `FloodGenerativeMap.tsx`, sai o `SEVERITY_VISUAL_PROFILES` (largura, brilho e pulso pelo nível da cena): o desenho passa a depender só do trecho, como o `riskIntensity` do payload desde o PR 4A ([docs/04 §3.4.1](./04-escopo-alertas-vias-vizinhas.md)) | R10 / D9 / D18–D22 | frontend (+ backend) | médio | `item` / `decisão` | B-20, B-23, DEC-13 |
| B-28 | Legenda compacta na peça (9:16, 16:9 e Player Limpo). **Decidido em 03/12/2026:** duas entradas, o azul em degradê ("Pode alagar") e o vermelho ("Alagamento (CGE)"); a legenda só aparece quando há mancha e mostra só as cores presentes; o ícone de bloqueio só aparece com intransitável | R10b / D23 | frontend | baixo | `item` | B-27 |
| B-29 | Rótulos nas vias afetadas e indicador de ocorrências fora do quadro | R11 / R12 / D15 / D16 / D17 | frontend | médio | `item` | B-25 |

### Fase 6 — Cadastro e importação dos pontos da campanha

| ID | Item | Origem | Camada | Esforço | Status | Depende de |
| :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| B-30 | Modelo de planilha + roteiro da conversa técnica com a exibidora | docs/09 §3 | produto | baixo | `aprovação` | DEC-01 |
| B-31 | Importação, validação, relatório de pendências e **processamento em lote** (fila com intervalo e retomada). Ao importar, **expandir o B-14 e os pontos crônicos aos bairros dos pontos oficiais** | docs/09 §4 (etapa 1), §4.1 | backend | médio | `aprovação` / `item` | DEC-01, B-30, B-32, B-14 |
| B-32 | Serviço único de preparação de pontos (etapas 2–6), usado também pelo clique livre. **Entregue (PR 2D):** `PreparePointService` (câmera e área avaliada, vias com nome, via alvo ancorada ou manual, trechos de até 250 m com papel e distância, suscetibilidade graduada, estação/zona CGE). Os 7 curados foram preparados com a câmera e a via alvo curadas (revisão 2, migração v4, seed `curated-points-v2.json.gz`). O clique livre usa o mesmo serviço com cache e espera de até 12 s (`preparation.status = em_andamento` enquanto termina). Paridade ponto salvo × clique testada. Proximidade provisória de 300 m ([docs/11 §8.1](./11-matriz-decisao-motor-risco.md)). **Pendente do enriquecimento:** bairros limítrofes (B-44), pontos crônicos e peso histórico (B-17) | docs/09 §4, §4.1 | backend | alto | `concluído` | B-08, B-09, B-11, B-12 |
| B-33 | **Revisão em lote** (lista com filtro por status e pendência) e publicação por campanha. Armazenamento, status e versões vêm de B-36/B-38 | docs/09 §4 (etapas 7–8) | backend + frontend | médio | `aprovação` / `item` | DEC-01, DEC-07, B-36, B-38 |
| B-34 | Frontend escalável: contador dinâmico, agrupamento de marcadores e busca | docs/09 §4 | frontend | médio | `decisão` | DEC-03 |

> B-32 pode começar antes da aprovação, porque também resolve a paridade do clique livre.

### Fase 7 — Monitoramento e operação da campanha

| ID | Item | Origem | Camada | Esforço | Status | Depende de |
| :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| B-39 | **Monitoramento contínuo** dos pontos salvos dentro do backend (variáveis de ambiente, ciclo de 5 min, só mudanças de estado e resumo diário, registro de períodos sem monitoramento, retomada conservadora, linha do tempo do ponto na API). Consome o estado da rotina de evidências (B-47) por ponto. **Entregue no PR 4F (07/12/2026):** migração v11 (`monitoring_runs`, `point_state_changes`, `point_daily_summaries`); `PointMonitoringRoutine` chamada depois de cada ciclo da rotina de evidências (`MONITORING_ENABLED`, `MONITORING_INTERVAL_SECONDS`, 300 s), avaliando cada ponto não arquivado pelo mesmo serviço da cena (preparação guardada, sem Overpass); grava a mudança de nível ou de origem com o motivo da cena e o resumo dos trechos, os minutos por nível e os alertas do dia; sem execução por mais de 2 intervalos é lacuna, e cada ponto grava o estado de novo (`retomada`). `GET /v1/player/points/:id/timeline?from=&to=` devolve mudanças, lacunas e resumos (sem tela nova). No banco real, v11 aplicada depois do backup `data/backup-antes-v11.sqlite`: 10 pontos avaliados por ciclo em ~3 s, o ciclo seguinte sem nenhuma gravação e o reinício registrado como `retomada` | docs/09 §5.5 | backend | médio | `concluído` | B-36, B-37, B-47 |
| B-40 | **Controle operacional**: forçar um ponto ao estado normal, pausar alertas, corrigir textos sem nova versão; aviso à equipe quando uma fonte falha | docs/09 §5.6 | backend + frontend | médio | `item` | B-39 |
| B-41 | **Relatório de fim de campanha** a partir do registro do monitoramento (alertas por ponto, antecedência em relação ao CGE, confirmações) | docs/09 §5.6 | backend | baixo–médio | `item` | B-39 |
| B-42 | **Calibração antes da estreia**: rodar temporadas de chuva anteriores (base histórica + cenários de referência) e ajustar limiares | docs/09 §5.6 | backend | médio | `item` / `decisão` | B-13, B-35, B-20, DEC-21 |
| B-52 | **Replay do motor (modo Histórico como o ao vivo)**: escolher um dia e ver o que o painel teria mostrado ao vivo, instante a instante, com a linha do tempo dos pontos (salvos e coordenada de clique). O motor roda com relógio simulado, de 5 em 5 min a partir de um aquecimento de ~2 h, com a rotina de evidências e o monitoramento sobre banco em memória (nunca grava no banco real). Dois níveis, sempre rotulados na tela:<br>• **fiel (desde 30/11/2026, início do coletor):** as fontes lidas do que o coletor gravou até o instante (capturas do CGE a cada 5 min, com o atraso real de publicação; estações; CEMADEN; avisos do INMET ativos; previsão emitida), com estabilidade, quarentena, provável e rebaixamento do confirmado. Os períodos com o coletor parado aparecem como lacuna, sem estado inventado (ex.: 04/12 01:55 a 07/12 12:58 UTC);<br>• **aproximado (antes de 30/11/2026):** o modo Histórico atual avançando no tempo, com o CGE do dia pela janela de horário (sem o atraso de publicação) e a série histórica do Open-Meteo; sem estações, CEMADEN e INMET, nunca forma o provável nem rebaixa o confirmado.<br>Divisão prevista em 4 PRs: **R1** fontes gravadas como provedores e relógio simulado de ponta a ponta (cache isolado por instante; revisar os `new Date()` restantes); **R2** executor do replay, com saída no formato da linha do tempo do B-39; **R3** API com resultado em cache, provavelmente assíncrona (um dia tem 288 passos por ponto; medir o custo por passo); **R4** barra de tempo com reprodução no modo Histórico do frontend, com lacunas e o rótulo fiel/aproximado. Estimativa de 7 a 11 dias. O executor também serve aos cenários de referência com estações (B-35) e à calibração (B-42). **Registrado em 08/12/2026** | docs/09 §5.5 | backend + frontend | médio–alto | `item` | B-39, B-43, B-47 |
| B-53 | **Previsão emitida para todos os pontos salvos** no coletor (`issued-forecasts`), não só para os 7 curados. Sem isso, o replay fiel (B-52) dos pontos salvos pela tela e da coordenada de clique usa a previsão do curado mais próximo ou a série histórica. Só vale daqui para frente. **Registrado em 08/12/2026** | docs/09 §5.5 | backend | baixo | `item` | B-43 |
| B-50 | **Atribuição das fontes** no Player (forma curta) e nas respostas JSON/RSS (forma completa), exigida pela licença CC BY-SA 4.0 do GeoSampa ([docs/08 §7.1](./08-escopo-base-historica-alagamentos.md)) | V-07 | backend + frontend | baixo | `pronto` (texto final depende da DEC-23) | — |

### Evolução futura (fora do escopo atual)

| ID | Item | Origem | Depende de |
| :--- | :--- | :--- | :--- |
| F-01 | Geração de imagem/vídeo no servidor por ponto, com **data de validade obrigatória** | docs/09 §7 | DEC-02 |
| F-02 | Fontes de confirmação e antecipação pagas ou por parceria (Waze for Cities, TomTom/HERE, Tomorrow.io, CEMADEN, SAISP). **Lâmina d'água medida (pesquisa de 08/12/2026):** a única medição real de altura da água nas vias de SP é a dos sensores do **Sistema Urano** (SMSUB, com Defesa Civil, CET, SAISP e CGE), cerca de cem anunciados nos pontos críticos de alagamento, usados para abrir ordens de serviço. Não há dado aberto, API nem lista pública dos sensores; o acesso seria por pedido à Prefeitura (parceria ou Lei de Acesso à Informação). O SAISP mede a calha de rios e córregos, não a rua; o alerta de alagamento do Waze não traz profundidade; apps de ciência cidadã e medição por câmera (e-Noé, USP São Carlos) não cobrem a capital. Fica fora do escopo atual: o motor mede a gravidade histórica pela frequência (trecho crônico) e pela transitabilidade | docs/05 §3 | DEC-05, DEC-06, V-04, V-05 |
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
| Corroboração sem classes de evidência | A3, A6, A8, C4 | B-05, docs/11 §1 |
| Chuva pelo acumulado, alertas sem validade | A9, A10, C9, C10 | B-46, B-44 |

---

## 5. Suposições Explícitas

| Suposição | Usada em | Confirmada por |
| :--- | :--- | :--- |
| Volume de dezenas (não milhares) de pontos na primeira campanha | B-33, B-34 | DEC-03 |
| Entrega da peça em HTML5 ao vivo | Todo o Player | DEC-02 |
| Camada de armazenamento em SQLite basta para a PoC e para a campanha | B-36 e dependentes | DEC-18 (decidida em 30/11/2026) |
| Campanha de até 4 meses, com pontos fixos e visualização fixa por ponto | Seção 2.7, F-04, F-05 | DEC-21 |
| O replay histórico é ferramenta de desenvolvimento e testes, não funcionalidade para o cliente | B-35, B-42 | — |
| A profundidade modelada do GeoSampa (`qt_profundidade_maxima`) não entra no grau de suscetibilidade, no estado do trecho nem na intensidade da mancha; fica só no payload. No banco real (3.693 trechos dos 11 pontos), a fração de trechos crônicos quase não muda com a profundidade (0% a 1,4% em todas as faixas), 70% dos trechos já são grau alto, e o valor é a maior profundidade das células que tocam o trecho, contaminado por canais (até 30 m). Um uso possível, de baixa prioridade, é rebaixar o azul de trechos rasos no B-27/B-22, depois de validado | B-21, B-27 | Análise de 08/12/2026 |
| A camada SIGRC guarda só o ano corrente | B-01 | V-03 (confirmada em 30/11/2026: só 2026, carga mensal em bloco) |

---

## 6. Decisões Pendentes

### 6.1 Cliente / negócio

| ID | Decisão | Bloqueia | Origem |
| :--- | :--- | :--- | :--- |
| DEC-01 | Aprovação do projeto e envio da lista de pontos | B-30, B-31, B-33 | docs/09 |
| DEC-02 | Os players da exibidora aceitam HTML5 + WebGL + rede aberta, ou só imagem/vídeo via CMS? | F-01; suposição de entrega | docs/01, docs/09 |
| DEC-03 | Volume de pontos da campanha | B-34; viabilidade da revisão ponto a ponto | docs/09 |
| DEC-04 | O inventário da exibidora tem coordenadas e face/sentido das telas? | Qualidade de B-31/B-32 | docs/09 |
| DEC-05 | Caminho para parcerias institucionais (Waze for Cities, CEMADEN, SAISP e, se a altura da água voltar ao escopo, os sensores de lâmina d'água do Sistema Urano/SMSUB, ver F-02) | F-02 | docs/05 |
| DEC-06 | Orçamento para APIs pagas (incidentes de tráfego, nowcasting) | F-02 | docs/05 |
| DEC-07 | Quem revisa os pontos e qual o prazo entre receber a lista e publicar | B-33 | docs/09 |
| DEC-08 | Os feeds JSON/RSS também passam a incluir as vias vizinhas? | B-26 | docs/04 |
| DEC-09 | O que a tela exibe no estado "sem risco" (campanha normal ou nada) | Integração com o CMS, F-01, etapa 6 | docs/09 §7 |
| DEC-20 | Hospedagem do backend ligada 24 h durante os 4 meses da campanha (não bloqueia o desenvolvimento local) | Demonstração ao vivo, piloto, estreia | docs/09 §5.5 |
| DEC-21 | Em que meses do ano a campanha roda (chuvas fortes de SP concentradas de dezembro a março) | B-42; peso do estado "sem risco" | docs/09 §5.6 |
| DEC-25 | ~~Manter as 12 regiões como produto?~~ **Decidida em 07/12/2026:** as 12 regiões deixam de ser produto. O foco é a via alvo e as vizinhas de cada ponto da campanha (§2.6 e §2.7). No PR 4D, as regiões passam pela mesma regra da cena (ocorrência no bairro da região conta como aproximada, com teto ATENÇÃO, sem exceção no código), e `/v1/regions`, `/v1/alerts/regions*` e `/v1/alerts/feed.xml` ficam marcados como descontinuados no `backend/API.md`, sem remover nada. A remoção vai num PR de limpeza depois da etapa 4 (B-51) | — (encaminha o B-51) | docs/04, docs/11 §7 |
| DEC-23 | Pedir ao CGE/SIURB autorização formal para usar os dados na campanha comercial (o CGE não publica licença). Também decidir como tratar o compartilhamento pela mesma licença (CC BY-SA) dos dados derivados do GeoSampa expostos na API | Estreia; texto final do B-50 | docs/08 §7.1 |

### 6.2 Equipe

| ID | Decisão | Bloqueia | Origem |
| :--- | :--- | :--- | :--- |
| DEC-10 | ~~Conjunto avaliado ("vizinha relevante")~~ **Decidida em 30/11/2026:** todos os trechos visíveis na câmera fixa (maior área entre 9:16 e 16:9) + margem de **500 m** além do quadro para indicadores de ocorrência fora da tela; entram **todas as vias com nome**, inclusive residenciais (ficam de fora só vias sem nome, de serviço e não carroçáveis). O nível da cena não muda: fora do quadro, uma ocorrência leva no máximo a ATENÇÃO (docs/11 §3); a "vizinha próxima" que eleva acima disso é o raio de proximidade da DEC-22 | — (B-12 liberado; B-19 segue dependendo do B-18) | docs/04 §4, docs/11 §5 |
| DEC-11 | ~~Peso alvo × vizinhas na severidade da cena~~ **Decidida em 03/12/2026 e revista em 07/12/2026:**<br>• trecho só em risco nunca passa de ATENÇÃO; provável ou confirmado a até o raio elevam a cena, com o mesmo peso na via alvo e nas vizinhas;<br>• teto por localização: **no trecho** até CRÍTICO (intransitável) ou ALERTA (transitável); **no trecho fora do raio e visível no quadro**, ATENÇÃO; **aproximada no bairro do ponto ou num limítrofe**, ATENÇÃO (era ALERTA na proposta: no replay, gerava 3 falsos alarmes, todos de túneis e praças sem posição); **aproximada em outro bairro, fora do quadro ou fora do piloto**, só aba técnica;<br>• bairros no vocabulário do CGE: o próprio é o da estação CGE mais próxima; os limítrofes são os bairros com ≥ 3 ocorrências no trecho na área do ponto em 5 anos (DEC-22); clique sem histórico fica só com o próprio | — (PR 4A) | docs/04 §4, docs/11 §3 |
| DEC-12 | ~~Manter a mancha presumida no alvo sem evidência?~~ **Decidida em 30/11/2026:** sem mancha de água sem evidência local; mancha de água só em provável e confirmado. **Revista em 03/12/2026 (DEC-15):** o risco pode aparecer em azul claro graduado, sem hachura; o vermelho só existe com ocorrência | — (B-07 liberado) | docs/04 §3.4.1, §4; docs/11 §4 |
| DEC-13 | Codificação visual risco × provável × confirmado e animação por tipo. **Proposta registrada** (vermelho só para confirmado; risco e provável em azul; ícone e animação por tipo), pendente de validação em quadro real. **Já decidido em 02/12/2026:** a codificação vale igual para a via alvo e as vizinhas, sem destaque visual para a via alvo (só o pin "você está aqui"), [docs/11 §4.1](./11-matriz-decisao-motor-risco.md) | B-27 | docs/04 §3.4.1, §4 |
| DEC-14 | Quantas vias citar no texto da peça. **Regras registradas em 03/12/2026 (aplicadas na etapa 5, já usadas nos três ramos da etapa 4):**<br>• ordem de gravidade: confirmado intransitável → confirmado transitável → provável → risco alto → risco moderado;<br>• linha 1: no máximo **uma via** do tipo mais grave + "e outras N vias" (conta vias, não trechos); a via citada segue corredor alvo → mais próxima → mais dias com alagamento em 5 anos;<br>• linha 2, opcional e só se couber: resumo coletivo pela cor ("Vias em azul costumam alagar com esta chuva");<br>• vias em risco nunca são citadas pelo nome; o vermelho nunca divide o título com o azul; o texto não cresce com o número de manchas | B-24 | docs/04 §4 |
| DEC-15 | ~~Como exibir o "provável" em relação ao confirmado~~ **Decidida em 03/12/2026:** na etapa 4, o provável sai no estado do trecho, no selo (`evidenceOrigin: 'provavel'`) e no texto, com `riskIntensity = 0` (sem mancha). Na etapa 5 (B-27), risco e provável em azul graduado por opacidade, largura e tom, sem animação, e ícone de gota estático no provável (a confirmar); vermelho só no confirmado, que continua o mais destacado. A proposta anterior (borda tracejada e pulso) foi descartada | — (B-23, B-27) | docs/05 §6, docs/04 §3.4.1 |
| DEC-16 | Qual fonte prevalece quando colaborativo e CGE divergem | F-02 | docs/05 §6 |
| DEC-17 | Referência temporal da camada histórica no modo Histórico (hoje ou data do replay) | B-16 | docs/08 §7 |
| DEC-18 | ~~Persistência: JSON ou SQLite na camada de armazenamento única?~~ **Decidida em 30/11/2026: SQLite nativo** (`node:sqlite`). Não tem dependência nem compilação nativa, e o modo WAL permite coletor e backend no mesmo arquivo. PostGIS fica como evolução futura (F-04) | — (B-36 entregue) | docs/08 §7, docs/09 §5.2, §8 |
| DEC-19 | ~~Método de localização das ocorrências CGE (geocodificação, tabela curada, combinação)~~ **Decidida em 02/12/2026**, medida em duas temporadas reais ([docs/08 §4.1](./08-escopo-base-historica-alagamentos.md)): **cruzamento da via com a referência na geometria guardada dos pontos preparados** + "meio do túnel" + **tabela curada** versionada. O resto fica `aproximada` (sem posição, só via e bairro). Sem Nominatim em lote: ele localizou ~1% dos cruzamentos e 1 de 27 referências por número. O SIGRC entra como fonte própria da base, não como apoio de localização: nenhuma coincidência com o CGE nos 7 pontos | — (B-14 entregue) | docs/05 §2, docs/08 §4.1 |
| DEC-24 | Fazer cadastro na Plataforma de Entrega de Dados (PED) do CEMADEN para obter histórico de chuva de alta resolução por estação? Não há série aberta e automatizável (V-09). **Prioridade elevada em 03/12/2026:** o cadastro daria 5 anos de chuva a cada 10 min, o que a V-11 precisa para calibrar o provável sem depender só da temporada coletada | Calibração refinada do B-42, do B-46 e do B-23 (V-11) | docs/05 §2.1 |
| DEC-22 | Limiares e validades da matriz (intensidade recente que define "chuva intensa", limiar do modelo para "chuva forte", raio máximo da estação, raio de proximidade das vizinhas, critérios de quarentena, expiração do provável, prazo máximo do confirmado, margem fora do quadro, valores X/Y/Z das métricas). B-35 e B-46 começam com **valores provisórios**. Os da etapa 1 (limiar do modelo, "chuva forte" observada, raio de 4 km, quarentena, estabilidade) estão no [docs/11 §8.1](./11-matriz-decisao-motor-risco.md). **Valores da etapa 4 (03/12/2026, provisórios):** raio de proximidade de 300 m; bairro limítrofe com ≥ 3 ocorrências no trecho em 5 anos; provável vale 30 min depois que a intensidade efetiva cai abaixo de 15 mm/h (a mesma permanência das estações); confirmado com prazo máximo de 6 h desde o início registrado pelo CGE (depois, teto ATENÇÃO) e rebaixamento de um nível quando a ocorrência tem mais de 2 h e a estação está sem chuva há 60 min ("sem chuva" = intensidade efetiva < 1 mm/h, valor novo) | Calibração de B-35, B-44, B-46, B-42 | docs/11 §9 |

---

## 7. Investigações de Validação

| ID | Investigação | Desbloqueia | Origem |
| :--- | :--- | :--- | :--- |
| V-01 | Medir o atraso real de registro do CGE num dia de chuva (cópias a cada 5 min). **Em andamento:** o coletor (B-43) guarda as cópias desde 30/11/2026 e acompanha cada ocorrência. O resultado sai no primeiro dia de chuva coletado (`npm run report:cge-latency`) | Priorização de F-02 e B-23 | docs/05 §5 |
| V-02 | Confirmar a semântica de `mancha_inundacao_5/25/100` e `area_inundavel` nos metadados. **Respondida em 30/11/2026:** manchas de inundação **modeladas** por período de retorno (5, 25 e 100 anos; Cadernos de Drenagem, SIURB/FCTH), em células de grade com profundidade máxima. `area_inundavel` é a mancha de 100 anos do PDMAT3, mais grosseira | B-21 | G9, docs/07 §4.1, docs/08 |
| V-03 | Verificar a retenção da camada SIGRC e até quantos anos o CGE mantém consulta (`dataBusca`). **Respondida em 30/11/2026:** o SIGRC no WFS guarda só o ano corrente, com carga mensal em bloco (série desde 2013 só por download, ver V-10). O CGE responde desde pelo menos 02/02/2005, e uma data inválida devolve a página de hoje | B-01, B-13 | docs/08 §7.1 |
| V-04 | Testar a cobertura real de alagamentos em SP no TomTom (e HERE) na cota gratuita | F-02 | docs/05 §5 |
| V-05 | Verificar cobertura, resolução e termos da REDEMET e do RainViewer | F-02 | docs/05 §3.2 |
| V-06 | Verificar se o SP156 (dados abertos) tem o serviço de enchente com endereço georreferenciado | Composição da base em B-13/B-14 | docs/08 §3.3 |
| V-07 | Verificar termos de uso para coleta automatizada e reuso comercial do CGE e do GeoSampa. **Respondida em 30/11/2026:** o GeoSampa usa CC BY-SA 4.0 (reuso comercial com atribuição e mesma licença nos derivados). O CGE não publica licença, e seu `robots.txt` permite `/v3/` e proíbe `/p*` e `/c*`. Pendências na DEC-23 e no B-50 | B-13 | docs/08 §7.1 |
| V-08 | Medir o truncamento das consultas ao GeoSampa (limite de 500 polígonos por consulta) em qualquer ponto, não só nos 7 curados. **Respondida em 30/11/2026:** na mancha de 25 anos, 4 dos 7 pontos curados passam de 500 células (até 3.623, na 23 de Maio), e 3 de 25 pontos de uma grade da cidade também. Washington Luís e Marginal Pinheiros quase não têm mancha. **Remedida no PR 2C** com a área avaliada de ~1,5 km (`npm run geosampa:measure`): até 20.473 células por mancha (23 de Maio, 100 anos), lidas por inteiro com a paginação do B-11 | B-11, B-21, B-32 | docs/07 §4.1 |
| V-09 | Verificar se existe **histórico de chuva observada** por estação (CGE e CEMADEN) para calibrar "com X mm em Y min, este ponto alaga"; se não existir, o coletor (B-43) passa a construí-lo. **Respondida em 30/11/2026:** não há série sub-horária aberta e automatizável. O CGE tem planilhas diárias por subprefeitura (2010–2026) e 24 h horárias (proibidas pelo `robots.txt`); o CEMADEN tem 10 min ao vivo sem histórico, e o histórico exige CAPTCHA ou cadastro (DEC-24). **O coletor constrói a série desde 30/11/2026** | B-23, B-42, B-46 | docs/05 §2.1, docs/11 |
| V-10 | Verificar formato, URL e cobertura do pacote histórico SIGRC (2013 em diante) disponível para download no GeoSampa | B-49 | docs/08 §7.1 |
| V-11 | **Que chuva antecede o alagamento em cada ponto?** Comparar janelas de 15, 30, 60 e 120 min antes de cada ocorrência, a chuva antecedente (acumulados de 1 h a 96 h) e o comportamento dos pontos de rio. **Dados:** os que o coletor (B-43) já guarda (`station_readings` a cada 5 min e `cemaden_readings` a cada 10 min), por ponto. **Ressalva:** depende de o coletor estar rodando nos dias de chuva; os períodos parados ficam registrados, mas não se recuperam. O cadastro no CEMADEN (DEC-24) daria 5 anos de série. Só documentação na etapa 4: a regra do provável não muda | B-23 (limiar do provável), B-42 | docs/11 §9 |

---

## 8. Fluxo de Dependências (resumo)

```mermaid
flowchart LR
  B01[B-01 Cópias Defesa Civil via GeoSampa] --> B14
  B35[B-35 Cenários de referência] -.mede.-> B20
  B43[B-43 Coletor da temporada] --> B35
  B43 --> B42
  B47[B-47 Rotina de evidências] --> B46[B-46 Intensidade recente] --> B23
  B47 --> B44
  B47 --> B39
  B20 --> B44[B-44 Validade]
  B20 --> B45[B-45 Um motor] --> B51[B-51 Limpeza das regiões]
  B36[B-36 Armazenamento] --> B37[B-37 Seed dos 7 pontos] --> B39[B-39 Monitoramento contínuo]
  B36 --> B38[B-38 Salvar ponto pela tela]
  B39 --> B40[B-40 Controle operacional]
  B39 --> B41[B-41 Relatório da campanha]
  B39 --> B52[B-52 Replay do motor]
  B43 --> B52
  B47 --> B52
  B53[B-53 Previsão de todos os pontos] --> B52
  B52 -.serve.-> B35
  B52 -.serve.-> B42
  B35 --> B42[B-42 Calibração]
  B43 --> V11[V-11 Chuva antes do alagamento]
  V11 --> B42
  V11 --> B23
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
