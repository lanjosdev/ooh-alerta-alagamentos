# 09 — Escopo: Cadastro e Importação dos Pontos OOH da Campanha

> **Status:** Proposto — decisão fechada de que o cadastro/importação **vai existir** caso o projeto seja aprovado. A geração de imagem/vídeo no servidor fica registrada apenas como **evolução futura**.
> **Relacionados:** [03 — Escopo da PoC](./03-escopo-poc-player-dooh.md) · [04 — Vias Vizinhas](./04-escopo-alertas-vias-vizinhas.md) · [06 — Antialarmismo](./06-criterios-horizonte-e-antialarmismo.md) · [07 — GeoSampa](./07-avaliacao-geosampa-suscetibilidade.md) · [08 — Base Histórica](./08-escopo-base-historica-alagamentos.md)

Se o projeto for aprovado, a lista de pontos OOH participantes será enviada pela **exibidora (JCDecaux)**, para uma campanha publicitária do Itaú (informação de contexto, sem impacto técnico). Os responsáveis pela lista provavelmente **não são técnicos**. A campanha roda nos relógios urbanos por **no máximo 4 meses**. Este documento define como esses pontos chegam ao **mesmo nível de qualidade dos 7 pontos curados** da PoC, mantendo o esforço do cliente mínimo. Define também como os pontos são **guardados e monitorados continuamente** (seção 5).

---

## 1. Princípios

- **O esforço do cliente é mínimo:** uma planilha simples, com 4 colunas obrigatórias, e uma conversa técnica única sobre o player.
- **A inteligência espacial fica do nosso lado:** via, pistas do corredor, vizinhas, apelidos, dados estáticos e câmera são produzidos pelo processo de importação.
- **Quem define a qualidade é o processo, não a origem do ponto:** catálogo, pontos importados e clique livre passam pelo mesmo serviço de preparação.

---

## 2. Como o Catálogo Curado é Gerado Hoje

- O script `backend/scripts/fetch-curated-geometries.ts` (`npm run fetch:curated-geometries`) parte de **sementes escritas à mão**. Para cada ponto, alguém definiu o filtro por nome das vias a incluir, quais delas são a via alvo, os **apelidos** para o CGE e a **câmera**. O script baixa as vias do OSM num quadrado de ~1,5 km e grava o snapshot em `curated-ooh-geometries.ts`.
- O repositório (`InMemoryOohAssetRepository`) valida o catálogo com Zod e **exige exatamente 7 ativos** (`.length(7)`).
- **O contrato está pronto** (`OohAssetRepository` / `OohAsset`), mas **o julgamento humano embutido nas sementes não escala** para dezenas ou centenas de pontos.

---

## 3. O que Pedir ao Cliente

### 3.1 Separar comercial de técnico

| Tipo | Quem responde | Frequência |
| :--- | :--- | :--- |
| **Lista de pontos** (quais telas participam) | Atendimento / mídia da exibidora ou da agência | Por campanha, com atualizações |
| **Perguntas sobre o player** (HTML5 ou só imagem/vídeo, CMS, forma de entrega, resolução) | Equipe técnica / operações da exibidora | Uma vez (em geral, padrão para toda a rede) |

### 3.2 Planilha — colunas obrigatórias

| Campo | Exemplo | Por quê |
| :--- | :--- | :--- |
| **Código do ponto** (o que a exibidora já usa) | `SP-1234` | Identificação e atualizações sem duplicar. |
| **Endereço com referência** | "Av. Roberto Marinho, 1500, em frente ao nº 1480" | Localização e conferência da coordenada. |
| **Latitude e longitude** | `-23.6180, -46.6838` | Precisão. Exibidoras grandes costumam ter no cadastro de inventário **(a confirmar)**; se faltar, o endereço preciso basta. |
| **Formato da tela** | `vertical` / `horizontal` | Define o layout (`9:16` / `16:9`). |

### 3.3 Planilha — colunas desejáveis

| Campo | Como pedir em linguagem simples |
| :--- | :--- |
| **Para quem a tela está virada** | "A tela é vista por quem vai sentido Centro ou sentido bairro?" ou "de frente para qual rua?" |
| **Tipo de mídia** | `imagem` / `vídeo` (todas as telas são digitais). Pode vir da conversa técnica, se for padrão da rede. |
| **Resolução, duração do slot, formatos aceitos** | Idem: preferencialmente da conversa técnica. |
| **Foto do local** | Ajuda a confirmar via e sentido na revisão. |

### 3.4 Cuidados práticos

- **Modelo de planilha (Excel)** com colunas fixas, listas de opções e uma linha de exemplo preenchida.
- **Mobiliário com duas faces digitais** (ex.: abrigo de ônibus): cada face pode ser vista por um sentido diferente e deve ser tratada como **um ponto por face**. Perguntar explicitamente.
- **Coordenadas imprecisas** (sede, centro do quarteirão) são detectadas na importação e marcadas para revisão.
- **Fluxo de ida e volta:** a importação devolve uma **lista curta de pendências** em linguagem simples (ex.: "o ponto SP-1234 está a 200 m do endereço informado; qual está certo?").
- **Atualizações durante a campanha** (pontos que entram ou saem) usam o código do ponto como chave.

---

## 4. Processo de Importação (do nosso lado)

| Etapa | O que faz |
| :--- | :--- |
| **1. Importar e validar** | Validação com Zod, remoção de duplicados e conferência coordenada × endereço (geocodificação reversa). Gera o relatório de pendências. |
| **2. Ancorar na via** | Encaixe na via mais próxima **pela distância até a linha** (limite ~30 m, mesmo critério dos 7 pontos), usando a face/sentido da tela para escolher via e sentido. Agrupa as **pistas do mesmo corredor** como via alvo. |
| **3. Extrair vias** | Snapshot das vias OSM no raio de influência ([docs/04](./04-escopo-alertas-vias-vizinhas.md)), **sem filtro por nome**, incluindo as vizinhas. Em volume, processar um **extrato local do OSM de SP** (Geofabrik) em vez da API pública do Overpass. |
| **4. Gerar apelidos** | **Tabela global de apelidos** (números por extenso, abreviações, títulos) + nomes de via que a CGE já usou nos arredores ([docs/08](./08-escopo-base-historica-alagamentos.md)). |
| **5. Enriquecer** | Snapshot GeoSampa (manchas 5/25/100), zona e estação CGE, subprefeitura, pontos crônicos próximos e peso histórico calculado ([docs/07](./07-avaliacao-geosampa-suscetibilidade.md), [docs/08](./08-escopo-base-historica-alagamentos.md)). |
| **6. Câmera automática** | Centro no ponto, rotação alinhada à via ou à face da tela, zoom proporcional ao raio. Ajuste manual só quando necessário. |
| **7. Revisão humana** | Modo de revisão na aplicação, mostrando a peça de cada ponto em sequência, com status **rascunho → revisado → publicado** e alertas para casos ambíguos (encaixe incerto, via sem nome, nenhuma vizinha). |
| **8. Publicar** | Gravação na camada de armazenamento única (seção 5.2), sem o limite de 7, mantendo o contrato do repositório. Para uma campanha de até 4 meses com dezenas de pontos, o SQLite (DEC-18) basta; PostGIS fica como evolução futura. |
| **9. Manter** | Atualização periódica do OSM, revalidação dos pontos e histórico de versões por ponto. |

**Impactos no frontend:** o contador fixo "Pontos OOH (7)" passa a ser dinâmico, o Mapa Explorador precisa de **agrupamento de marcadores** e a lista de pontos precisa de busca.

### 4.1 Paridade com o clique livre

As etapas 2 a 6 devem formar **um serviço único**. O **clique livre usa o mesmo serviço, sem a revisão humana**. Isso elimina por construção a diferença atual entre catálogo e clique livre (seção 6), que passa a ser apenas "revisado" × "automático".

**Entregue (B-32, etapa 2, 01/12/2026):** `PreparePointService` (`backend/src/services/points/`) faz as etapas 2, 3, 4 (tabela global), 5 (manchas GeoSampa graduadas, estação e zona CGE) e 6 (câmera automática) para o catálogo, o clique livre e os pontos salvos. Os 7 curados foram preparados por ele com a câmera e a via alvo curadas (revisão 2, migração v4); o clique usa a câmera automática e a via alvo ancorada. Ficam para depois, na etapa de enriquecimento: bairros limítrofes (B-44), pontos crônicos e peso histórico (B-17). Detalhes em [`backend/docs/architecture.md` §2.4](../backend/docs/architecture.md).

A importação da planilha passa a ser **"salvar vários pontos de uma vez"**: ela reaproveita o serviço de preparação, a camada de armazenamento, o fluxo de revisão e o monitoramento (seção 5). O que é específico da importação é só a leitura e validação da planilha, o **processamento em lote** (fila com intervalo entre chamadas e retomada, para respeitar os limites do Overpass e do GeoSampa) e a **revisão em lote** (lista com filtro por status e pendência).

---

## 5. Pontos Monitorados, Armazenamento e Operação da Campanha

### 5.1 Como os 7 pontos funcionam hoje

- **Parte fixa:** vias, via alvo, apelidos e câmera vêm de um arquivo gerado uma única vez pelo script de curadoria e embutido no código. Não se atualiza sozinho.
- **Parte calculada na hora:** a lista de pontos (`/v1/player/assets`) e a cena (`/v1/player/scene`) recalculam o risco a cada chamada. O frontend repete as chamadas a cada 60 s **enquanto a página está aberta**.
- **Não há rotina no backend:** com a página fechada, nada é avaliado nem guardado. Não existe histórico de estados por ponto, de que a estabilidade (C7 do [docs/06](./06-criterios-horizonte-e-antialarmismo.md)) precisa.
- **Incluir um ponto exige mudança de código** (script, edição, troca do `.length(7)`, gates e nova versão).

### 5.2 Ponto monitorado e camada de armazenamento

- **Produto = acompanhamento do dia atual.** O que o cliente pede é a situação ao vivo da via alvo e das vizinhas de cada ponto. A visualização de cada ponto é **fixa** (mesmo enquadramento); mudam só os textos e as manchas. O replay histórico é **ferramenta de desenvolvimento e testes**, não funcionalidade para o cliente.
- **Parte fixa × parte variável:** a parte fixa (mapa, câmera, vias, trechos, suscetibilidade) é preparada uma vez por ponto e guardada. A parte variável (estado de cada trecho, manchas e texto) é calculada a cada ciclo.
- **Camada de armazenamento única** (DEC-18 no [docs/10](./10-roadmap-e-backlog.md)), usada por pontos, estados, cópias da Defesa Civil e base histórica. **Decidida em 30/11/2026: SQLite nativo** (`node:sqlite`). Não tem dependência nem compilação nativa, e o modo WAL deixa o coletor e o backend usarem o mesmo arquivo ao mesmo tempo. Entregue na etapa 0 (B-36), com migrações versionadas e contratos de repositório ([`backend/docs/architecture.md` §3](../backend/docs/architecture.md)); já guarda os dados do coletor da temporada (B-43). Pontos, estados e linha do tempo entram por novas migrações (B-37, B-47, B-39).
- **O que é guardado e por quê:**

| Necessidade | Por que precisa ser guardado |
| :--- | :--- |
| Salvar ponto pela tela | O ponto precisa sobreviver a reinícios e novas versões do servidor. |
| Preparação revisada | Vias, via alvo corrigida à mão, apelidos e câmera não podem ser recalculados a cada consulta nem perder a correção manual. |
| Monitoramento contínuo | A rotina precisa de uma lista consultável de pontos a avaliar. |
| Estabilidade e histórico | Subir de nível só após ciclos seguidos exige lembrar o estado anterior de cada ponto. |
| Revisão | Status rascunho → revisado → publicado e versões anteriores por ponto. |
| Origem / campanha | Separar pontos de demonstração e cliques salvos dos pontos oficiais da campanha. |

- **Clique livre não é persistido:** é consulta pontual, calculada e descartada.

### 5.3 Os 7 pontos curados no armazenamento

- Entram como **primeiros registros** por migração (seed), **com os dados exatamente como estão**, marcados como revisados. Recalcular só por ação explícita e nova revisão.
- **Teste obrigatório:** a cena de cada um dos 7 pontos, no mesmo cenário de replay, é idêntica antes e depois da migração. O resultado de alerta e mancha **não muda**; ganha-se edição sem nova versão, monitoramento e histórico.
- O seed continua **versionado no repositório**, como rede de segurança para recriar os pontos se o armazenamento falhar.
- **Entregue (B-37, etapa 2):**
  - A migração v3 (`pontos-monitorados`) cria `ooh_points` e `ooh_point_revisions` e grava os 7 pontos como revisão 1, `revisado`, origem `curado`.
  - A API lê os pontos do SQLite (`STORAGE_PATH`), com o mesmo contrato `OohAssetRepository`.
  - O teste de paridade roda os 8 cenários de referência e confirma a cena idêntica em todos os passos. A baseline não mudou.
  - Detalhes em [`backend/docs/architecture.md` §3.1](../backend/docs/architecture.md).

### 5.4 Salvar ponto pela tela

Clicar ou buscar um endereço, conferir o Preview, ajustar a via alvo se precisar, dar um nome e salvar. O ponto entra como **rascunho**, na mesma lista dos pontos curados e importados, com o campo de **origem/campanha**.

**Entregue (B-38, etapa 2, 01/12/2026):**
- **Salvar:** pelo clique, pela busca de endereço ou por **coordenadas coladas** na busca ("lat, lon", ex.: -23.5422, -46.5820), que vão direto ao ponto sem Nominatim. O frontend valida formato e faixa. No painel abaixo do Preview: nome, via alvo (entre os candidatos da preparação) e campanha. O ponto é preparado pelo serviço único (B-32) e entra como rascunho, origem `tela`.
- **Editar (decisão de 01/12/2026, versão mínima):** só pontos salvos pela tela. Nome e campanha geram uma nova revisão **sem** nova preparação. Trocar as **coordenadas** prepara o ponto de novo (pode levar dezenas de segundos por causa do Overpass), gera nova revisão e pede de novo a via alvo entre os candidatos do novo local.
- **Excluir vira arquivar:** exclusão lógica (status `arquivado`, migração v5 com a coluna `archived_at`). O ponto sai da lista e da cena, mas o histórico fica para o monitoramento e o relatório (B-39, B-41).
- **Os 7 curados ficam protegidos:** não podem ser editados nem arquivados por essas rotas.
- **Fica para o B-33:** editar via alvo e câmera sem mudar o local, revisão e publicação.
- Contrato em [`backend/API.md`](../backend/API.md) ("Pontos salvos pela tela").

### 5.5 Monitoramento contínuo

- **Rotina dentro do próprio backend**, ligada e configurada por variáveis de ambiente (ex.: `MONITORING_ENABLED`, intervalo). Sobe junto com o servidor.
- **Versão enxuta:** ciclo a cada **5 min** (alinhado ao cache do CGE), **só pontos salvos** (nunca cliques livres), guardando **só mudanças de estado e um resumo diário**. Primeiro sem tela nova: uma consulta na API com a linha do tempo do ponto.
- **Ganhos:** prova do que o sistema fez no dia (antecedência em relação ao CGE), medição do atraso do CGE (V-01) de graça, estabilidade real, Preview instantâneo (lê resultado pronto) e fidelidade ao uso real (a tela de rua não tem ninguém clicando).
- **Custos:** disco e escrita desprezíveis (poucos KB/dia guardando só mudanças); leitura **melhora**; fontes externas com carga baixa (CGE e INMET uma vez por ciclo para a cidade toda; pontos salvos não chamam o Overpass; GeoSampa com cache de 24 h). **O impacto real é exigir servidor ligado 24 h** (DEC-20).
- **Desenvolvimento local:** roda enquanto o backend estiver no ar. Os **períodos sem monitoramento são registrados** e aparecem como tal na linha do tempo, sem estados inventados. Ao reiniciar, a **retomada é conservadora**: as evidências precisam de novo das confirmações de estabilidade.
- **Estabilidade por evidência, não por ponto:** o estado estável (C7) é guardado por estação, ocorrência e célula de previsão ([docs/11 §6](./11-matriz-decisao-motor-risco.md)). Assim, clique livre, ponto salvo e ponto importado mostram o mesmo estado. O monitoramento por ponto serve à linha do tempo e ao relatório de campanha.
- **Entregue no PR 4F (07/12/2026, B-39):**
  - **Quando roda:** depois de cada ciclo da rotina de evidências (B-47), no intervalo próprio (`MONITORING_ENABLED`, `MONITORING_INTERVAL_SECONDS`, padrão 300 s). Sem a rotina de evidências ou sem o armazenamento, não há monitoramento.
  - **O que avalia:** cada ponto salvo não arquivado, pelo mesmo serviço da cena do Player. O ponto arquivado sai na execução seguinte; o clique livre nunca entra.
  - **O que grava (migração v11):** a mudança de nível ou de origem do ponto (`point_state_changes`), com o motivo da cena, a via citada, a contagem de trechos por estado e as vias que elevam; o resumo do dia (`point_daily_summaries`: minutos em cada nível, alertas, primeiro alerta e nível máximo); e cada execução (`monitoring_runs`).
  - **Lacunas e retomada:** sem execução por mais de 2 intervalos, o período é lacuna e não é creditado a nenhum nível; na volta, cada ponto grava o estado de novo (`retomada`). Um reinício a até 2 intervalos continua do último estado gravado, sem regravar.
  - **Consulta:** `GET /v1/player/points/:id/timeline?from=&to=` (padrão: últimas 24 h; máximo 31 dias) devolve o estado no início da janela, as mudanças, as lacunas e os resumos ([`backend/API.md`](../backend/API.md)). O ponto arquivado continua consultável.
  - **Substitui o aquecimento:** a lista de pontos deixou de ser avaliada a cada ciclo só para aquecer o cache; o monitoramento já avalia os pontos.
- **Replay do motor (B-52, registrado em 08/12/2026):** a linha do tempo só tem o que a rotina gravou ao vivo. Para rever um dia passado como se fosse ao vivo, o motor roda com relógio simulado sobre o que o coletor gravou (**fiel**, desde 30/11/2026) ou sobre o CGE do dia e a série histórica do Open-Meteo (**aproximado**, antes disso, sem provável). Vale para pontos salvos e coordenada de clique, sem gravar no banco real. Divisão em PRs e estimativa no [docs/10](./10-roadmap-e-backlog.md); a previsão emitida para todos os pontos salvos (B-53) melhora a fidelidade dos pontos fora dos 7 curados.

### 5.6 Implicações da campanha de até 4 meses

- **Perdem importância:** PostGIS, base de trechos da cidade inteira (pontos poucos e fixos), salvar ponto pela tela (útil no desenvolvimento, mas a lista da campanha é importada uma vez) e a camada histórica do Explorador (uso interno).
- **Ganham importância:**
  - **Período do ano (DEC-21):** as chuvas fortes de SP se concentram de dezembro a março. Em época seca, o estado "sem risco" (DEC-09) vira o conteúdo principal.
  - **Calibração antes da estreia:** não há tempo de aprender durante a campanha. A base histórica do CGE e os cenários de referência servem para rodar as temporadas de chuva anteriores e ajustar limiares.
  - **Robustez e operação:** monitoramento estável, aviso à equipe quando uma fonte falha e **controle operacional** (forçar um ponto ao estado normal, pausar alertas, corrigir um texto sem nova versão).
  - **Hospedagem por 4 meses (DEC-20):** servidor 24 h dimensionado só para o período.
  - **Relatório de fim de campanha:** alertas emitidos por ponto, antecedência em relação ao CGE e quantos se confirmaram, gerado a partir do registro do monitoramento.

---

## 6. Diagnóstico: Diferença Atual entre Catálogo e Clique Livre

> **Resolvido na etapa 2 (01/12/2026):** catálogo e clique livre passam pelo mesmo serviço de preparação (B-32), com as mesmas vias (B-12), via alvo (B-08), apelidos (B-09) e suscetibilidade (B-21). O teste de paridade confirma a mesma via alvo e as mesmas vizinhas para um ponto salvo e um clique no mesmo local (seção 9). Diferenças que sobram: a câmera (curada × automática) e, no **primeiro** clique num local, a resposta rápida enquanto a preparação completa termina (`preparation.status = em_andamento`). A tabela abaixo é o diagnóstico anterior.

A **decisão de risco é calculada da mesma forma** nos dois casos (`GetPlayerSceneService` sempre chama a análise por coordenada, e o frontend envia os mesmos parâmetros de cenário). A diferença está em **quais vias são carregadas e qual é a via alvo**:

| Aspecto | Catálogo | Clique livre |
| :--- | :--- | :--- |
| **Origem das vias** | Snapshot local fixo | Overpass ao vivo (raio `300 m`, limite `8 s`). Falha = zero vias, sem mancha; bloqueio de `30 s` para novos cliques fora do cache. |
| **Via alvo** | Curada à mão, com todas as pistas do corredor | `anchorTargetCorridor` (B-08, entregue): corredor com nome mais próximo **pela distância até a linha**, com as pistas do mesmo corredor agrupadas pela chave normalizada e pelos apelidos. Confiança `ok` (≤ 30 m), `incerto` (≤ 150 m) ou `sem_via` (nenhuma pista marcada). Antes: um único nome pelo **vértice** mais próximo, que podia escolher transversal, alça ou pista paralela. |
| **Vias sem nome** | Excluídas no snapshot | Continuam na cena como "Via sem nome", mas **nunca** viram via alvo (nem `service` nem alças sem nome). O título usa a mesma via alvo que acende as pistas. Antes, uma alça sem nome no vértice mais próximo marcava todas as alças sem nome. |
| **Apelidos para o CGE** | `aliases` por ativo + tabela global | Tabela global (B-09, entregue): números por extenso viram dígitos na normalização (OSM "Avenida Vinte e Três de Maio" e CGE "Av. 23 de Maio" casam) e `GLOBAL_STREET_ALIASES` expande os nomes de um mesmo corredor (ex.: Marginal Pinheiros ↔ Av. das Nações Unidas), tanto no nível da cena quanto na mancha de cada via. Nomes que a CGE já usou nos arredores entram com a base histórica ([docs/08](./08-escopo-base-historica-alagamentos.md)). |
| **Câmera** | Fixa e curada | Ajustada às vias do raio de 300 m. |

---

## 7. Evolução Futura: Geração de Imagem/Vídeo no Servidor (Fora de Escopo)

Registrado apenas como possibilidade, caso os players da exibidora não aceitem HTML5. Hoje o projeto entrega a peça como **HTML5 ao vivo** e os dados como JSON/RSS, sem mídia anexada. O [docs/02](./02-pesquisa-stack-e-fontes-dados.md) (Camada 5) já previa um renderizador `Playwright + FFmpeg`.

- **Renderização por mudança de estado:** assinatura do estado da cena por ponto (nível, vias afetadas, textos); só renderiza de novo quando ela muda.
- **Imagem:** quadro estático. Sem animação, o template precisa comunicar com cor, espessura e legenda (linguagem visual de dois eixos do docs/04).
- **Vídeo:** loop sem corte, na resolução e duração de cada ponto.
- **Publicação:** URL estável por ponto (ex.: `/v1/player/assets/{id}/media`) via CDN e feed MRSS com a mídia anexada.
- **Antialarmismo (obrigatório se implementado):** imagem/vídeo fica na tela até ser trocado. Cada peça precisa de **data de validade explícita** (feed e cabeçalho HTTP), **horário de atualização impresso** e definição do estado "sem risco" (campanha normal ou nada) — ver [docs/06](./06-criterios-horizonte-e-antialarmismo.md).
- **Custos:** renderização WebGL headless exige GPU ou renderização por software; dimensionar pelo pior caso (evento de chuva mudando muitos pontos ao mesmo tempo).

---

## 8. Decisões em Aberto

| Tema | Pergunta |
| :--- | :--- |
| Volume | Dezenas ou centenas de pontos? Define se a revisão ponto a ponto é viável. |
| Capacidade do player | Os players da exibidora aceitam HTML5 + WebGL + rede aberta, ou só imagem/vídeo via CMS? |
| Precisão dos dados | A exibidora tem coordenadas e sentido/face das telas no cadastro de inventário? |
| Revisão | Quem revisa os pontos e qual o prazo entre receber a lista e publicar? |
| ~~Persistência~~ | **Decidida (DEC-18, 30/11/2026):** SQLite nativo na camada de armazenamento única. PostGIS é dispensável para a campanha de até 4 meses. |
| Hospedagem | Onde o backend fica ligado 24 h durante os 4 meses da campanha? Obrigatório antes de demonstração ao vivo ou piloto. |
| Período da campanha | Em que meses a campanha roda? Define o peso do estado "sem risco" e as temporadas usadas na calibração. |

---

## 9. Critérios de Aceite (Propostos)

- [ ] Existe um modelo de planilha com as 4 colunas obrigatórias, as desejáveis, listas de opções e exemplo.
- [ ] A importação valida a planilha e gera um relatório de pendências em linguagem simples.
- [ ] Cada ponto importado é ancorado à via pela distância até a linha, com as pistas do corredor agrupadas, vizinhas incluídas e apelidos gerados.
- [ ] Pontos importados passam por revisão (rascunho → revisado → publicado) antes de ir ao ar.
- [x] O repositório aceita qualquer quantidade de pontos, mantendo o contrato `OohAssetRepository` (SQLite, B-37).
- [x] O clique livre usa o mesmo serviço de preparação, e um ponto importado e um clique livre no mesmo local produzem a mesma via alvo e as mesmas vizinhas (B-32, teste de paridade em `prepare-point-service.spec.ts`).
- [ ] O Mapa Explorador suporta a quantidade de pontos (contador dinâmico, agrupamento e busca).
- [x] Os 7 pontos curados estão no armazenamento com cena idêntica à de antes da migração, e o seed segue versionado no repositório (B-37; revisão 2 do serviço de preparação na migração v4).
- [x] Um ponto pode ser salvo pela tela a partir de um clique ou busca, entrando como rascunho com origem/campanha (B-38; também por coordenadas, com edição mínima e arquivamento).
- [ ] O monitoramento contínuo avalia os pontos salvos a cada ciclo, registra mudanças de estado e períodos sem monitoramento, e retoma de forma conservadora após reinício.
- [ ] Existe controle operacional para forçar um ponto ao estado normal, pausar alertas e corrigir textos sem nova versão.
- [ ] O registro do monitoramento gera o relatório de fim de campanha.
- [ ] Os gates obrigatórios do `backend/` e do `frontend/` passam com código de saída `0`.
