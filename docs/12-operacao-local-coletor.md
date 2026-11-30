# 12 — Roteiro de Operação Local do Coletor da Temporada

> **Status:** Vigente (30/11/2026) — rotina da fase de desenvolvimento local, sem servidor 24 h.
> **Relacionados:** [10 — Roadmap](./10-roadmap-e-backlog.md) (B-43, V-01, DEC-20) · [05 — Fontes em Tempo Real](./05-avaliacao-fontes-tempo-real.md) · [11 — Matriz do Motor](./11-matriz-decisao-motor-risco.md) · [`backend/docs/architecture.md` §3](../backend/docs/architecture.md)

O coletor da temporada de chuvas (B-43) guarda dados brutos que não voltam depois:
- página de alagamentos do CGE;
- leituras das estações;
- ocorrências da Defesa Civil;
- avisos INMET;
- previsão emitida.

Esses dados alimentam a medição do atraso do CGE (V-01), os cenários de referência (B-35) e a calibração (B-42).

**Ele só grava enquanto estiver rodando num terminal, com o computador acordado.** Enquanto não houver hospedagem 24 h (DEC-20), quem opera é a equipe, seguindo este roteiro.

---

## 1. Preparação (uma vez só)

1. **Rodar a partir do checkout principal**, na `main` atualizada, nunca de um worktree de branch: o worktree pode ser apagado com o coletor ainda apontando para ele.
2. **Evitar que o computador durma:** em Configurações > Sistema > Energia, coloque a suspensão em "Nunca" quando estiver na tomada. Desligar só a tela não atrapalha.
3. **Usar uma janela própria do PowerShell**, fora do app Claude. Um coletor numa aba do Terminal do app para quando o app fecha.
4. **Opcional, para reduzir a rotina diária:** agendar `npm run collect:season -- --once` a cada 5 min no Agendador de Tarefas do Windows. O coletor deixa de depender de uma janela aberta e passa a depender só do computador ligado. Nesse caso, não rode também o laço contínuo (seção 6).

---

## 2. Rotina diária (cerca de 2 minutos)

**Ao ligar o computador**, abra o PowerShell e suba o coletor:

```powershell
cd 'D:\Documentos\PROJETOS BIZSYS\ooh-alerta-alagamentos\backend'; npm run collect:season
```

Deixe a janela aberta (pode ficar minimizada). O coletor faz uma passada imediata e depois segue os intervalos:

| Fonte | Intervalo |
| :--- | :--- |
| Página de alagamentos do CGE | 5 min |
| Estações do CGE | 5 min |
| Pluviômetros do CEMADEN (79 na capital) | 10 min |
| Avisos INMET | 15 min |
| Previsão emitida | 60 min |
| Ocorrências da Defesa Civil | 6 h |

**Alguns minutos depois**, confira em outra janela:

```powershell
cd 'D:\Documentos\PROJETOS BIZSYS\ooh-alerta-alagamentos\backend'; npm run collect:status
```

- **Tudo certo quando:** `cge-floodings`, `cge-stations` e `cemaden-stations` mostram "ok" recente, sem "último erro".
- **Lacunas listadas** são os períodos com o computador desligado ou o coletor parado. São esperadas: o sistema registra a falta de dados e nunca a preenche com valores inventados.

**Ao encerrar o dia:**
- Se possível, deixe o computador ligado e o coletor rodando: chuva à noite também conta.
- Se for desligar, aperte Ctrl+C na janela do coletor antes. Ele termina as coletas em andamento e fecha o arquivo.

---

## 3. Dias de chuva (prioridade)

- **Coletor ligado das 12h às 22h, no mínimo.** É a faixa típica de chuva forte no verão de São Paulo e a que mais importa para o V-01 e a calibração.
- **No dia seguinte**, rode o relatório de atraso do CGE:

  ```powershell
  cd 'D:\Documentos\PROJETOS BIZSYS\ooh-alerta-alagamentos\backend'; npm run report:cge-latency
  ```

  Só entram nas estatísticas as ocorrências cobertas por coleta contínua. As marcadas com `*` tiveram lacuna e ficam de fora.
- **Quando houver ocorrências medíveis**, registre o resultado do V-01 no [docs/10 §7](./10-roadmap-e-backlog.md) e no [docs/05 §5](./05-avaliacao-fontes-tempo-real.md). Pode ser feito por um agente de IA.

---

## 4. Rotina semanal (cerca de 5 minutos)

1. **Visão da semana:**

   ```powershell
   cd 'D:\Documentos\PROJETOS BIZSYS\ooh-alerta-alagamentos\backend'; npm run collect:status -- --hours=168
   ```

2. **Backup:** copie `backend\data\ooh-alerta.sqlite` para outro lugar (nuvem ou outro disco). Se existirem `ooh-alerta.sqlite-wal` e `ooh-alerta.sqlite-shm`, copie-os junto, ou pare o coletor antes de copiar. É um arquivo único: perdê-lo é perder a temporada.
3. **Sinais de mudança nas fontes:**
   - muitas estações em `sem dados` ou erros repetidos no CGE podem indicar que o site mudou de formato;
   - o contador de ocorrências da Defesa Civil deve crescer só quando a Prefeitura publica a carga mensal; um salto ou uma queda estranha merecem investigação;
   - na mensagem do `cemaden-stations` no log, postos "fora do catálogo" indicam que o CEMADEN instalou postos novos: rode `npm run cemaden:stations` e abra uma PR com o catálogo atualizado. Cerca de 24 dos 79 postos estão parados há meses, o que é normal.

   Nos dois casos, abra uma investigação antes de confiar nos dados novos.

---

## 5. Ao atualizar o código

Quando uma PR for mergeada (`git pull` na `main`):

1. Ctrl+C no coletor.
2. `git pull`. Se o `backend/package.json` mudou, rode `npm install` em `backend/`.
3. Suba o coletor de novo. As migrações do armazenamento são aplicadas sozinhas ao abrir o arquivo.

---

## 6. Regras de ouro

- **Nunca dois coletores ao mesmo tempo** sobre o mesmo arquivo (por exemplo, o laço contínuo e o Agendador de Tarefas, ou duas janelas): as leituras de estação seriam gravadas em dobro.
- **Não apagar, mover nem versionar `backend/data/`.** A pasta é ignorada pelo git de propósito.
- **O coletor respeita o `robots.txt` do CGE** (só `/v3/`). Não acrescente coletas em caminhos proibidos ([docs/08 §7.1](./08-escopo-base-historica-alagamentos.md)).
- **Esta rotina é provisória:** com a hospedagem 24 h (DEC-20), o coletor e o monitoramento (B-39) passam a rodar no servidor, e este documento deve ser revisto.

---

## 7. Resumo rápido

| Quando | Ação |
| :--- | :--- |
| Ao ligar o computador | `npm run collect:season` numa janela própria do PowerShell |
| Minutos depois | `npm run collect:status` (sem "último erro") |
| Dia de chuva | Coletor ligado das 12h às 22h; no dia seguinte, `npm run report:cge-latency` |
| Toda semana | `collect:status -- --hours=168` e backup do `ooh-alerta.sqlite` |
| Ao atualizar o código | Ctrl+C, `git pull` (e `npm install` se preciso), subir de novo |
| Sempre | Um coletor só; não mexer em `backend/data/` |
