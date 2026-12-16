# Contrato da API — OOH Alerta Alagamentos

Documentação de referência dos endpoints HTTP expostos pelo `backend/`. A especificação OpenAPI 3.0 é gerada automaticamente a partir dos schemas Zod e fica disponível em **`GET /docs`** (Swagger UI) e **`GET /docs/json`**.

---

## Convenções Gerais

- **Prefixo da API:** `/v1`
- **Envelope Padrão JSON (`ApiResponse<T>`):**
  - **Sucesso (`200 OK`):**
    ```json
    {
      "success": true,
      "message": null,
      "data": {}
    }
    ```
  - **Erro (`4xx` / `5xx`):**
    ```json
    {
      "success": false,
      "message": "Descrição legível do erro",
      "data": null
    }
    ```
- **Feeds XML / RSS 2.0:** rotas terminadas em `/feed.xml` entregam XML puro (`Content-Type: application/rss+xml; charset=utf-8`) com tags RSS 2.0 padrão e extensões no namespace `xmlns:ooh="https://ooh-alerta-alagamentos.local/ns/1.0"`.

---

## Motor de Classificação de Risco

Motor por **classes de evidência** (etapa 1 do antialarmismo, [docs/06](../docs/06-criterios-horizonte-e-antialarmismo.md) e [docs/11 §1 e §3](../docs/11-matriz-decisao-motor-risco.md)). Valores provisórios da DEC-22 em `src/services/evidence/provisional-evidence-thresholds.ts` e `src/services/alerts/evaluate-risk-service.ts`.

| Classe | Sinal | Efeito no nível |
| :--- | :--- | :--- |
| **Modelo** | Previsão com chance nas próximas 2h ≥ `60%` e pico ≥ `5 mm/h`, **ou** aviso INMET **vigente** (`inicio`–`fim`), **de chuva** e `severityRank >= 2` | Sozinho, no máximo `ATENCAO`. Previsão + INMET contam como **um** modelo. "Perigo Potencial" (rank 1) só reforça o texto |
| **Observação local** | Intensidade recente **estável** da estação mais próxima **dentro de 4 km** (`flooding.stationObservation`), do CGE ou, desde o PR 4E, de um posto do CEMADEN com leitura recente (`network: 'cemaden'`), com efetiva ≥ `15 mm/h` e fora de quarentena. Só em tempo real (rotina de evidências) | Sozinha, `ATENCAO`; **com o modelo, `ALERTA`** |
| **Ocorrência próxima** | **Cena** (Player e lista de pontos, desde o PR 4A): alagamento ativo do CGE **localizado no trecho** da cena a até **300 m** do ponto (localizador v3, B-18/B-19), sem usar a zona do CGE como filtro (`flooding.nearbyPoints`). Em `by-coordinates`, o mesmo vale quando a coordenada está a até 30 m de um ponto preparado (PR 4D) | Transitável: `ALERTA`; intransitável: `CRITICO` |
| **Ocorrência que só garante ATENÇÃO** | Na cena: no trecho **fora do raio e visível no quadro**, ou **aproximada** (sem posição) no bairro do ponto ou num limítrofe (DEC-11, `location.effect = 'atencao'`) | No mínimo e no máximo `ATENCAO`, origem `confirmado` |
| **Estática** | Peso histórico **calculado** (`location.historicalRiskWeight`, B-17): o do ponto preparado a até 30 m da coordenada, senão o da região mais próxima, senão a base de `0.75`. Vai de `0.75` (sem registro, C11) a `1`, pelos dias com alagamento em 5 anos ([docs/11 §8.1](../docs/11-matriz-decisao-motor-risco.md)) | Só no `riskScore`, nunca no nível |

| Nível | `severityLabel` | `triggerOverride` | `evidenceOrigin` |
| :---: | :--- | :---: | :--- |
| **3** | `CRITICO` | `true` | `confirmado` |
| **2** | `ALERTA` | `true` | `confirmado` (ocorrência), `provavel` (trecho crônico com chuva forte medida agora, a até 300 m) ou `observacao` (modelo + observação local) |
| **1** | `ATENCAO` | `true` | `previsao` ou `observacao` |
| **0** | `NORMAL` | `false` | `null` |

- **Ocorrências fora das vias da cena** continuam em `flooding.pointsInZone` (aba técnica), mas **não elevam** a cena nem entram no texto.
- **Um motor, várias saídas (PR 4D, B-45):** Player, `by-coordinates`, regiões e feeds passam pelo mesmo `decideSceneLevel`, com as ocorrências já localizadas (`flooding.locatedPoints`):
  - **`by-coordinates`:** a coordenada a até 30 m de um ponto preparado (o mesmo casamento do peso histórico) usa os trechos, os bairros e o histórico dele, com o mesmo nível e a mesma origem da cena do Player. Sem ponto preparado, só modelo e observação local (`coverage.prepared: false`), sem preparar nada no request (sem Overpass);
  - **regiões (descontinuadas, DEC-25):** a ocorrência no bairro da região é **aproximada**, com teto `ATENCAO` (DEC-11 revista), sem filtro de zona. **As regiões não passam mais de `ATENCAO` por ocorrência**: não há trecho, então nada chega a `ALERTA` ou `CRITICO` por alagamento. Modelo + observação local ainda levam a `ALERTA`.
- **Cobertura (`coverage`, PR 4D e 4E):** em toda decisão, `{ prepared, pilotHistory, stationWithinRadius, cemadenWithinRadius }`:
  - `prepared`: há trechos preparados na avaliação (ponto salvo, clique preparado ou coordenada a até 30 m de um ponto preparado);
  - `pilotHistory`: algum trecho da área tem dia com alagamento em 5 anos na base histórica (fora da área do piloto, `false`, e o provável nunca acontece);
  - `stationWithinRadius`: há estação CGE a até 4 km (catálogo fixo);
  - `cemadenWithinRadius` (PR 4E): há posto do CEMADEN **com leitura recente** a até 4 km, lido pela rotina de evidências do que o coletor gravou. Só em tempo real; sem o coletor rodando, `false`. Sem nenhuma das duas, nunca há provável nem observação local, e a cena só chega a `ALERTA` por ocorrência confirmada.
- **Estabilidade por evidência (B-06):** em tempo real, a previsão só vale depois de **10 min** sustentada e se mantém por **30 min** após cair (histerese), por célula de previsão; o INMET só tem a histerese. **Desde o PR 4E, o estado é gravado a cada ciclo da rotina** e volta no reinício se tiver até 1 ciclo (5 min); mais velho, é descartado e a previsão leva de novo até 10 min para elevar a cena. Consultas históricas por HTTP não usam estabilidade.
- **Textos (B-04):** escala de horas ("nas próximas horas"); `ATENCAO` por previsão ou chuva fala só em chuva; só ocorrência cita alagamento e as vias.
- **ATENÇÃO por ocorrência (PR 4B, docs/11 §4):** lida do `sceneDriver`, nunca com o texto de previsão:
  - no trecho, fora do raio: título "ALAGAMENTO A 1,2 KM" (uma casa, vírgula); texto "Alagamento na AV X (CGE, desde 15:38)." e, com previsão, "Previsão de chuva forte nas próximas horas.";
  - aproximada no bairro: título "ALAGAMENTO REGISTRADO"; texto "Alagamento na AV X, região de Pinheiros (CGE, desde 15:38).", sem distância (e a linha da previsão, se houver);
  - cita uma via e soma "e outra via" / "e outras N vias"; diz desde quando, nunca até quando. Nos feeds, o título leva o sufixo "— <local>".
- **ALERTA por provável (PR 4C, B-23):** título "CHUVA INTENSA AGORA"; texto "R. X costuma alagar: evite." ou "R. X e outras 2 vias costumam alagar: evite.", sem "nas próximas horas". Com confirmado no mesmo nível ou acima, vale o texto do confirmado.
- **Validade (PR 4C, B-44):** o provável vale enquanto a observação da estação estiver ativa (até 30 min depois que a intensidade cai abaixo de 15 mm/h). O confirmado tem prazo de 6 h desde o início do CGE (depois, só ATENÇÃO) e cai um nível com mais de 2 h e a estação sem chuva há 60 min. Só em tempo real há estação; o replay aplica só o prazo de 6 h.
- **Avisos INMET:** todos seguem em `officialAlerts`, anotados com `inEffect`, `rainRelated` e `countsForRisk`; só os com `countsForRisk` entram no motor e no texto.

---

## Endpoints Ativos (`/v1`)

### Infra e Diagnóstico

#### `GET /v1/health`
Verifica a saúde, o tempo de atividade do servidor (`uptime`, `timestamp`) e as capacidades ativas (`capabilities.simulation` refletindo `ENABLE_SIMULATION_PARAMS`).

```json
{
  "success": true,
  "message": null,
  "data": {
    "status": "ok",
    "uptime": 12.34,
    "timestamp": "2026-11-25T18:00:00.000Z",
    "capabilities": {
      "simulation": false
    }
  }
}
```

#### `GET /v1/sources/status`
Retorna a saúde em tempo real, número de chaves em cache, última latência e último erro (se houver) de cada provedor registrado (`open-meteo`, `inmet`, `cge-sp`, `overpass`, `geosampa-wfs`, `nominatim`), além de provedores sob demanda como `open-meteo-historical`.

---

### Regiões Monitoradas

#### `GET /v1/regions` — descontinuado (DEC-25)
> **Descontinuado no PR 4D (DEC-25):** as 12 regiões deixam de ser produto. O foco é a via alvo e as vizinhas de cada ponto da campanha. A rota continua respondendo e sai num PR de limpeza depois da etapa 4.

Lista o catálogo inicial de 12 regiões monitoradas na Capital de São Paulo (`IBGE 3550308`).

- **Query params opcionais:**
  - `zone`: filtra por zona CGE (comparação sem acentos/case, ex.: `Zona Oeste`, `Centro`).
  - `ibgeCode`: filtra por código IBGE exato (ex.: `3550308`).

---

### Alertas (JSON `ApiResponse`)

#### Query Params Temporais, Replay Histórico e Simulação
- **Replay histórico real (sempre habilitado nos endpoints JSON):**
  - `date`: consulta replay histórico completo em `YYYY-MM-DD` (rejeita datas futuras no fuso `America/Sao_Paulo` com `400`). Reconstrói os pontos ativos do CGE-SP pela janela horária (`De HH:MM a HH:MM` / `Desde HH:MM`) e busca série horária histórica via `historical-forecast-api.open-meteo.com` (fallback `archive-api`). No modo histórico, `officialAlerts` retorna `status: "skipped"` e `flooding.stationRainfall` retorna `null`.
  - `time`: horário opcional em `HH:MM` (`00:00` a `23:59`; exige `date` junto, senão retorna `400`). Quando omitido, o backend seleciona automaticamente o minuto de pico de alagamentos no CGE-SP (ou o pico de precipitação horária do Open-Meteo / `12:00` se o dia estiver vazio/seco).
  - `cgeDate`: formato legado `DD/MM/AAAA` para consulta histórica do CGE-SP (mutuamente exclusivo com `date` — informar ambos retorna `400`).
- **Simulação artificial (`ENABLE_SIMULATION_PARAMS=true`):**
  - `simulate`: força nível de resposta (`normal` | `attention` | `alert` | `critical`) marcando `simulated: true`. Quando `ENABLE_SIMULATION_PARAMS=false`, apenas `simulate` retorna `400 Bad Request`.
  - **Simulação por trecho (PR 4D, B-45):** `simulate` também aceita `probable-target`, `probable-neighbor`, `confirmed-impassable-target` e `confirmed-neighbor-outside-radius`. Em vez do atalho de preset, injeta um estado num **trecho real** da cena, que passa pelo mesmo `decideSceneLevel`, pela mesma mancha e pelos mesmos textos. As ocorrências e os prováveis reais do momento ficam de fora, e a simulação não alimenta a estabilidade real. O primeiro item de `reasons` diz o trecho escolhido ("Simulação por trecho (modo): via, a N m").
    - `probable-target` / `probable-neighbor`: provável (`ALERTA`, "CHUVA INTENSA AGORA") num trecho **crônico** da via alvo ou de uma vizinha a até 300 m, como o provável real (B-23);
    - `confirmed-impassable-target`: intransitável no trecho da via alvo a até 300 m (`CRITICO`, mancha `riskIntensity = 1`);
    - `confirmed-neighbor-outside-radius`: intransitável numa vizinha visível fora do raio (`ATENCAO`, "ALAGAMENTO A X KM");
    - **PR 5A (B-25):** `confirmed-passable-target` (transitável no trecho da via alvo a até 300 m, `ALERTA`), `confirmed-impassable-neighbor` (intransitável numa vizinha a até 300 m, `CRITICO`) e `probable-target-with-outside-occurrence` (provável crônico na via alvo **e** intransitável numa vizinha visível fora do raio: `ALERTA` pela chuva, com `decision.visibleOccurrence` preenchido). O último exige os dois trechos e o histórico de crônicos; sem eles, `400`.
    - Vale no Player (`/v1/player/scene`), no clique preparado e em `by-coordinates` a até 30 m de um ponto preparado. **Região, coordenada sem ponto preparado ou cena sem trecho que sirva** (ex.: provável sem trecho crônico) retornam `400 Bad Request`.

#### `GET /v1/alerts/regions` — descontinuado (DEC-25)
> **Descontinuado no PR 4D (DEC-25):** continua respondendo, pelo mesmo motor da cena (ocorrência no bairro com teto `ATENCAO`), e sai no PR de limpeza depois da etapa 4.

Retorna o panorama consolidado de todas as regiões monitoradas, ordenado por `severityLevel` descendente, `riskScore` descendente e `location.id` ascendente.

- **Query params opcionais:** `zone`, `ibgeCode`, `date`, `time`, `cgeDate`, `simulate`.

#### `GET /v1/alerts/regions/:regionId` — descontinuado (DEC-25)
> **Descontinuado no PR 4D (DEC-25):** como o panorama acima.

Retorna a decisão detalhada de risco para uma região específica (ex.: `zona-oeste-butanta`, `zona-leste-itaquera`). Retorna `404` se a região não existir.

- **Query params opcionais:** `date`, `time`, `cgeDate`, `simulate`.
- **Exemplo de Resposta `200 OK`:**
  ```json
  {
    "success": true,
    "message": null,
    "data": {
      "evaluatedAt": "2026-11-23T19:00:00.000Z",
      "temporal": {
        "mode": "realtime",
        "date": null,
        "time": null,
        "resolvedTime": null,
        "referenceAt": "2026-11-23T16:00:00-03:00"
      },
      "location": {
        "id": "zona-oeste-butanta",
        "name": "Butantã",
        "city": "São Paulo",
        "state": "SP",
        "ibgeCode": "3550308",
        "zone": "Zona Oeste",
        "latitude": -23.5672,
        "longitude": -46.729,
        "cgeStationId": "1000842",
        "cgeStationName": "Butantã",
        "historicalRiskWeight": 0.75
      },
      "triggerOverride": true,
      "severityLevel": 1,
      "severityLabel": "ATENCAO",
      "riskScore": 46,
      "simulated": false,
      "reasons": ["Modelo: previsão de chuva forte nas próximas horas (70% de chance, pico de 8.0 mm/h)"],
      "evidenceOrigin": "previsao",
      "sceneDriver": {
        "kind": "previsao",
        "streetName": null,
        "otherStreetsCount": 0,
        "locationQuality": null,
        "distanceMeters": null,
        "neighborhood": null,
        "startedAt": null,
        "passable": null
      },
      "signals": { "model": true, "localObservation": false },
      "display": {
        "headline": "ATENÇÃO PARA CHUVA FORTE — Butantã",
        "message": "Previsão de chuva forte na região de Butantã nas próximas horas. Chance de chuva nas próximas horas: 70%.",
        "subtext": "Butantã (Zona Oeste) • Nível ATENCAO (46/100)"
      },
      "forecast": {
        "provider": "open-meteo",
        "gridLatitude": -23.585238,
        "gridLongitude": -46.754486,
        "timezone": "America/Sao_Paulo",
        "current": {
          "observedAt": "2026-11-23T19:00",
          "temperatureC": 23.4,
          "humidityPercent": 82,
          "precipitationMm": 0.4,
          "rainMm": 0.4,
          "weatherCode": 61,
          "isDay": false,
          "isRaining": true
        },
        "maxRainProbabilityNext2hPercent": 70,
        "expectedRainNext2hMm": 9.6,
        "peakRainIntensityNext2hMmPerHour": 8.0,
        "maxRainProbabilityNext6hPercent": 55,
        "expectedRainNext6hMm": 2.4,
        "hourly": []
      },
      "officialAlerts": [],
      "flooding": {
        "cgeDate": null,
        "activeInZoneCount": 0,
        "impassableInZoneCount": 0,
        "passableInZoneCount": 0,
        "pointsInZone": [],
        "nearbyPoints": [],
        "locatedPoints": [],
        "nearbyActiveCount": 0,
        "nearbyImpassableCount": 0,
        "stationRainfall": {
          "stationId": "1000842",
          "stationName": "Butantã",
          "currentPeriodMm": 0.4,
          "previousPeriodMm": 25.2,
          "recentDeltaMm": 0.2,
          "resetTime": "10:00:00",
          "temperatureC": 25.6,
          "humidityPercent": 75.1
        },
        "stationObservation": {
          "stationId": "1000842",
          "stationName": "Butantã",
          "network": "cge",
          "distanceMeters": 0,
          "intensityMmPerHour": 0.8,
          "effectiveMmPerHour": 0.8,
          "quarantined": false,
          "stableLevel": 0,
          "readAt": "2026-11-23T16:00:00-03:00"
        }
      },
      "sources": {
        "forecast": { "provider": "open-meteo", "status": "ok", "cached": false, "stale": false, "fetchedAt": "2026-11-23T19:00:00.000Z", "error": null },
        "officialAlerts": { "provider": "inmet", "status": "ok", "cached": false, "stale": false, "fetchedAt": "2026-11-23T19:00:00.000Z", "error": null },
        "floodingMonitor": { "provider": "cge-sp", "status": "ok", "cached": false, "stale": false, "fetchedAt": "2026-11-23T19:00:00.000Z", "error": null }
      }
    }
  }
  ```

- **Campos da etapa 1 (aditivos):**
  - `evidenceOrigin`: evidência mais forte que sustenta o nível (`previsao`, `observacao`, `provavel` (PR 4C), `confirmado` ou `null`). O mesmo valor sai em `<ooh:evidenceOrigin>` nos feeds.
  - `officialAlerts[].inEffect` / `rainRelated` / `countsForRisk`: vigência no momento da avaliação, pertinência a chuva e se o aviso entra no motor.
  - `flooding.nearbyPoints`, `nearbyActiveCount`, `nearbyImpassableCount`: ocorrências que **elevam** a cena (na cena, as localizadas no trecho a até 300 m). Os campos `*InZone` seguem para a aba técnica.
- **Campo da etapa 4 (aditivo, PR 4A):** `flooding.locatedPoints` lista as ocorrências do dia localizadas na área da cena (no trecho ou aproximadas), cada uma com `location`:
  - `quality`: `trecho` ou `aproximada` (as `fora_do_piloto` ficam de fora, só em `pointsInZone`);
  - `distanceMeters`: do ponto à posição no trecho; `null` sem posição;
  - `segmentIds`: trecho da ocorrência (o único que recebe mancha); vazio sem posição;
  - `ceiling` (`0`–`3`) e `effect` (`eleva`, `atencao` ou `tecnica`), pelo teto por localização da DEC-11 ([docs/11 §2.2](../docs/11-matriz-decisao-motor-risco.md));
  - `validity` (PR 4C): `vigente`, `prazo_esgotado` (mais de 6 h, teto ATENÇÃO) ou `rebaixado` (um nível abaixo, estação sem chuva). Já aplicada em `ceiling` e `effect`.

  Vazio nas regiões e em `by-coordinates` (sem cena). Inclui ocorrências inativas do dia (só as ativas contam no nível).
- **Campos da etapa 4 (aditivos, PR 4B):**
  - `sceneDriver`: motivo da cena, que os textos leem ([docs/11 §3](../docs/11-matriz-decisao-motor-risco.md)):
    - `kind`: `ocorrencia` (eleva; nas regiões, a do bairro), `ocorrencia_fora_do_raio`, `ocorrencia_aproximada`, `chuva_intensa` (modelo + observação local), `chuva_agora`, `previsao` ou `sem_risco`;
    - `streetName` e `otherStreetsCount`: a via citada (do tipo que decide a cena, pelo critério corredor alvo → mais próxima → mais dias com alagamento em 5 anos) e quantas outras vias distintas;
    - `locationQuality`, `distanceMeters` (`null` sem posição), `neighborhood` (bairro do CGE), `startedAt` (`HH:MM`, início do CGE) e `passable`. Todos `null` fora dos tipos de ocorrência.
  - `signals`: `{ model, localObservation }`, os sinais de chuva já estabilizados que entraram na decisão.
- **Campos da etapa 4 (aditivos, PR 4C):**
  - `sceneDriver.kind` ganha `provavel` (com `streetName`, `otherStreetsCount`, `locationQuality: 'trecho'` e `distanceMeters`; `startedAt`, `neighborhood` e `passable` ficam `null`);
  - `flooding.probableSegments`: trechos prováveis do momento, cada um com `segmentId`, `streetName`, `distanceMeters`, `withinRadius` (a até 300 m, os únicos que elevam), `onTarget`, `floodDays5y` e `stationId`. Vazio no replay, nas regiões, em `by-coordinates` e com a rotina de evidências desligada.
  - `flooding.stationObservation`: observação local da rotina de evidências (estação até 4 km, do CGE ou do CEMADEN: `network` `cge` | `cemaden`, e `stationId` `cemaden:<idestacao>` nos postos, PR 4E; `intensityMmPerHour` da janela de ~15 min, `effectiveMmPerHour` com decaimento, `quarantined`, `stableLevel`, `readAt`). É `null` sem estação no raio, sem leitura recente, com a rotina desligada ou em modo histórico. `stationRainfall` continua sendo a leitura bruta.

- **Campos da etapa 4 (aditivos, PR 4D):**
  - `coverage`: `{ prepared, pilotHistory, stationWithinRadius, cemadenWithinRadius }` (o último desde o PR 4E), a cobertura das evidências da decisão (acima, em "Motor de Classificação de Risco"). Também em `decision.coverage` da cena;
  - `flooding.probableSegments` também sai em `by-coordinates` a até 30 m de um ponto preparado e na simulação por trecho; nas regiões continua vazio.

- **Campos da etapa 5 (aditivos, PR 5A, B-25):** o nível, `evidenceOrigin` e `sceneDriver.kind` não mudam; só ganham contexto para os textos e a peça:
  - `sceneDriver.onTarget` (`boolean`): a via citada é a via alvo do ponto (mesmo critério da escolha do motivo). `false` nos motivos sem via (`chuva_*`, `previsao`, `sem_risco`);
  - `sceneDriver.withinRadius` (`boolean | null`): a ocorrência ou o provável citado está a até 300 m. `null` sem posição (aproximada) ou sem via. Uma ocorrência no raio com validade reduzida (`prazo_esgotado`/`rebaixado`) sai com `kind: 'ocorrencia_fora_do_raio'` e `withinRadius: true`: o título não deve dizer "A 0,0 KM" (corrigido no PR 5D);
  - `decision.visibleOccurrence` (`object | null`): a ocorrência no trecho que só garante ATENÇÃO (fora do raio e visível, ou rebaixada no raio), escolhida pelo mesmo critério do motivo (via alvo → mais próxima → mais dias em 5 anos), **mesmo quando a chuva decide o nível** (provável ou modelo + observação em ALERTA). Campos: `streetName`, `otherStreetsCount`, `distanceMeters`, `startedAt`, `passable`, `onTarget`, `withinRadius`. `null` sem ocorrência assim e nos presets de `simulate`;
  - `flooding.locatedPoints[].location` ganha `withinRadius` (`boolean | null`), `visible` (`boolean | null`, dentro do quadro de algum formato), `position` (`[lon, lat] | null`, a posição no trecho) e `bearingDegrees` (`0`–`360` a partir do norte, do ponto até a ocorrência, inteiro). Todos `null` na aproximada.

#### `GET /v1/alerts/by-coordinates?lat=&lon=`
Decisão hiperlocal para qualquer coordenada (`lat` entre `-90` e `90`, `lon` entre `-180` e `180`):
- **Perto de um ponto preparado (PR 4D):** a até 30 m de um ponto preparado, a decisão usa os trechos, os bairros e o histórico dele, igual à cena do Player do ponto. Mais longe, só modelo e observação local (`coverage.prepared: false`).
- **Dentro da Capital SP** (raio de 12 km de uma das 28 estações do CGE-SP, ex.: Vila Leopoldina `-23.5317, -46.7294`): resolve automaticamente para a estação física e zona mais próximas (`Lapa 1000848` / `Zona Oeste`) e consulta o CGE-SP.
- **Demais municípios** (ex.: Campinas `-22.9099, -47.0626`): opera em modo multi-município combinando Open-Meteo e INMET (interseção *point-in-polygon* GeoJSON), marcando `sources.floodingMonitor.status = "skipped"`.

---

### Feeds DOOH (`XML / RSS 2.0`)

> **Proteção para Players DOOH:** os endpoints `/feed.xml` rejeitam `date` e `time` com **`400 Bad Request`** para evitar que replays históricos sejam exibidos em telas de rua como alertas em tempo real.

#### `GET /v1/alerts/feed.xml` — descontinuado (DEC-25)
> **Descontinuado no PR 4D (DEC-25):** o feed consolidado passa a ser o dos pontos da campanha (ligado à DEC-02 e à DEC-08), no PR de limpeza depois da etapa 4.

Feed RSS 2.0 consolidado de todas as regiões monitoradas (aceita `zone`, `ibgeCode`, `cgeDate`, `simulate`).

#### `GET /v1/alerts/regions/:regionId/feed.xml` — descontinuado (DEC-25)
> **Descontinuado no PR 4D (DEC-25):** sai com as demais rotas de região.

Feed RSS 2.0 individual para consumo direto por um player DOOH associado à região (aceita `cgeDate`, `simulate`).

#### `GET /v1/alerts/by-coordinates/feed.xml?lat=&lon=`
Feed RSS 2.0 individual por coordenada geográfica (aceita `lat`, `lon`, `cgeDate`, `simulate`).

- **Exemplo de Saída `XML / RSS 2.0`:**
  ```xml
  <?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0" xmlns:ooh="https://ooh-alerta-alagamentos.local/ns/1.0">
    <channel>
      <title>OOH Alerta Alagamentos — Butantã</title>
      <link>http://localhost:3333/v1/alerts/regions/zona-oeste-butanta/feed.xml</link>
      <description>Feed RSS 2.0 individual para player DOOH da região Butantã</description>
      <language>pt-BR</language>
      <lastBuildDate>Mon, 23 Nov 2026 19:00:00 GMT</lastBuildDate>
      <item>
        <title>ATENÇÃO PARA CHUVA FORTE — Butantã</title>
        <link>http://localhost:3333/v1/alerts/regions/zona-oeste-butanta/feed.xml</link>
        <description>Previsão de chuva forte na região de Butantã nas próximas horas. Chance de chuva nas próximas horas: 70%.</description>
        <guid isPermaLink="false">zona-oeste-butanta-ATENCAO-2026-11-23T19:00:00.000Z</guid>
        <pubDate>Mon, 23 Nov 2026 19:00:00 GMT</pubDate>
        <category>ATENCAO</category>
        <ooh:regionId>zona-oeste-butanta</ooh:regionId>
        <ooh:locationName>Butantã</ooh:locationName>
        <ooh:zone>Zona Oeste</ooh:zone>
        <ooh:ibgeCode>3550308</ooh:ibgeCode>
        <ooh:latitude>-23.5672</ooh:latitude>
        <ooh:longitude>-46.729</ooh:longitude>
        <ooh:triggerOverride>true</ooh:triggerOverride>
        <ooh:severityLevel>1</ooh:severityLevel>
        <ooh:severityLabel>ATENCAO</ooh:severityLabel>
        <ooh:riskScore>46</ooh:riskScore>
        <ooh:simulated>false</ooh:simulated>
        <ooh:rainProbabilityNext2hPercent>70</ooh:rainProbabilityNext2hPercent>
        <ooh:isRainingNow>true</ooh:isRainingNow>
        <ooh:activeFloodingsInZone>0</ooh:activeFloodingsInZone>
        <ooh:activeFloodingsNearby>0</ooh:activeFloodingsNearby>
        <ooh:evidenceOrigin>previsao</ooh:evidenceOrigin>
        <ooh:headline>ATENÇÃO PARA CHUVA FORTE — Butantã</ooh:headline>
        <ooh:message>Previsão de chuva forte na região de Butantã nas próximas horas. Chance de chuva nas próximas horas: 70%.</ooh:message>
        <ooh:subtext>Butantã (Zona Oeste) • Nível ATENCAO (46/100)</ooh:subtext>
      </item>
    </channel>
  </rss>
  ```

---

### Player Criativo DOOH (`/v1/player/*`)

> **Nota de fase PoC (Custo Zero):** as integrações públicas gratuitas de Open-Meteo (`historical-forecast-api` / `archive-api`), Overpass API e Nominatim são restritas à fase de PoC e protegidas por cache TTL de 24h (`86400s`) e fila serial no backend. Dados cartográficos e viários: `© OpenStreetMap contributors (ODbL)`.

#### `GET /v1/player/assets`
Lista o catálogo curado dos **7 corredores OOH icônicos de São Paulo** com geometrias reais OSM em snapshot local, câmera sugerida (`center`, `zoom`, `bearing`, `bounds`) e resumo atual ou histórico de risco. O resumo usa as vias do próprio ativo para decidir as ocorrências próximas (mesmo critério da cena) e traz `nearbyActiveCount` (ocorrências próximas ativas) além de `activeInZoneCount`.

- **Query params opcionais:** `date`, `time`, `cgeDate`, `simulate`.
- **Cadastro (B-37, B-38):** cada item traz `status` (`rascunho`, `revisado`, `publicado`), `origin` (`curado`, `tela`, `importado`), `campaign` e `editable` (`true` só para pontos salvos pela tela). Pontos arquivados não aparecem; `total` conta só os ativos.

#### `GET /v1/player/geocode?q=`
Executa busca textual de endereços e avenidas restrita ao Estado de São Paulo (`BR-SP`, *viewbox* RMSP) via `NominatimGeocodingProvider`, respeitando fila serial (`>= 1100 ms` entre chamadas) e cache TTL.

- **Query params obrigatórios:**
  - `q`: texto de busca entre `3` e `120` caracteres (`400` fora desse intervalo).

#### `GET /v1/player/scene`
Orquestra a cena completa pronta para o Player Criativo DOOH (`PlayerSceneData`): decisão de risco (`decision`, contendo `decision.temporal` como fonte única), textos editoriais PT-BR (`editorial`), câmera com `bounds`, `FeatureCollection` GeoJSON dos trechos viários com `riskIntensity` (`0..1`) e status detalhado das 5 fontes.

- **Mancha de água só no trecho da ocorrência (B-07, B-18, PR 4A):** `riskIntensity > 0` e `matchedCge: true` só no trecho (`segmentId`) onde uma ocorrência **ativa** que conta na cena foi localizada (`decision.flooding.locatedPoints[].location.segmentIds`, com `effect` `eleva` ou `atencao`), dentro ou fora do raio. Ocorrência só técnica (`effect = tecnica`) não pinta. Aproximadas e vias sem `segmentId` (consulta rápida do clique) não têm mancha. Corredor principal e trechos em mancha GeoSampa sem ocorrência ficam com `riskIntensity: 0`.
- **Estado e propensão de cada trecho (PR 4B, B-20, docs/11 §2.3):** cada feature viária ganha:
  - `segmentState`: `sem_risco`, `risco_moderado`, `risco_alto`, `provavel` (PR 4C), `confirmado_transitavel` ou `confirmado_intransitavel`. Risco = modelo de chuva forte (`decision.signals.model`) **e** trecho suscetível ou crônico; alto com crônico ou mancha de 5 anos. Provável = trecho crônico em `decision.flooding.probableSegments`, sem mancha (`riskIntensity: 0`). Confirmado = o mesmo trecho com mancha. O estado não muda o nível da cena;
  - `evidenceOrigin`: `confirmado`, `provavel`, `previsao` ou `null` (sem risco);
  - `propensity`: `{ chronic, floodDays5y, susceptibilityGrade }`, a propensão estática. `chronic` é `true` com ≥ 3 dias com alagamento em 5 anos no trecho, `false` com 1 ou 2, `null` sem registro ou fora da base histórica (C11). Os dias vêm da base histórica até a véspera do dia da cena, iguais para o ponto salvo e o clique preparado. `null` nas vias sem `segmentId`.

  O `riskIntensity` continua só no confirmado e fica **descontinuado em favor de `segmentState`**: desde o PR 5B (B-27), o Player desenha pelo `segmentState` e só usa o `riskIntensity` em respostas sem estado por trecho. O campo segue calculado; a remoção fica para depois dos feeds e do F-01.
- **Força da mancha pelo grau, não pela cena (docs/11 §4.1):** `riskIntensity` é fixo pelo grau da ocorrência: `0.7` transitável, `1` intransitável (intransitável prevalece no mesmo trecho). A mesma ocorrência tem o mesmo valor em ATENÇÃO, ALERTA ou CRÍTICO. Desde o PR 5B, o frontend também não aplica o nível da cena no desenho.

- **Trechos e parte fixa (etapa 2, B-12, B-21, B-22, B-32):** catálogo e clique livre passam pelo mesmo serviço de preparação.
  - Cada item de `roads.features` é um **trecho** de até 250 m com `segmentId`, `role` (`alvo`/`vizinho`), `distanceMeters` (do ponto até a linha), `inFrame` e `susceptibility` (`null` fora de mancha; senão `grade` `alto`/`moderado`, `returnPeriods`, `maxDepthMeters` e `lowStretches`, o recorte do trecho baixo). `inGeoSampaZone` = `susceptibility !== null`. Os campos novos são opcionais no schema (retrocompatível).
  - Saem só os trechos do quadro fixo, do corredor alvo, com mancha modelada ou com mancha de água; os da margem de 500 m ficam na preparação. `geoSampaZonesCount` passa a contar os trechos em mancha modelada.
  - O conjunto avaliado (DEC-10) é a união dos quadros 16:9 e 9:16 da câmera, cada um ampliado em 500 m, com todas as vias com nome (inclusive residenciais).
  - **O grau nunca muda o nível da cena** (`decision.severityLevel` é o mesmo com ou sem mancha).
  - `preparation` resume a parte fixa: `status` (`pronta`, `em_andamento`, `indisponivel`), `frameRings` e `evaluatedAreaRings` (anéis `[lon, lat]`), `targetCorridor` (`corridorName`, `corridorKeys`, `distanceMeters`, `confidence`, `selection` `automatico`/`manual`, `candidates`), `evaluatedSegmentsCount` e `preparedAt`.
  - **Ponto do catálogo:** lê a preparação guardada (revisão corrente), sem Overpass nem GeoSampa ao vivo; `sources.roadGeometry.provider = "ponto-preparado"` e `sources.floodSusceptibility.provider = "geosampa-snapshot"`.
  - **Clique livre:** a preparação completa (Overpass da área, de 10 a 50 s, e manchas paginadas) fica em cache. A resposta espera até 12 s; se ainda não terminou, sai com a consulta rápida antiga (raio de 300 m) e `preparation.status = "em_andamento"`, e o próximo refetch traz os trechos.
  - **Ocorrência próxima (provisório, DEC-22):** casa pelo nome com o corredor alvo, com uma via que tem trecho a até 300 m do ponto ou com um apelido do ponto, na mesma zona do CGE. Da mesma forma, a mancha de água acende só nos trechos a até 300 m do ponto, seja da via alvo ou vizinha. Sem a posição da ocorrência (B-14), pintar a via alvo até a borda do quadro faria dois pontos vizinhos mostrarem manchas diferentes para a mesma ocorrência (D11).
  - **Vias indisponíveis (B-10):** se as vias não carregam (Overpass fora do ar e sem preparação), a cena não tem como casar ocorrências pelo nome. Em NORMAL, `editorial.headline` passa a ser `"VIAS INDISPONÍVEIS NO MOMENTO"` (`riskWindowLabel`: "Alagamentos nas vias não verificados"), em vez de "TRÂNSITO LIVRE • SEM ALAGAMENTOS"; nos demais níveis, o `statusNote` ganha o aviso. O sinal é `sources.roadGeometry.status = "error"` com `roads.features` vazio.
  - Tamanho: a cena de um ponto curado tem de 730 a 940 KB (80 a 100 KB com gzip).

- **Query params:**
  - **Alvo (XOR obrigatório):** informe `assetId` (ex.: `av-roberto-marinho`) **ou** o par completo `lat` + `lon`. Informar ambos ou omitir ambos retorna **`400 Bad Request`**. Se `assetId` não existir no catálogo, retorna **`404 Not Found`**.
  - **Temporais / Simulação (opcionais):** `date` (`YYYY-MM-DD`), `time` (`HH:MM`), `cgeDate` (`DD/MM/AAAA`), `simulate`.
- **Via alvo do clique livre (B-08) e degradação graciosa:** em consultas por coordenadas (`lat`/`lon`) e na preparação de pontos, a via alvo é o corredor com nome mais próximo **pela distância até a linha** (não até o vértice), ignorando vias sem nome, `"Via sem nome"`, `highway=service` e alças sem nome. Todas as pistas desse corredor (mesmo nome normalizado, sem sufixos como `Central`/`Expressa`/`Local`, ou do mesmo grupo de apelidos) saem com `isPrimaryCorridor: true`, e `editorial.corridorName` usa o nome do trecho mais próximo. Acima de `150 m` não há via alvo: nenhuma pista é marcada e o título cai em `decision.location.name`. A tabela global de apelidos (B-09) também amplia os nomes usados para casar ocorrências do CGE (ex.: `Avenida Vinte e Três de Maio` × `AV 23 DE MAIO`). Os mirrors do Overpass são consultados em paralelo com orçamento máximo de `8 s` e cooldown negativo de `30 s`; caso falhem (ou o GeoSampa WFS falhe), o endpoint ainda responde **`200 OK`** com `roads.features: []` (ou `geoSampaZonesCount: 0`) e `sources.roadGeometry.status = "error"` (`sources.floodSusceptibility.status = "error"`). Fora da Capital SP (`ibgeCode !== "3550308"`), `sources.floodSusceptibility.status` é `"skipped"`.
- **Exemplo resumido de Resposta `200 OK`:**
  ```json
  {
    "success": true,
    "message": null,
    "data": {
      "evaluatedAt": "2025-01-24T20:30:00.000Z",
      "assetId": "av-roberto-marinho",
      "targetKind": "asset",
      "decision": {
        "temporal": {
          "mode": "historical",
          "date": "2025-01-24",
          "time": "20:30",
          "resolvedTime": "20:30",
          "referenceAt": "2025-01-24T20:30:00-03:00"
        },
        "severityLevel": 3,
        "severityLabel": "CRITICO",
        "riskScore": 95,
        "triggerOverride": true,
        "evidenceOrigin": "confirmado"
      },
      "editorial": {
        "headline": "ALAGAMENTO INTRANSITÁVEL",
        "corridorName": "Av. Jornalista Roberto Marinho",
        "riskWindowLabel": "Via com bloqueio por alagamento",
        "statusNote": "AV JORNALISTA ROBERTO MARINHO intransitável: busque rotas alternativas.",
        "sourcesLabel": "Dados CGE-SP / Open-Meteo Histórico / GeoSampa",
        "telemetryModeLabel": "REPLAY • 24/01/2025 20:30",
        "telemetryStatusPill": "REPLAY HISTÓRICO"
      },
      "camera": {
        "center": [-46.683831, -23.61808],
        "zoom": 15.2,
        "bearing": 12,
        "bounds": [[-46.6942, -23.6284], [-46.6795, -23.6149]]
      },
      "roads": {
        "type": "FeatureCollection",
        "features": [
          {
            "type": "Feature",
            "geometry": {
              "type": "LineString",
              "coordinates": [[-46.69, -23.621], [-46.685, -23.622]]
            },
            "properties": {
              "osmId": "123456",
              "streetName": "Avenida Jornalista Roberto Marinho",
              "highway": "primary",
              "isPrimaryCorridor": true,
              "matchedCge": true,
              "matchedCgeImpassable": true,
              "inGeoSampaZone": true,
              "riskIntensity": 1,
              "segmentId": "123456:2",
              "role": "alvo",
              "distanceMeters": 12.4,
              "inFrame": true,
              "susceptibility": {
                "grade": "moderado",
                "returnPeriods": [
                  { "returnPeriodYears": 25, "extentMeters": 85, "fraction": 0.41, "maxDepthMeters": 0.6, "coarse": false },
                  { "returnPeriodYears": 100, "extentMeters": 140, "fraction": 0.67, "maxDepthMeters": 0.9, "coarse": false }
                ],
                "maxDepthMeters": 0.9,
                "lowStretches": { "type": "MultiLineString", "coordinates": [[[-46.6893, -23.6212], [-46.6871, -23.6216]]] },
                "lowStretchesReturnPeriodYears": 100
              },
              "segmentState": "confirmado_intransitavel",
              "evidenceOrigin": "confirmado",
              "propensity": { "chronic": true, "floodDays5y": 9, "susceptibilityGrade": "moderado" }
            }
          }
        ]
      },
      "geoSampaZonesCount": 2,
      "preparation": {
        "status": "pronta",
        "frameRings": [[[-46.70, -23.63], [-46.67, -23.63], [-46.67, -23.61], [-46.70, -23.61], [-46.70, -23.63]]],
        "evaluatedAreaRings": [[[-46.71, -23.64], [-46.66, -23.64], [-46.66, -23.60], [-46.71, -23.60], [-46.71, -23.64]]],
        "targetCorridor": {
          "corridorName": "Avenida Jornalista Roberto Marinho",
          "corridorKeys": ["AVENIDA ROBERTO MARINHO"],
          "distanceMeters": 3.2,
          "confidence": "ok",
          "selection": "manual",
          "candidates": [{ "corridorName": "Avenida Jornalista Roberto Marinho", "corridorKey": "AVENIDA ROBERTO MARINHO", "distanceMeters": 3.2 }]
        },
        "evaluatedSegmentsCount": 2509,
        "preparedAt": "2026-12-01T17:15:00.000Z"
      },
      "sources": {
        "forecast": { "provider": "open-meteo-historical", "status": "ok", "cached": false, "stale": false, "fetchedAt": "2025-01-24T20:30:00.000Z", "error": null },
        "officialAlerts": { "provider": "inmet", "status": "skipped", "cached": false, "stale": false, "fetchedAt": null, "error": null },
        "floodingMonitor": { "provider": "cge-sp", "status": "ok", "cached": false, "stale": false, "fetchedAt": "2025-01-24T20:30:00.000Z", "error": null },
        "roadGeometry": { "provider": "ponto-preparado", "status": "ok", "cached": true, "stale": false, "fetchedAt": "2026-12-01T17:15:00.000Z", "error": null },
        "floodSusceptibility": { "provider": "geosampa-snapshot", "status": "ok", "cached": true, "stale": false, "fetchedAt": "2026-12-01T17:15:00.000Z", "error": null }
      }
    }
  }
  ```

#### Pontos salvos pela tela (B-38)

Salvar, editar e arquivar pontos pelo Painel. Os 7 pontos curados são **protegidos**: as rotas de edição e arquivamento respondem `403` para eles. As três rotas devolvem o mesmo resumo do ponto: `id`, `name`, `status` (`arquivado` depois de arquivar), `origin`, `campaign`, `currentRevision`, `createdAt`, `updatedAt`, `archivedAt`, `latitude`, `longitude`, `corridorName` e `targetCorridor` (os quatro últimos ficam `null` depois de arquivar). Só existem quando a API roda com o armazenamento (`STORAGE_PATH`).

- **`POST /v1/player/points` → `201 Created`:** corpo `{ lat, lon, name (3 a 80), campaign?, targetCorridorKey? }`. Prepara o local pelo serviço único (B-32), com a via alvo escolhida entre os `preparation.targetCorridor.candidates` da cena (sem ela, a ancoragem automática), e grava como **rascunho**, origem `tela`, revisão 1. Reaproveita as fontes que o Preview do mesmo local já buscou; na primeira vez num local, pode levar dezenas de segundos (Overpass). `422` sem vias com nome na área; `503` com as vias indisponíveis.
- **`PATCH /v1/player/points/:id` → `200 OK`:** corpo com pelo menos um de `name`, `campaign` (`null` remove), `lat` + `lon` e `targetCorridorKey`. Nome e campanha geram uma **nova revisão sem preparar de novo**. Novas coordenadas preparam o ponto de novo, com a via alvo escolhida de novo (`targetCorridorKey` só vale junto com `lat`/`lon`; sem ela, ancoragem automática). `404` para ponto inexistente ou arquivado.
- **`DELETE /v1/player/points/:id` → `200 OK`:** **arquiva** (exclusão lógica). O ponto sai de `/assets` e da cena (`404`), mas as revisões ficam guardadas para o monitoramento e o relatório (B-39, B-41).
- Ficam para o B-33: editar via alvo e câmera sem mudar o local, revisão e publicação.

#### `GET /v1/player/points/:id/timeline?from=&to=` (B-39)

Linha do tempo do monitoramento contínuo de um ponto salvo. O monitoramento roda no backend depois de cada ciclo da rotina de evidências (`MONITORING_ENABLED`, `MONITORING_INTERVAL_SECONDS`, padrão 300 s) e avalia cada ponto não arquivado pela mesma cena de `/v1/player/scene`. O clique livre nunca é monitorado. Só existe com o armazenamento (`STORAGE_PATH`).

- **Query:** `from` e `to` em ISO-8601 com fuso (ex.: `2026-12-07T15:00:00-03:00`). Padrão: `to` = agora (nunca depois de agora) e `from` = `to` − 24 h. Janela máxima de 31 dias. `400` para data inválida, `from` ≥ `to` ou janela maior; `404` para ponto inexistente. O ponto arquivado continua consultável.
- **Resposta (`ApiResponse`):**
  - `pointId`, `pointName`, `status`, `from` e `to` (em UTC);
  - `monitoring`: `{ intervalSeconds, gapThresholdMinutes }` (lacuna = mais de 2 intervalos sem execução);
  - `stateAtStart`: o último estado gravado antes de `from`, ou `null`;
  - `changes[]`: só as mudanças de nível ou de origem, cada uma com `at`, `severityLevel`, `evidenceOrigin`, `sceneDriverKind`, `segmentSummary` (`counts` por `segmentState`, `elevatingStreets` com as vias em provável ou confirmado, `driverStreet`) e `reason`:
    - `inicio`: primeiro estado do ponto;
    - `mudanca`: nível ou origem mudou;
    - `retomada`: estado gravado de novo depois de uma lacuna;
  - `gaps[]`: `{ from, to, minutes }`, períodos sem monitoramento dentro da janela (backend parado, por exemplo). Não há estado inventado nesses períodos;
  - `dailySummaries[]`: por dia de São Paulo, `minutesByLevel` (`normal`, `atencao`, `alerta`, `critico`, sem contar as lacunas), `alerts` (entradas em ALERTA ou CRÍTICO), `firstAlertAt` e `maxSeverityLevel`.
- Exemplo (resumido):
  ```json
  {
    "success": true,
    "message": null,
    "data": {
      "pointId": "av-do-estado",
      "pointName": "Av. do Estado",
      "status": "revisado",
      "from": "2026-12-06T18:56:19.864Z",
      "to": "2026-12-07T18:56:19.864Z",
      "monitoring": { "intervalSeconds": 300, "gapThresholdMinutes": 10 },
      "stateAtStart": null,
      "changes": [
        {
          "pointId": "av-do-estado",
          "at": "2026-12-07T18:54:57.937Z",
          "severityLevel": 0,
          "evidenceOrigin": null,
          "sceneDriverKind": "sem_risco",
          "segmentSummary": { "counts": { "sem_risco": 1144 }, "elevatingStreets": [], "driverStreet": null },
          "reason": "inicio"
        }
      ],
      "gaps": [{ "from": "2026-12-06T18:56:19.864Z", "to": "2026-12-07T18:54:57.937Z", "minutes": 1439 }],
      "dailySummaries": [
        {
          "pointId": "av-do-estado",
          "date": "2026-12-07",
          "minutesByLevel": { "normal": 0, "atencao": 0, "alerta": 0, "critico": 0 },
          "alerts": 0,
          "firstAlertAt": null,
          "maxSeverityLevel": 0
        }
      ]
    }
  }
  ```

---

### Base Histórica de Alagamentos (`/v1/history/*`)

Uso interno (B-15): base para a camada histórica do Explorador (B-16), os pontos crônicos (B-17) e o nível "provável" (B-23). Não entra no Player nem nos feeds. Só existe quando a API roda com o armazenamento (`STORAGE_PATH`); sem ele, `503`.

#### `GET /v1/history/flooding?period=&pointId=`

- **Query:**
  - `period`: `6m`, `1y` (padrão), `2y`, `3y` ou `5y`. É acumulado até a data de referência, ontem na última agregação (o dia de hoje ainda está aberto no CGE).
  - `pointId` (opcional): um ponto preparado.
  - `400` para período inválido; `404` para ponto inexistente ou sem preparação.
- **Unidade: dia com alagamento no trecho.** Um trecho conta um dia quando houve, naquela data, ao menos uma ocorrência do CGE localizada nele (DEC-19) ou um ponto da Defesa Civil (SIGRC) a até 30 m dele. Vários registros no mesmo dia e trecho (sentidos, referências, CGE e SIGRC juntos) contam **uma vez**.
- **Origem dos dados:** agregados pré-calculados por `npm run history:aggregate`, que roda também na tarefa diária `cge-history` do coletor.
- **Resposta (`ApiResponse`):**

  ```jsonc
  {
    "success": true,
    "message": null,
    "data": {
      "period": "5y",
      "referenceDate": "2026-12-01",            // último dia contado
      "generatedAt": "2026-12-02T09:00:00.000Z", // null antes da primeira agregação
      "stale": false,                            // true: os pontos foram preparados de novo depois da agregação
      "coverage": { "from": "2021-12-01", "to": "2026-12-01", "missingDays": 0 }, // dias sem cópia do CGE
      "quality": { "trecho": 812, "aproximada": 301, "notLocatedRate": 0.27 },    // ocorrências na área dos pontos
      "notice": "Ausência de registro não significa que a via nunca alagou: ...",
      "attribution": "Dados de alagamentos: CGE — ... licença CC BY-SA 4.0.",
      "points": [
        {
          "pointId": "av-do-estado",
          "name": "Av. do Estado",
          "quality": { "trecho": 120, "aproximada": 10, "notLocatedRate": 0.077 },
          "historicalRiskWeight": 1,   // peso calculado do ponto (B-17); null antes da 1ª agregação
          "chronicSegments": 3,         // trechos crônicos do ponto (≥ 3 dias em 5 anos)
          "segments": [
            {
              "segmentId": "128190711:0",
              "streetName": "Rua Presidente Batista Pereira",
              "role": "vizinho",
              "distanceMeters": 12.1,
              "inFrame": true,
              "coordinates": [[-46.6078, -23.5687], [-46.6071, -23.5689]],
              "floodDays": 11,
              "impassableDays": 9,
              "cgeDays": 11,
              "sigrcDays": 0,
              "lastDate": "2026-01-27",
              "chronic": true            // ≥ 3 dias em 5 anos, qualquer que seja o período pedido
            }
          ],
          "approximateStreets": [
            { "street": "AV DO ESTADO", "floodDays": 2, "impassableDays": 1, "lastDate": "2025-02-14" }
          ]
        }
      ]
    }
  }
  ```

- **Campos:**
  - `segments` traz só os trechos com pelo menos um dia no período, com a geometria e o papel da preparação do ponto.
  - `approximateStreets` traz as ocorrências sem posição (localização aproximada), por via.
  - `quality.notLocatedRate` = aproximadas ÷ (trecho + aproximadas).
  - Ocorrências de outra parte da via (`fora_do_piloto`) não entram.
- **Ressalva:** `notice` vem sempre na resposta. A ausência de registro não significa que a via nunca alagou (docs/08 §5.1).

---

## Documentação Interativa e Validação Ao Vivo

- **Swagger UI:** `GET /docs`
- **OpenAPI JSON:** `GET /docs/json`
- **Smoke test integrado com fontes reais (Open-Meteo, INMET e CGE-SP):**
  ```bash
  cd backend
  npm run smoke:live
  ```
- **Validação E2E completa de todas as rotas (8 blocos do roteiro HTTP real):**
  ```bash
  cd backend
  npm run validate:routes
  # Opcional: apontar contra uma instância já rodando (ex.: npm run dev)
  # BASE_URL=http://localhost:3333 npm run validate:routes
  ```
  > Em ambientes Windows com cadeia corporativa/certificados no repositório do SO, os scripts `dev`, `start`, `smoke:live` e `validate:routes` utilizam `--use-system-ca` para validação TLS nativa com `fetch`.
