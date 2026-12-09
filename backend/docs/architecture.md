# Arquitetura da Plataforma — OOH Alerta Alagamentos

Este documento registra a visão arquitetural do backend, o modelo de provedores plugáveis, o pipeline de replay histórico e a arquitetura geoespacial para o Player Criativo DOOH.

---

## 1. Visão em Camadas (Padrão `kibon` + Provedores Plugáveis)

```mermaid
flowchart LR
    subgraph HTTP["Camada HTTP (Fastify v5 + Zod)"]
        R["Routes (/v1/alerts/* • /v1/player/* • /docs)"]
        C["Controllers (JSON ApiResponse / XML RSS 2.0)"]
    end

    subgraph Core["Núcleo de Domínio"]
        S["Services (1 classe / execute())"]
        RISK["Motor de Risco (Níveis 0..3) + Match Viário (Turf.js)"]
        MSG["Construtor Editorial OOH (PT-BR)"]
    end

    subgraph Infra["Repositórios e Provedores Plugáveis"]
        REPO["RegionRepository & OohAssetRepository<br/>(in-memory + 7 snapshots OSM -> Planilha / PostGIS)"]
        FP["ForecastProviderPort<br/>(open-meteo + historical-forecast-api / archive-api)"]
        AP["OfficialAlertsPort<br/>(INMET IBGE + GeoJSON Point-in-Polygon)"]
        FM["FloodingMonitorPort<br/>(CGE-SP Capital + janela horária histórica)"]
        RG["RoadGeometryPort<br/>(Overpass API mirrors paralelos + 8s + cooldown 30s)"]
        FS["FloodSusceptibilityPort<br/>(GeoSampa WFS mancha_inundacao_25)"]
        GC["GeocodingPort<br/>(Nominatim BR-SP + fila serial 1,1s)"]
        CACHE["MemoryCache TTL + Stale Fallback"]
    end

    R --> C --> S
    S --> RISK --> MSG
    S --> REPO
    S --> CACHE
    CACHE --> FP
    CACHE --> AP
    CACHE --> FM
    CACHE --> RG
    CACHE --> FS
    CACHE --> GC
```

---

## 2. Estratégia de Fontes Meteorológicas, Hidrológicas e Geoespaciais

### 2.1 Camada de Previsão Hiperlocal e Replay Histórico (`ForecastProviderPort`)
- **Tempo Real (`open-meteo`):** `Open-Meteo` consultado por `latitude/longitude`, entregando probabilidade horária de precipitação (`precipitation_probability`) e volume previsto (`mm/h`) com resolução de grade (~9 km).
- **Replay Histórico (`open-meteo-historical`):** consultas com `date` (`YYYY-MM-DD`) utilizam `https://historical-forecast-api.open-meteo.com/v1/forecast` (com probabilidade horária real, sem limite de 5 dias) e fallback para `archive-api.open-meteo.com/v1/archive` (convertendo chuva observada `>= 0.3 mm` em `100%` quando `precipitation_probability` está ausente). O cache e o estado de saúde de `open-meteo-historical` são isolados do provedor em tempo real.
- **Evolução para Produção (Provedor Pago):** provedores comerciais (**Tomorrow.io**, **Google Weather API**) implementam apenas `ForecastProvider` e são selecionados via `FORECAST_PROVIDER` no `.env`. Open-Meteo gratuito é restrito à fase PoC.

### 2.2 Camada de Avisos Oficiais (`OfficialAlertsPort`)
- **INMET (`/avisos/ativos`):** fonte federal cobrindo todo o território nacional com graus de severidade (`Perigo Potencial`, `Perigo`, `Grande Perigo`), códigos IBGE (`geocodes`) e polígonos GeoJSON.
- Em consultas históricas (`date` / `cgeDate`), `officialAlerts` é marcado como `status: "skipped"`.
- **Vigência e pertinência (B-02, B-03):** o provider devolve todos os avisos casados por IBGE ou polígono. No momento da avaliação, `official-alert-relevance.ts` anota `inEffect` (janela `inicio`–`fim`, horário de Brasília) e `rainRelated` (tipo do evento em `inmet-event-types.ts`); só os com `countsForRisk` entram no motor e nos textos. A checagem fica fora do provider porque a resposta do INMET fica em cache.

### 2.3 Camada Hiperlocal de Alagamentos (`FloodingMonitorPort`)
- **Capital SP (`IBGE 3550308`):** `CGE-SP` fornece pontos de alagamento por zona, bairro e via e estações meteorológicas por subprefeitura.
- **Reconstrução por Janela Horária (`cge-sp-time-window.ts`):** no modo histórico, interpreta janelas `De HH:MM a HH:MM` e `Desde HH:MM` para recalcular `active` e `status` no minuto solicitado (`time`) ou no minuto de pico automático do dia (desempate por intransitáveis e horário mais cedo). Caso não haja ocorrências CGE válidas no dia, utiliza a hora de pico de precipitação do Open-Meteo (ou `12:00` se seco). Estações CGE não possuem série histórica, ficando `stationRainfall: null`.
- **Execução condicional:** fora da Capital SP, `floodingMonitor` assume `status: "skipped"`.

### 2.4 Camada Geoespacial para o Player DOOH (`RoadGeometry`, `GeoSampa WFS`, `Nominatim`)
- **Catálogo Curado (`OohAssetRepository`):** os 7 corredores OOH icônicos da PoC possuem coordenadas ancoradas diretamente sobre as pistas reais no OpenStreetMap (`<= 30 m` dos segmentos carroçáveis primários, excluindo `cycleway`/`platform`), incluindo `Marginal Tietê — Lapa / Ponte do Piqueri` (`Zona Oeste`), em `curated-ooh-geometries.ts` (validado com Zod e atribuição ODbL), garantindo carregamento instantâneo e determinístico (`provider: "osm-curated-snapshot"`).
- **Clique Livre (`OverpassRoadGeometryProvider` + `GetPlayerSceneService`):** dispara os mirrors configuráveis em `OVERPASS_URLS` **em paralelo** via `Promise.any` + `AbortController` (o mirror mais rápido vence e aborta os demais), com orçamento total de `8 s` (`6,5 s` por tentativa, `[timeout:6]`), expansão progressiva de raio (`300 m` → `450 m`), cache TTL de `86400 s` e **cooldown negativo de `30 s`** após falha total (evitando travamentos em cliques consecutivos, mantendo acertos em cache). No modo de coordenadas, a via alvo vem de `anchorTargetCorridor` (`src/services/points/anchor-target-corridor.ts`, B-08): função pura que mede a **distância até a linha** (`pointToLineDistanceMeters`, `src/utils/geometry.ts`, projeção local equirretangular), ignora vias sem nome, `service` e alças sem nome e agrupa as pistas do mesmo corredor pela chave normalizada e pela tabela global de apelidos (`src/utils/street-aliases.ts`, B-09). Devolve o corredor, a distância, a confiança (`ok` ≤ 30 m, `incerto` ≤ 150 m, `sem_via`) e os candidatos; o mesmo resultado marca `isPrimaryCorridor` e preenche `editorial.corridorName`. É a base da etapa "ancorar na via" do serviço único de preparação (B-32).
- **Suscetibilidade Municipal (`GeoSampaWfsProvider`):** consulta WFS 2.0.0 da PMSP (`geoportal:mancha_inundacao_25`, fallback `geoportal:area_inundavel`) com `bbox=${minLat},${minLon},${maxLat},${maxLon},urn:ogc:def:crs:EPSG::4326` (ordem de eixos EPSG::4326 obrigatória no WFS 2.0.0) e timeout de `5 s`, executada **em paralelo** com `GetLocationAlertService` e `OverpassRoadGeometryProvider` quando a coordenada pertence à Capital SP (`status: "skipped"` fora de SP). Em `match-road-risk.ts`, aplica buffer de `20 m` (`@turf/buffer`) antes de `@turf/boolean-intersects` para capturar interseções com polígonos pequenos (~86 m²).
- **Manchas graduadas (B-11, B-21, recorte do B-22):** `GeoSampaWfsProvider.getFloodCells(bbox, período)` lê as células de `mancha_inundacao_5`, `_25` e `_100` sem truncamento (páginas de 1.000 por `startIndex` até `numberMatched`, até 4 em paralelo, `propertyName=ge_poligono,qt_profundidade_maxima`, uma nova tentativa por página, orçamento de 90 s e status `completo` / `parcial` / `erro`). A função pura `gradeSegmentSusceptibility` (`src/services/points/`) gradua cada trecho (alto / moderado / nenhum) e recorta o trecho baixo (`lowStretches`) com índice em grade (`src/utils/spatial-grid.ts`); critérios em [docs/07 §3.1](../../docs/07-avaliacao-geosampa-suscetibilidade.md). Desde o B-32 a cena dos pontos preparados não consulta `getFloodZones` (com o limite de 500 polígonos): usa a suscetibilidade guardada por trecho. `getFloodZones` fica só para dados sem preparação. `npm run geosampa:measure` mede a cobertura nos 7 pontos.
- **Serviço único de preparação (B-32, `src/services/points/prepare-point-service.ts`):** o mesmo caminho para o catálogo, o clique livre e os pontos salvos (docs/09 §4 etapas 2 a 6). Gera a **parte fixa** da cena:
  1. **Câmera e área avaliada** (`evaluated-area.ts`, DEC-10): reproduz o `fitBounds` do frontend em 16:9 (1920×1080) e 9:16 (1080×1920), com o mesmo padding e o bearing; a área avaliada é a **união** dos dois quadros, cada um ampliado em 500 m, como retângulos disjuntos. Ponto novo ou clique usa a câmera automática (centro no ponto, bearing 0, bounds quadrados de 1,5 km, o lado mediano dos 7 curados).
  2. **Extração (B-12):** `getNamedRoadsInBbox` no Overpass (`["name"]`, motorway a tertiary e `_link`, unclassified, residential e living_street; orçamento de 25 s) e recorte real da geometria na área (Liang–Barsky, `clipPolylineToRect`).
  3. **Via alvo e apelidos:** `anchorTargetCorridor` (B-08) e tabela global (B-09), ou as chaves escolhidas na curadoria/revisão (`selection: manual`).
  4. **Trechos:** cada parte recortada vira `n = ceil(comprimento / 250 m)` trechos iguais, com `segmentId` (`<osmId>:<n>`), `role` (`alvo`/`vizinho`), `distanceMeters` até o ponto e `inFrame`.
  5. **Enriquecimento:** células das manchas 5/25/100 da área (B-11), grau e recorte por trecho (B-21, B-22) com índice em grade, e estação/zona CGE mais próxima.
- **Cena:** o ponto do catálogo lê a preparação guardada (sem Overpass nem GeoSampa ao vivo; fontes `ponto-preparado` e `geosampa-snapshot`). O clique livre guarda as fontes por coordenada arredondada (~110 m) e a preparação por coordenada de 5 casas, com TTL de `CACHE_TTL_OVERPASS_SECONDS`. Como o Overpass da área leva de 10 a 50 s, a cena espera até 12 s; se a preparação não terminou, responde com a consulta rápida antiga (`getNearbyRoads`, 300 m) e `preparation.status = em_andamento`, e a preparação entra no próximo refetch. Falha abre um cooldown de 30 s.
- **Saída:** `roads.features` traz os trechos do quadro, do corredor alvo, com mancha ou com mancha de água; os da margem de 500 m ficam só na preparação (proximidade e futuros indicadores). Um ponto curado gera de 1.600 a 2.500 trechos, e a cena tem de 730 a 940 KB (80 a 100 KB com gzip).
- **Ocorrências ao vivo posicionadas (etapa 4, PR 4A; B-18, B-19):** módulo `src/services/segments/`.
  - **`SceneOccurrenceScopeBuilder`** (`scene-occurrence-scope.ts`, uma instância em `app.ts` para o Player e a lista de pontos) monta o escopo da cena: um `PilotRoadIndex([asset])` em cache por `id` + `preparedAt` + número de vias (até 200 índices), os bairros do ponto, os trechos visíveis (`inFrame !== false` ou alvo) e, só sem preparação, os nomes das vias do raio (`collectProximityStreetNames`).
  - **Bairros do ponto** (`point-neighborhoods.ts`): o próprio é o da estação CGE mais próxima; os limítrofes são os bairros do CGE com ≥ 3 ocorrências no trecho na área do ponto em 5 anos (`listPointNeighborhoods`, SQL com `json_each(point_ids_json)`), em cache de 10 min (`PointNeighborhoodCache`). Falha da consulta só registra aviso. O replay usa o snapshot `point-cge-neighborhoods.json` (`npm run history:neighborhoods`, só leitura).
  - **`locateLiveOccurrences`** (`locate-live-occurrences.ts`) reusa o localizador v3 (`locateCgeOccurrence`) e o snap de 30 m (`nearestSegmentId`), sem filtrar pela zona do CGE, e aplica o teto por localização (DEC-11): no trecho a ≤ 300 m eleva (até CRÍTICO se intransitável); no trecho fora do raio e visível, ou aproximada no bairro do ponto ou limítrofe, só ATENÇÃO; o resto é técnico. Clique preparado e ponto salvo na mesma posição dão o mesmo resultado.
  - **Mancha** (`match-road-risk.ts`): acende só nos `segmentIds` das ocorrências ativas localizadas no trecho que contam na cena (`eleva` ou `atencao`; as técnicas não pintam), com força fixa pelo grau (`CONFIRMED_RISK_INTENSITY`: 0,7 transitável, 1 intransitável), independente do nível da cena (docs/11 §4.1). Aproximadas não pintam.
  - **Estado por trecho e nível pela matriz (PR 4B, B-20):**
    - **`decideSceneLevel`** (`decide-scene-level.ts`): função pura com a tabela do docs/11 §3, chamada pelo `EvaluateRiskService` (cena e regiões). Devolve nível, origem e o motivo da cena (`sceneDriver`), com a via citada pelo critério corredor alvo → distância → dias em 5 anos. O escopo da cena leva os trechos e nomes da via alvo e os dias por trecho.
    - **`SegmentFloodDaysProvider`** (`segment-propensity.ts`, uma instância em `app.ts`): lê a base (ocorrências de 6 anos, localizações no trecho, SIGRC) a cada 10 min e, por cena, recorta a área das vias e roda a mesma agregação do B-15 com um índice só da cena, até a véspera do dia. Usa a posição guardada de cada ocorrência, por isso o clique e o ponto salvo têm o mesmo histórico. Leva de 15 a 60 ms por cena, em cache por ponto, preparação e data.
    - **`evaluateSegmentStates`** (`evaluate-segment-states.ts`): estado (`segmentState`), origem e propensão de cada trecho, depois da mancha.
    - **Textos** (`services/alerts/scene-driver-text.ts`): os ramos de ATENÇÃO por ocorrência fora do raio e aproximada e o de ALERTA por provável ("CHUVA INTENSA AGORA", PR 4C), usados pelo Player e pelos feeds.
  - **Provável e validade (PR 4C, B-23, B-44):**
    - **`collectChronicSegments` / `findProbableSegments`** (`probable-segments.ts`): o escopo da cena guarda os trechos crônicos (≥ 3 dias em 5 anos) com o ponto médio e a distância ao local; em tempo real, o `GetLocationAlertService` consulta a observação local da rotina de evidências no ponto médio de cada um. Os prováveis entram no `decideSceneLevel` (a até 300 m, ALERTA) e no `evaluateSegmentStates`.
    - **`applyOccurrenceValidity`** (`occurrence-validity.ts`): prazo de 6 h e rebaixamento das ocorrências que elevam, antes da decisão. O tempo sem chuva vem de `CityEvidenceRoutine.getDryMinutes` (estação do raio de 4 km ou a mais próxima), que passou a guardar a primeira leitura e a última leitura com chuva (≥ 1 mm/h) de cada estação, em memória (persistência no PR 4E).
    - Constantes em `PROVISIONAL_VALIDITY_THRESHOLDS` (`provisional-evidence-thresholds.ts`).
  - **Um motor, várias saídas (PR 4D, B-45):**
    - **Regiões (descontinuadas, DEC-25):** `locateRegionOccurrences` (`locate-live-occurrences.ts`) casa pelo bairro da região, sem zona, e devolve a ocorrência como aproximada (teto 1, `atencao`). O `EvaluateRiskService` recebe só ocorrências localizadas (`locatedOccurrences`, obrigatório), da cena ou da região.
    - **`by-coordinates`:** `GetLocationAlertService` recebe `preparedPointScope` (montado em `app.ts`): `HistoricalWeightLookup.nearestPreparedPointId` acha o ponto preparado a até 30 m (o mesmo casamento do peso), e o `SceneOccurrenceScopeBuilder` monta o escopo dele. Falha nessa busca só gera `logger.warn`, e a decisão segue sem trechos.
    - **Simulação por trecho** (`segment-simulation.ts`): o escopo guarda todos os trechos da cena (`sceneSegments`, de `collectSceneSegments` em `probable-segments.ts`, com distância e visibilidade). `buildSegmentSimulation` escolhe o trecho (crônico primeiro, depois o mais próximo; o provável só em trecho crônico) e devolve as ocorrências localizadas ou os prováveis sintéticos, que substituem os reais antes do `decideSceneLevel`. Sem escopo ou sem trecho que sirva, `BadRequestError`.
    - **Cobertura** (`decision.coverage`): `prepared` (índice da cena com trechos), `pilotHistory` (algum trecho com dia de alagamento em 5 anos) e `stationWithinRadius` (`findNearestCgeStation` a até 4 km). O frontend mostra na aba Técnico (`TechnicalInspectorTab`).
  - `collectProximityStreetNames` fica só no fallback sem preparação e no "Y por nome" informativo dos cenários. Sem vias carregadas, o texto da peça avisa que os alagamentos nas vias não foram verificados (B-10, `build-player-editorial.ts`).
- **Geocodificação (`NominatimGeocodingProvider`):** busca textual restrita a `BR-SP` (*viewbox* RMSP) com `User-Agent` dedicado, fila serial interna de `>= 1100 ms` entre chamadas e cache TTL de `86400 s`.

---

## 3. Camada de Armazenamento Única e Coletor da Temporada

### 3.1 Armazenamento (B-36, DEC-18)

- **SQLite nativo (`node:sqlite`, Node ≥ 22.13)**, sem dependência nem compilação nativa. O arquivo vem de `STORAGE_PATH` (padrão `backend/data/ooh-alerta.sqlite`, fora do git).
- **WAL + `busy_timeout`:** o coletor e o backend podem usar o mesmo arquivo ao mesmo tempo.
- **Migrações versionadas em código** (`src/storage/migrations.ts`, tabela `schema_migrations`), aplicadas ao abrir. Nunca se edita uma migração aplicada: acrescenta-se uma versão.
- **Contratos em `src/repositories/*-repository.ts`** e implementações em `src/repositories/sqlite/`. Os testes de contrato rodam contra `:memory:`. Os payloads JSON guardados são reidratados com Zod, sem `any`.
- **Seed por migração:** uma migração pode ter um passo `seed(db)`, executado depois do `sql` na mesma transação. Ele também nunca muda depois de aplicado; dados novos entram como nova versão.
- **Pontos OOH (B-37, migração v3 `pontos-monitorados`):**
  - `ooh_points` guarda `status` (`rascunho`, `revisado`, `publicado`), `origin` (`curado`, `tela`, `importado`), `campaign` e `current_revision`.
  - `ooh_point_revisions` guarda cada versão do ponto (`payload_json` com o `OohAsset` completo e o `method` que a gerou).
  - O seed grava os 7 pontos curados **exatamente como estão** em `curated-ooh-geometries.ts`: revisão 1, `revisado`, `curado`, método `seed-curado-v1`. O catálogo segue versionado no repositório como rede de segurança e como fonte do replay.
  - `SqliteOohAssetRepository` implementa o mesmo contrato `OohAssetRepository`, lendo a revisão corrente com o schema Zod do catálogo.
- **Revisão 2 dos 7 pontos (B-32, migração v4 `pontos-curados-revisao-2`):** grava o seed `src/repositories/seed/curated-points-v2.json.gz` (gerado por `npm run points:prepare-curated`, com a câmera e a via alvo curadas) como revisão 2, método `servico-preparacao-v1`, e a torna corrente. Só avança pontos ainda na revisão 1. O `.json.gz` (6,3 MB de JSON, 865 KB comprimido) é copiado para `build/` pelo `npm run build`. O `InMemoryOohAssetRepository` sem argumento serve a mesma revisão 2.
- **Leitura sem cópia:** os repositórios de pontos devolvem objetos congelados; o SQLite guarda em memória a revisão já lida por `(ponto, revisão)`, já que uma revisão nunca muda.
- **Pontos salvos pela tela (B-38, migração v5 `pontos-arquivados`):**
  - `OohPointRepository` (contrato em `ooh-asset-repository.ts`) acrescenta a escrita: `createDraft` (rascunho, revisão 1), `addRevision` (nova revisão corrente; nome e campanha acompanham a revisão) e `archive`. `SqliteOohAssetRepository` implementa as duas interfaces, e as leituras nunca devolvem pontos arquivados.
  - Arquivar é exclusão lógica pela coluna `archived_at` (status exposto como `arquivado`). Mudar o CHECK de `status` exigiria recriar `ooh_points`, e o DROP da tabela apagaria as revisões em cascata.
  - Serviços em `src/services/points/`: `SavePointService` (prepara pelo serviço único e grava), `UpdateScreenPointService` (nome e campanha sem nova preparação; coordenadas com nova preparação) e `ArchiveScreenPointService`. Só pontos de origem `tela` podem ser editados ou arquivados (`403` para os curados).
  - As fontes de um local ficam em cache por coordenada arredondada (`loadPointSources`), compartilhado entre o clique livre, o Preview e o salvar.
- **A API abre o armazenamento:** sem `oohAssetRepository` injetado, `buildApp()` abre `STORAGE_PATH`, aplica as migrações pendentes e fecha a conexão no `onClose`. Nos testes, `STORAGE_PATH=':memory:'`. O coletor e o replay não mudam.
- **Paridade do seed:** `src/scenarios/seed-scene-parity.spec.ts` roda os 8 cenários lendo os pontos do catálogo em memória e do SQLite semeado e exige a mesma cena em todos os passos, ignorando só os campos de relógio (`evaluatedAt`, `fetchedAt`). Desde a revisão 2 a cena inteira é comparada a cada 3 h e o nível em todos os passos.
- **Base histórica do CGE (B-13, migração v6 `base-historica-cge`):**
  - `cge_history_days` guarda a cópia de cada dia de `dataBusca`: `status` (`ok` / `erro`), data devolvida (V-03), contagem, hash e HTML bruto comprimido (`raw_html_gz`, gzip, para reprocessar se o parser mudar).
  - `cge_history_occurrences` guarda uma linha por ocorrência, com a mesma chave do coletor ao vivo (`buildCgeOccurrenceKey`).
  - Fica separada de `cge_flooding_*`, cujas colunas de primeira e última aparição medem o atraso do V-01.
  - Recoletar um dia substitui as ocorrências dele numa transação. Uma recoleta que falha não apaga uma cópia `ok`.
  - Serviço `CollectCgeHistoryService` (`src/collector/collect-cge-history.ts`): confere a data devolvida e reaproveita o parser e `toCgeFloodingObservations`. Contrato em `CgeHistoryRepository`.
  - Script retomável `npm run history:collect-cge` (padrão: últimos 5 anos até ontem, 2,5 s entre chamadas, só `/v3/`); cada execução vira uma linha em `collector_runs` (fonte `cge-history`). Operação em [docs/12 §5.1](../../docs/12-operacao-local-coletor.md).
- **Localização das ocorrências (B-14, DEC-19, migração v7 `localizacao-ocorrencias`):**
  - **Função pura `locateCgeOccurrence`** (`src/services/history/locate-cge-occurrence.ts`), sobre o `PilotRoadIndex` das vias guardadas nos pontos preparados (sem rede, sem Overpass):
    - a via do CGE casa (`src/utils/street-match.ts`: títulos, preposições, 1 letra de diferença, nomes alternativos com "-", siglas e tipos equivalentes; uma palavra contra duas só idêntica e sem título) com as vias da área de cada ponto da mesma zona do CGE; em ponto de outra zona, só vale o cruzamento resolvido na geometria (v3, porque o CGE muda a zona do mesmo cruzamento ao longo do tempo);
    - a referência vira posição pelo cruzamento com a via de referência (≤ 100 m; acima de 150 m, `fora_do_piloto`), pelo meio do túnel (≤ 1,5 km) ou pela tabela curada (`curated-occurrence-locations.ts`);
    - número e texto livre ficam `aproximada`; referência fora da área, `fora_do_piloto`.
  - **Separado do motor:** o casamento tolerante não muda o `streetsMatch` que o motor usa.
  - **`cge_occurrence_locations`:** uma linha por ocorrência histórica (FK com cascata), com qualidade, método, lat/lon, motivo, pontos, `locator_version` e a impressão dos pontos usados (id + `preparedAt`). Muda a versão ou os pontos, a posição é refeita.
  - **Serviço e scripts:** `LocateHistoricalOccurrencesService`, `npm run history:locate` (`--force`) e `npm run history:locate-report` (taxa de não localizadas por ponto e bairro, pares recorrentes para a tabela curada). A tarefa `cge-history` do coletor localiza os dias que acabou de coletar.
  - **Cenários:** desde o PR 4A o "Y por posição" é a régua das métricas; o "Y por nome" fica informativo ([docs/11 §8.1](../../docs/11-matriz-decisao-motor-risco.md)).
- **Agregados por trecho (B-15, migração v8 `historico-por-trecho`):**
  - **`aggregateFloodHistory`** (`src/services/history/aggregate-flood-history.ts`) usa a unidade **dia com alagamento no trecho**:
    - a posição do CGE (`trecho`) é encaixada no trecho mais próximo da própria via da ocorrência, a até 30 m;
    - o ponto SIGRC é encaixado em qualquer trecho a até 30 m;
    - CGE e SIGRC no mesmo dia e trecho contam uma vez;
    - as aproximadas são contadas por via.
  - **`AggregateFloodHistoryService`** grava `segment_flood_history`, `street_flood_history`, `point_history_quality` e `history_aggregations` (uma linha: referência, cobertura, dias sem cópia, versão do localizador e impressão dos pontos). Ele recalcula tudo a cada execução (`npm run history:aggregate` e tarefa `cge-history`), com os períodos 6m/1a/2a/3a/5a terminando ontem.
  - **`GET /v1/history/flooding`** (`GetFloodingHistoryService`): junta os agregados com a geometria e o papel dos trechos guardados no ponto. Marca `stale` quando os pontos foram preparados de novo depois da agregação. Sem armazenamento, responde `503`.
- **Pontos crônicos e peso histórico (B-17, migração v9 `pesos-historicos`):**
  - Valores provisórios em `src/services/history/provisional-history-thresholds.ts`: crônico com ≥ 3 dias em 5 anos; peso de 0,75 a 1.
  - `historical-weight.ts` calcula os pesos dos pontos (dias-trecho a ≤ 300 m) e das regiões (dias com ocorrência no bairro do CGE).
  - A agregação grava `historical_weights`.
  - Na API:
    - `HistoricalWeightRegionRepository` aplica o peso das regiões sobre o catálogo em memória, que agora traz só a base de 0,75;
    - `GetLocationAlertService` recebe `pointHistoricalWeight` para o ponto preparado a até 30 m da coordenada.
  - O peso só entra no `riskScore`. O `GET /v1/history/flooding` marca `chronic` por trecho e traz o peso e os crônicos por ponto.
- **Estado da rotina de evidências (migração v10 `estado-das-evidencias`, PR 4E; B-47 e B-06 completos):**
  - `evidence_states`: estabilidade por evidência (`forecast:*`, `inmet:*`, `station:*`), com nível estável, subida em confirmação e base da histerese;
  - `station_evidence_states`: estado de cada estação (CGE e posto do CEMADEN): amostras, intensidade, efetiva, quarentena, nível estável e as leituras de referência (primeira, última e última chuvosa);
  - `evidence_routine_runs`: um registro por ciclo (`em_andamento`, `ok` ou `erro`), com `start_kind` (`continuo`, `retomada` ou `inicio_limpo`) e, no primeiro ciclo depois de iniciar, `gap_minutes` (a lacuna desde o ciclo anterior). Os intervalos entre os ciclos são os períodos sem rotina.
  - `SqliteEvidenceStateRepository` grava o estado e fecha o ciclo numa transação só.
- **Monitoramento dos pontos (migração v11 `monitoramento-dos-pontos`, PR 4F; B-39):**
  - `monitoring_runs`: uma linha por execução (`em_andamento`, `ok` ou `erro`), com `start_kind` (`continuo`, `retomada` ou `inicio_limpo`), `gap_minutes`, pontos avaliados e com falha, e mudanças gravadas. Os intervalos sem execução maiores que 2 intervalos são as lacunas da linha do tempo;
  - `point_state_changes`: só as mudanças de nível ou de origem de cada ponto, com o motivo da cena (`scene_driver_kind`), o resumo dos trechos (`segment_summary_json`: contagem por `segmentState`, vias que elevam e via citada) e o porquê (`inicio`, `mudanca` ou `retomada`);
  - `point_daily_summaries`: por ponto e dia de São Paulo, minutos em cada nível, alertas (entradas em ALERTA ou CRÍTICO), primeiro alerta e nível máximo;
  - `SqlitePointMonitoringRepository` grava as mudanças, soma o resumo e fecha a execução numa transação só.
- **Próximas tabelas, por novas migrações:** PostGIS fica como evolução futura (F-04).

### 3.2 Coletor da temporada de chuvas (B-43 + B-01)

O coletor só guarda dados brutos e nunca decide risco. Roda fora do servidor HTTP, com `npm run collect:season`.

| Fonte | Intervalo | O que guarda |
| :--- | :--- | :--- |
| `alagamentos.jsp` (CGE) | 5 min | Cópia com hash dos pontos parseados (HTML bruto só quando muda) e acompanhamento de cada ocorrência: primeira aparição, mudanças de status e primeira cópia inativa (V-01) |
| `estacao.jsp` (CGE) | 5 min | Leitura das 32 estações listadas em `estacoes-meteorologicas.jsp` (status `ok`, `sem-chuva`, `sem-dados` ou `erro`) |
| `getJson2.php` (CEMADEN) | 10 min | Leituras dos 79 pluviômetros da capital (B-48) em `cemaden_readings`, uma linha por medição (`station_id` + `measured_at`, horário do CEMADEN em UTC): chuva dos últimos 10 min e acumulados de 1 h a 96 h. Coordenadas no catálogo `src/providers/cemaden/cemaden-stations.ts`, gerado por `npm run cemaden:stations` |
| GeoSampa WFS SIGRC | 6 h | `risco_ocorrencia_alagamento` e `_inundacao` inteiras, com upsert por camada e `cd_identificador` (`firstSeenAt` / `lastSeenAt`) |
| INMET | 15 min | Avisos vigentes para a capital, com upsert por id |
| Open-Meteo | 60 min | Previsão como emitida para todos os pontos salvos não arquivados (curados e da tela; B-53) |
| `alagamentos.jsp?dataBusca=` (CGE, B-13) | 6 h | Fonte `cge-history`: D-1 e os últimos 7 dias ainda sem cópia final (feita depois das 06:00 do dia seguinte), com 2,5 s entre chamadas |

- **Cada execução fica em `collector_runs`**, com ok ou erro. Daí saem as **lacunas sem coleta** (`collect:status`), e nenhum dado é inventado.
- **A falha de uma fonte não derruba as outras.** Os intervalos ficam alinhados ao relógio (`:00`, `:05`...).
- **O coletor respeita o `robots.txt` do CGE:** só usa caminhos em `/v3/`.
- **Relatório do V-01:** `report:cge-latency` (`src/collector/cge-latency-report.ts`) mede o atraso só nas ocorrências cobertas por coleta contínua.

### 3.3 Cenários de referência (B-35)

- **Fixtures:** `src/scenarios/__fixtures__/<data>/` guarda o HTML do CGE do dia e a série horária do Open-Meteo de cada ponto curado, gravados por `scenarios:record` (que confere a data devolvida pelo CGE).
- **Replay:** `run-reference-scenarios.ts` roda o `GetPlayerSceneService` real, sem rede, em passos de 15 min ao longo do dia. Cada ponto roda com um tracker de estabilidade próprio (`historicalStability`), alimentado pelo horário de cada passo. O replay não tem INMET, estações nem GeoSampa.
- **Métricas e baseline:** as métricas seguem o [docs/11 §8](../../docs/11-matriz-decisao-motor-risco.md), com valores provisórios em `provisional-thresholds.ts`. A régua (`metrics`) é o Y por posição: a ocorrência conta para o ponto quando o localizador v3 a põe no trecho a até 300 m (`ocorrencia-no-trecho-a-300m`); o Y por nome sai em `nameMetrics`, só informativo. Os bairros dos pontos vêm do snapshot `point-cge-neighborhoods.json`. A baseline fica em `reference-baseline.json` (regravada no PR 4A).
- **Regressão:** `reference-scenarios.spec.ts` impede que falso alarme, alerta perdido e cansaço de alerta piorem.

### 3.4 Motor por classes de evidência e rotina de evidências (etapa 1; completa no PR 4E)

Etapa 1 do antialarmismo ([docs/11](../../docs/11-matriz-decisao-motor-risco.md) §1, §3 e §6), ainda sobre o motor por cena.

- **`EvaluateRiskService` (B-05):** classifica os sinais em modelo (previsão ou INMET vigente de chuva, rank ≥ 2), observação local (estação até 4 km) e ocorrência próxima. Modelo sozinho ou observação sozinha ficam em ATENÇÃO; modelo + observação, ALERTA; ocorrência próxima, ALERTA ou CRÍTICO. O peso histórico só entra no score. Devolve `evidenceOrigin`.
- **Ocorrência próxima:** na cena (Player e lista de pontos), as ocorrências localizadas por `locateLiveOccurrences` (acima) chegam ao `EvaluateRiskService` com teto e efeito: `eleva` define ALERTA ou CRÍTICO respeitando o teto, `atencao` garante ATENÇÃO com origem `confirmado`, `tecnica` não muda nada. O `GetPlayerSceneService` passa o escopo como promise, para não serializar a busca do Overpass com as fontes de risco. Nas regiões, `locateRegionOccurrences` (PR 4D) trata a ocorrência no bairro da região como aproximada, com teto ATENÇÃO, e o `selectNearbyOccurrences` foi removido (`occurrence-proximity.ts` guarda só `listActiveStreets`).
- **`EvidenceStabilityTracker` (B-06 v1):** estado em memória **por evidência** (`forecast:<lat>:<lon>`, `inmet:<ibge|coord>`, `station:<id>`), com confirmação e histerese por classe (`provisional-evidence-thresholds.ts`). Tempo real usa sempre a instância da app; consulta histórica por HTTP não usa; o replay liga por opção. Ocorrências não passam pelo tracker na v1, porque o CGE já atrasa o encerramento.
- **`CityEvidenceRoutine` (B-47 v1 + B-46):** criada em `app.ts` quando `EVIDENCE_ROUTINE_ENABLED=true`, iniciada no hook `onReady` e parada no `onClose`. A cada `EVIDENCE_ROUTINE_INTERVAL_SECONDS` (padrão 300):
  1. lê as 28 estações do catálogo pelo cache compartilhado (`cge-sp:station:<id>`, 500 ms entre estações), com o horário da leitura vindo do cache (a página não traz horário);
  2. calcula a intensidade recente (janela de ~15 min, zeramento tratado) e a efetiva com decaimento (meia-vida de 15 min), em `rain-intensity.ts`;
  3. aplica a quarentena: no primeiro ciclo forte, salto implausível ou vizinhas (até 10 km) todas abaixo de 1/4; liberada por chuva nova no ciclo seguinte ou por vizinha;
  4. atualiza o nível estável por estação e avalia regiões e pontos curados, o que mantém a previsão e o INMET estáveis mesmo sem requisição.
- **Versão completa (PR 4E, B-47, B-06 e B-48):**
  - **Estado gravado:** ao fim de cada ciclo, a rotina grava o estado das estações e a estabilidade (`EvidenceStabilityTracker.exportStates`, só as evidências observadas nas últimas 2 h) e fecha o registro do ciclo, numa transação (`stateRepository`). Uma falha de gravação só gera `logger.warn`.
  - **Retomada conservadora:** no primeiro ciclo, o estado gravado volta se tiver até 1 ciclo (`resumeMaxAgeCycles`); a estabilidade restaurada não sobrescreve uma evidência já observada nesta execução (`importStates`). Mais velho, é descartado e as evidências precisam ser confirmadas de novo. A lacuna fica em `gap_minutes`.
  - **CEMADEN (B-48):** a rotina lê de `cemaden_readings` as medições gravadas pelo coletor (últimos 90 min), sem chamar o CEMADEN. O posto manda uma medição a cada 10 min só quando chove (sem chuva, uma por hora), então a intensidade é a soma das medições numa janela de 30 min terminada 10 min antes do ciclo (atraso de publicação), e medição ausente vale como "sem chuva". Quarentena (uma medição acima de 25 mm, ou vizinhas das duas redes todas abaixo de 1/4) e estabilidade (`station:cemaden:<id>`) são as mesmas do CGE. Posto sem medição há mais de 75 min está parado. Sem o coletor rodando, o CEMADEN fica ausente.
  - **Observação local:** a estação mais próxima com leitura recente a até 4 km, das duas redes (`network`). A cobertura ganha `cemadenWithinRadius` (`hasActiveCemadenWithin`).
- **Monitoramento dos pontos (`PointMonitoringRoutine`, PR 4F, B-39):** criada em `app.ts` com o armazenamento e `MONITORING_ENABLED=true`, e chamada pela rotina de evidências depois de cada ciclo (`warmKnownLocations`, no lugar do aquecimento pela lista de pontos), com `runIfDue` no intervalo próprio (`MONITORING_INTERVAL_SECONDS`, padrão 300).
  - Avalia, um por vez, os pontos de `OohAssetRepository.listAll()` (sem os arquivados) pelo `GetPlayerSceneService`, e resume a cena em `summarizePointScene`. O clique livre nunca entra.
  - Grava só a mudança de nível ou de origem; ponto novo grava `inicio`. Os minutos desde a execução anterior vão para o nível que valia.
  - **Lacuna e retomada:** sem execução por mais de 2 intervalos é `inicio_limpo`: o período não é creditado e cada ponto grava o estado de novo (`retomada`). No reinício a até 2 intervalos, `retomada`: o último estado gravado vale como anterior.
  - Falha de um ponto só gera `logger.warn` e conta em `points_failed`; falha da execução fica como `erro`, e a próxima recomeça do armazenamento.
  - `GetPointTimelineService` monta a linha do tempo (`GET /v1/player/points/:id/timeline`).
- **Limites:** ocorrências não passam pela rotina; o coletor da temporada continua separado e lê as estações do CGE por conta própria.

## 4. Evolução para Pontos OOH Reais (Planilha / PostGIS)

Quando a relação oficial de pontos OOH for integrada na Fase 2:
1. `OohAssetRepository` e `RegionRepository` recebem implementações `Prisma/PostGIS` preservando exatamente os contratos usados pelos serviços de alertas e `/v1/player/*`.
2. **Spatial Clustering:** pontos OOH próximos (célula de 2–3 km) compartilham o cache meteorológico enquanto preservam matching individual por corredor e histórico de risco.

---

## 5. Resiliência, Proteção DOOH e Tolerância a Falhas

- **Isolamento de falhas externas:** fontes são consultadas em paralelo (`Promise.allSettled`) com timeouts explícitos, *stale fallback* no `MemoryCache` e degradação graciosa em `/v1/player/scene` (falha total do Overpass ou GeoSampa retorna HTTP `200` com `roads.features: []` / `geoSampaZonesCount: 0` e status `"error"` na respectiva fonte).
- **Proteção de Feeds RSS (`/feed.xml`):** endpoints XML/RSS rejeitam `date` e `time` com HTTP `400` para impedir que um player em campo exiba replay histórico como alerta ao vivo.
