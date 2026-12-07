# 06 — Decisão: Horizonte de Risco em Horas e Critérios Antialarmismo

> **Status:** Decisão de escopo fechada (horizonte e princípios). A etapa 1 do roadmap (30/11/2026) implementou C1 a C4, C6, C7 (em memória) e C9, e C5 de forma provisória; C10 e C11 seguem para as etapas 3 e 4 (seção 2.3).
> **Relacionados:** [01 — Viabilidade](./01-analise-briefing-e-viabilidade.md) · [03 — Escopo da PoC](./03-escopo-poc-player-dooh.md) · [04 — Vias Vizinhas](./04-escopo-alertas-vias-vizinhas.md) · [05 — Fontes em Tempo Real](./05-avaliacao-fontes-tempo-real.md)

---

## 1. Decisão

- **O projeto não segue literalmente a promessa "High flood risk in 30 min" do briefing.** O briefing provavelmente foi elaborado sem validação técnica da realidade de São Paulo e da disponibilidade de dados dos órgãos responsáveis. O [docs/01](./01-analise-briefing-e-viabilidade.md) já registrava que nenhum órgão público brasileiro fornece previsão determinística rua a rua com 30 minutos de antecedência.
- **Meta de sucesso:** informar **risco de chuva e alagamento em escala de horas (1 a 6 h)**, de forma **criteriosa**.
- **Princípio central:** a peça **não pode passar informação alarmante, antecipada demais ou infundada**. Diante de dúvida entre alertar e não alertar sem evidência suficiente, a peça fica no nível mais baixo justificável.
- **Nowcasting sub-horário** (ex.: Tomorrow.io) deixa de ser requisito. Passa a ser uma melhoria opcional de precisão.

---

## 2. Situação Atual

### 2.1 Horizonte temporal
- O código **já trabalha em horas**: previsão horária do Open-Meteo, decisões com base nas **próximas 2 h** e aba Clima com as próximas 6 h (`backend/src/providers/forecast-provider.ts`). Os textos usam "nas próximas 2h" (`build-player-editorial.ts`, `build-ooh-message-service.ts`).
- O "30 min" aparecia só na documentação (docs/02, 03 e 05), que foi ajustada junto com este registro.

### 2.2 Fontes de alerta antecipado ou infundado

| # | Deficiência | Efeito | Onde |
| :--- | :--- | :--- | :--- |
| A1 | **Avisos INMET futuros entram sem checar a vigência.** O provider une `hoje` e `futuro` e só descarta os `encerrado`. Os campos `inicio`/`fim` não são comparados com o horário atual. | Um aviso que começa amanhã eleva a peça hoje (**antecipado demais**). | `backend/src/providers/inmet/inmet-alerts-provider.ts` |
| A2 | **Avisos INMET não são filtrados por tipo de evento.** Baixa umidade, onda de calor e ventos contam como chuva. | Um aviso "Perigo" de baixa umidade (rank 2) produz "ALERTA DE CHUVA E ALAGAMENTO" (**infundado**). | `inmet-alerts-provider.ts`, `evaluate-risk-service.ts` |
| A3 | **"Perigo Potencial" (rank 1) sozinho dispara ATENÇÃO.** Esses avisos cobrem áreas enormes e duram dias. | Peça em atenção quase permanente durante o verão. | `evaluate-risk-service.ts` |
| A4 | **Uma ocorrência em qualquer ponto da macrozona CGE eleva a via alvo**, com texto "NA VIA". | Alerta local baseado em evento distante (ver D4 no docs/04). | `get-location-alert-service.ts`, `build-player-editorial.ts` |
| A5 | **A via alvo e as áreas GeoSampa ganham mancha a partir do nível 1**, sem evidência local. | Mancha de alagamento sem alagamento (ver D8 e D10 no docs/04). | `match-road-risk.ts` |
| A6 | **Previsão de grade (~9 km) com limiares fixos** decide os níveis 1 e 2. | Risco regional de chuva apresentado como risco de alagamento da via. | `evaluate-risk-service.ts` |
| A7 | **Não há histerese nem persistência.** Uma única leitura sobe o nível, que pode oscilar a cada ciclo de cache (~5 min). | Peça "piscando" entre estados; alerta sem confirmação. | `evaluate-risk-service.ts` |
| A8 | **A severidade é o máximo de qualquer critério isolado.** Não há exigência de corroboração entre fontes. | Um único sinal fraco basta para ALERTA. | `evaluate-risk-service.ts` |
| A9 | **Chuva da estação medida pelo acumulado** (`currentPeriodMm`), não pela intensidade. O `recentDeltaMm` (janela recente) é calculado no provider, mas não entra na decisão. | Garoa acumulada mantém ALERTA depois que a chuva parou. | `evaluate-risk-service.ts`, `cge-sp-flooding-provider.ts` |
| A10 | **Alertas sem prazo de validade.** Não há regra para quanto tempo vale um "provável" sem confirmação, nem um "confirmado" que o CGE demora a encerrar. | Peça presa em alerta após o fim do evento. | — (regra a criar) |
| A11 | **Ausência de histórico pode ser lida como ausência de risco.** A subnotificação do CGE só aparece como aviso de interface (docs/08). | Ruas residenciais pouco monitoradas parecem seguras. | — (regra a criar) |

### 2.3 Situação após a etapa 1 (30/11/2026)

| # | Situação | Como |
| :--- | :--- | :--- |
| A1 | **Resolvida** (B-02) | Vigência `inicio`–`fim` checada no momento da avaliação; aviso futuro só na aba técnica (`inEffect: false`) |
| A2 | **Resolvida** (B-03) | Só eventos de chuva contam (`rainRelated`); baixa umidade, calor e ventos não alteram nível nem texto |
| A3 | **Resolvida** (B-05) | "Perigo Potencial" só reforça o texto; "Perigo" e acima, vigente e de chuva, leva no máximo a ATENÇÃO |
| A4 | **Resolvida na cena** (B-18/B-19, PR 4A) | A ocorrência é localizada no trecho e só eleva a até 300 m do ponto, sem usar a zona do CGE como filtro; fora do raio (visível) ou sem posição no bairro do ponto, só ATENÇÃO; o resto fica na aba técnica (DEC-11). As regiões seguem pelo bairro da região até o B-45 |
| A5 | **Resolvida** (B-07, PR 4A) | Mancha de água só no trecho onde a ocorrência está localizada, com força fixa pelo grau (não pelo nível da cena); o risco em azul graduado no B-27 (DEC-15) |
| A6 | **Resolvida** (B-05) | Previsão de grade sozinha fica em ATENÇÃO e o texto fala em chuva |
| A7 | **Resolvida em memória** (B-06 v1) | Confirmação e histerese por evidência; o estado se perde no reinício (versão completa na etapa 4) |
| A8 | **Resolvida** (B-05) | Classes de evidência: só modelo + observação local ou ocorrência próxima passam de ATENÇÃO |
| A9 | **Resolvida** (B-46) | Intensidade recente com decaimento, calculada pela rotina de evidências (B-47 v1) |
| A10 | **Resolvida** (B-23/B-44, PR 4C) | O provável vale enquanto a observação da estação estiver ativa (permanência de 30 min); o confirmado tem prazo de 6 h (depois, teto ATENÇÃO) e cai um nível com mais de 2 h e a estação sem chuva há 60 min. Valores provisórios da DEC-22, a calibrar no B-42 |
| A11 | Parcial (B-17, B-20, PR 4B/4C) | Falta de registro fica `chronic: null` (nunca "não crônico") e o peso calculado nunca fica abaixo da base de 0,75; o crônico só aumenta (risco alto, provável). O peso histórico segue só no score |

---

## 3. Critérios Antialarmismo (Propostos)

| Critério | Regra | Resolve |
| :--- | :--- | :--- |
| **C1 — Horizonte** | Risco expresso em escala de **1 a 6 h** ("nas próximas horas"), sem prometer minutos nem horário exato. "Nas próximas horas" vale só para a previsão: nunca aparece no provável (que fala do agora) nem no confirmado (que diz desde quando, nunca até quando; DEC-14, docs/11 §4). | — |
| **C2 — Vigência** | Avisos oficiais só contam **dentro da janela `inicio`–`fim`**. Avisos futuros podem aparecer na aba técnica, nunca na peça. | A1 |
| **C3 — Pertinência** | Só contam eventos relacionados a chuva e alagamento (ex.: chuvas intensas, acumulado de chuva, tempestade). | A2 |
| **C4 — Corroboração** | Nenhum sinal isolado eleva acima de **ATENÇÃO**. **ALERTA** e **CRÍTICO** exigem **modelo + observação local** (estação dentro do raio máximo), ou ocorrência real/provável **próxima** à via. Dois modelos (Open-Meteo + INMET) **não** são evidências independentes; o **Estado de Atenção** da zona CGE só reforça o texto, sem elevar acima de ATENÇÃO; dados **estáticos** (GeoSampa, histórico, SIGRC) só qualificam, nunca contam para subir o nível. Classes de evidência no [docs/11](./11-matriz-decisao-motor-risco.md). | A3, A6, A8 |
| **C5 — Proximidade** | Ocorrências só elevam a peça quando estão dentro do raio de influência do ponto OOH, não por pertencer à mesma macrozona. | A4 |
| **C6 — Linguagem proporcional** | **ATENÇÃO** = "Previsão de chuva forte na região", **sem mancha de água na via**. A mancha só aparece com evidência local (alinhado ao R5 do docs/04). Os textos nunca afirmam alagamento sem ocorrência real ou provável. **Revisto em 03/12/2026 (DEC-15):** o risco pode aparecer em azul claro graduado, nunca imitando água nem em vermelho; o vermelho só existe com ocorrência. | A5, A6 |
| **C7 — Estabilidade** | Subir de nível só após confirmação em **ciclos consecutivos**; descer com **histerese** (permanência mínima), evitando oscilação na tela. O estado estável é guardado **por evidência** (estação, ocorrência, célula de previsão), não por ponto, para que clique livre e pontos salvos se comportem igual. | A7 |
| **C8 — Transparência** | A peça indica a natureza do aviso ("previsão", "provável", "confirmado") e a origem dos dados no selo de telemetria. | — |
| **C9 — Intensidade recente** | Chuva observada conta pela **intensidade recente** (janela de minutos), com **decaimento**, nunca pelo acumulado do período. | A9 |
| **C10 — Validade** | O "provável" **expira** sem renovação da observação; o "confirmado" vale até o encerramento pela fonte, com **prazo máximo** e rebaixamento quando a chuva observada cessou (valores a calibrar). | A10 |
| **C11 — Histórico só aumenta** | O histórico e os pontos crônicos só podem **aumentar** o peso de um trecho; ausência de registro nunca reduz o risco. | A11 |

---

## 4. Prioridade de Implementação

1. **Correções imediatas, de baixo custo e alto impacto:** C2 (vigência) e C3 (pertinência) no provider INMET e no `EvaluateRiskService`, com testes cobrindo aviso futuro e aviso de tipo não relacionado.
2. **Recalibrar a decisão:** C4 (corroboração), C6 (linguagem proporcional) e C7 (estabilidade).
3. **Dependentes de outros escopos:** C5 (proximidade, docs/04), o nível "provável" (docs/05), C9, C10 e C11 (matriz de decisão, [docs/11](./11-matriz-decisao-motor-risco.md)).

---

## 5. Critérios de Aceite (Propostos)

- [x] Um aviso INMET com `inicio` no futuro não altera a severidade nem o texto da peça.
- [x] Um aviso INMET de evento não relacionado a chuva (ex.: baixa umidade) não altera a severidade nem o texto da peça.
- [x] Um sinal isolado (só previsão, ou só aviso INMET) nunca eleva a peça acima de ATENÇÃO.
- [x] No nível ATENÇÃO, a peça não desenha mancha de alagamento sem evidência local, e o texto fala em previsão de chuva, não em alagamento.
- [x] A severidade não oscila entre ciclos consecutivos sem mudança sustentada das evidências (em memória; persistência na etapa 4).
- [x] Nenhum texto da peça promete antecedência em minutos.
- [x] A chuva observada usa a intensidade recente; garoa acumulada sem chuva atual não sustenta ALERTA.
- [x] Provável e confirmado têm prazo de validade definido e testado (PR 4C).
- [ ] A ausência de histórico não reduz o peso de nenhum trecho.
- [x] Os gates obrigatórios do `backend/` e do `frontend/` passam com código de saída `0` (etapa 1: o frontend não mudou).
