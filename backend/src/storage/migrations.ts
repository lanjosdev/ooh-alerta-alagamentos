import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { seedCuratedPointsV1, seedCuratedPointsV2 } from './seeds/curated-points-seed.js'

export interface StorageMigration {
  version: number
  name: string
  sql: string
  /**
   * Passo opcional de dados (seed), executado depois do `sql`, na mesma transação.
   * Como o `sql`, nunca muda depois de aplicado: dados novos entram como nova versão.
   */
  seed?: (db: DatabaseSync) => void
}

/**
 * Migrações versionadas da camada de armazenamento única (B-36 / DEC-18).
 * Nunca edite uma migração já aplicada: acrescente uma nova versão ao final da lista.
 * Pontos monitorados (B-37), estados da rotina de evidências (B-47) e base histórica (B-15)
 * chegam como novas versões sobre o mesmo arquivo.
 */
export const STORAGE_MIGRATIONS: readonly StorageMigration[] = [
  {
    version: 1,
    name: 'coletor-da-temporada',
    sql: `
      CREATE TABLE collector_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        source TEXT NOT NULL,
        started_at TEXT NOT NULL,
        finished_at TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('ok', 'error')),
        items_count INTEGER,
        message TEXT
      );
      CREATE INDEX idx_collector_runs_source_started ON collector_runs (source, started_at);

      CREATE TABLE sigrc_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        layer TEXT NOT NULL,
        fetched_at TEXT NOT NULL,
        number_matched INTEGER,
        features_count INTEGER NOT NULL,
        new_count INTEGER NOT NULL,
        content_hash TEXT NOT NULL
      );
      CREATE INDEX idx_sigrc_snapshots_layer_fetched ON sigrc_snapshots (layer, fetched_at);

      CREATE TABLE sigrc_occurrences (
        layer TEXT NOT NULL,
        cd_identificador TEXT NOT NULL,
        occurrence_date TEXT,
        occurrence_type TEXT,
        subprefecture TEXT,
        district TEXT,
        load_date TEXT,
        source_system TEXT,
        longitude REAL,
        latitude REAL,
        properties_json TEXT NOT NULL,
        first_seen_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        PRIMARY KEY (layer, cd_identificador)
      );

      CREATE TABLE cge_flooding_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        fetched_at TEXT NOT NULL,
        reference_date TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        changed INTEGER NOT NULL,
        raw_html TEXT,
        points_json TEXT,
        points_count INTEGER NOT NULL,
        active_count INTEGER NOT NULL
      );
      CREATE INDEX idx_cge_flooding_snapshots_fetched ON cge_flooding_snapshots (fetched_at);

      CREATE TABLE cge_flooding_occurrences (
        occurrence_key TEXT PRIMARY KEY,
        reference_date TEXT NOT NULL,
        zone TEXT NOT NULL,
        neighborhood TEXT NOT NULL,
        street TEXT NOT NULL,
        direction TEXT,
        reference TEXT,
        window_start TEXT,
        window_end TEXT,
        time_window_first TEXT,
        time_window_last TEXT,
        status_first TEXT NOT NULL,
        status_last TEXT NOT NULL,
        first_seen_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        first_inactive_at TEXT
      );
      CREATE INDEX idx_cge_flooding_occurrences_date ON cge_flooding_occurrences (reference_date);

      CREATE TABLE cge_flooding_status_changes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        occurrence_key TEXT NOT NULL REFERENCES cge_flooding_occurrences (occurrence_key),
        observed_at TEXT NOT NULL,
        status TEXT NOT NULL,
        time_window TEXT
      );
      CREATE INDEX idx_cge_flooding_status_changes_key ON cge_flooding_status_changes (occurrence_key);

      CREATE TABLE station_readings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        station_id TEXT NOT NULL,
        fetched_at TEXT NOT NULL,
        status TEXT NOT NULL,
        current_period_mm REAL,
        previous_period_mm REAL,
        reset_time TEXT,
        temperature_c REAL,
        humidity_percent REAL,
        raw_html TEXT,
        error_message TEXT
      );
      CREATE INDEX idx_station_readings_station_fetched ON station_readings (station_id, fetched_at);

      CREATE TABLE inmet_alerts (
        alert_id TEXT PRIMARY KEY,
        starts_at TEXT NOT NULL,
        ends_at TEXT NOT NULL,
        severity TEXT NOT NULL,
        title TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        first_seen_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL
      );

      CREATE TABLE issued_forecasts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        asset_id TEXT NOT NULL,
        latitude REAL NOT NULL,
        longitude REAL NOT NULL,
        issued_at TEXT NOT NULL,
        provider TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        UNIQUE (asset_id, issued_at)
      );
      CREATE INDEX idx_issued_forecasts_asset_issued ON issued_forecasts (asset_id, issued_at);
    `,
  },
  {
    version: 2,
    name: 'pluviometros-cemaden',
    sql: `
      CREATE TABLE cemaden_readings (
        station_id TEXT NOT NULL,
        measured_at TEXT NOT NULL,
        fetched_at TEXT NOT NULL,
        last_value_mm REAL,
        acc_1h_mm REAL,
        acc_3h_mm REAL,
        acc_6h_mm REAL,
        acc_12h_mm REAL,
        acc_24h_mm REAL,
        acc_48h_mm REAL,
        acc_72h_mm REAL,
        acc_96h_mm REAL,
        PRIMARY KEY (station_id, measured_at)
      );
      CREATE INDEX idx_cemaden_readings_measured ON cemaden_readings (measured_at);
    `,
  },
  {
    version: 3,
    name: 'pontos-monitorados',
    sql: `
      CREATE TABLE ooh_points (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('rascunho', 'revisado', 'publicado')),
        origin TEXT NOT NULL CHECK (origin IN ('curado', 'tela', 'importado')),
        campaign TEXT,
        current_revision INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX idx_ooh_points_status ON ooh_points (status);

      CREATE TABLE ooh_point_revisions (
        point_id TEXT NOT NULL REFERENCES ooh_points (id) ON DELETE CASCADE,
        revision INTEGER NOT NULL,
        method TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (point_id, revision)
      );
    `,
    seed: seedCuratedPointsV1,
  },
  {
    // Revisão 2 dos 7 pontos curados (B-32): trechos, via alvo e suscetibilidade do serviço único.
    version: 4,
    name: 'pontos-curados-revisao-2',
    sql: '',
    seed: seedCuratedPointsV2,
  },
  {
    // Arquivar pontos salvos pela tela (B-38): exclusão lógica, com o histórico preservado para o
    // monitoramento e o relatório (B-39, B-41). Coluna própria, porque mudar o CHECK de status
    // exigiria recriar ooh_points, e o DROP da tabela apagaria as revisões em cascata.
    version: 5,
    name: 'pontos-arquivados',
    sql: `
      ALTER TABLE ooh_points ADD COLUMN archived_at TEXT;
      CREATE INDEX idx_ooh_points_archived ON ooh_points (archived_at);
    `,
  },
  {
    // B-13: base histórica do CGE (dataBusca), separada do acompanhamento ao vivo do coletor
    // (cge_flooding_*), cujas colunas de primeira/última aparição medem o atraso do V-01.
    version: 6,
    name: 'base-historica-cge',
    sql: `
      CREATE TABLE cge_history_days (
        reference_date TEXT PRIMARY KEY,
        fetched_at TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('ok', 'erro')),
        returned_date TEXT,
        points_count INTEGER NOT NULL DEFAULT 0,
        content_hash TEXT,
        raw_html_gz BLOB,
        error_message TEXT
      );

      CREATE TABLE cge_history_occurrences (
        occurrence_key TEXT PRIMARY KEY,
        reference_date TEXT NOT NULL REFERENCES cge_history_days (reference_date) ON DELETE CASCADE,
        zone TEXT NOT NULL,
        neighborhood TEXT NOT NULL,
        street TEXT NOT NULL,
        direction TEXT,
        reference TEXT,
        time_window TEXT,
        window_start TEXT,
        window_end TEXT,
        status TEXT NOT NULL,
        passable INTEGER NOT NULL,
        fetched_at TEXT NOT NULL
      );
      CREATE INDEX idx_cge_history_occurrences_date ON cge_history_occurrences (reference_date);
    `,
  },
  {
    // B-14 / DEC-19: posição de cada ocorrência histórica nas áreas dos pontos preparados.
    version: 7,
    name: 'localizacao-ocorrencias',
    sql: `
      CREATE TABLE cge_occurrence_locations (
        occurrence_key TEXT PRIMARY KEY
          REFERENCES cge_history_occurrences (occurrence_key) ON DELETE CASCADE,
        quality TEXT NOT NULL CHECK (quality IN ('trecho', 'aproximada', 'fora_do_piloto')),
        method TEXT CHECK (method IN ('cruzamento', 'meio-tunel', 'tabela-curada')),
        latitude REAL,
        longitude REAL,
        reason TEXT,
        point_ids_json TEXT NOT NULL,
        locator_version INTEGER NOT NULL,
        points_fingerprint TEXT NOT NULL,
        located_at TEXT NOT NULL
      );
      CREATE INDEX idx_cge_occurrence_locations_quality ON cge_occurrence_locations (quality);
    `,
  },
  {
    // B-15: agregados por trecho, recalculados por inteiro a cada agregação (são poucos KB).
    // Os trechos dependem da preparação do ponto; a impressão dos pontos diz se ficaram velhos.
    version: 8,
    name: 'historico-por-trecho',
    sql: `
      CREATE TABLE history_aggregations (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        computed_at TEXT NOT NULL,
        reference_date TEXT NOT NULL,
        coverage_from TEXT,
        coverage_to TEXT,
        missing_days INTEGER NOT NULL,
        locator_version INTEGER NOT NULL,
        points_fingerprint TEXT NOT NULL
      );

      CREATE TABLE segment_flood_history (
        point_id TEXT NOT NULL,
        segment_id TEXT NOT NULL,
        period TEXT NOT NULL CHECK (period IN ('6m', '1y', '2y', '3y', '5y')),
        flood_days INTEGER NOT NULL,
        impassable_days INTEGER NOT NULL,
        cge_days INTEGER NOT NULL,
        sigrc_days INTEGER NOT NULL,
        last_date TEXT NOT NULL,
        PRIMARY KEY (point_id, segment_id, period)
      );

      CREATE TABLE street_flood_history (
        point_id TEXT NOT NULL,
        street TEXT NOT NULL,
        period TEXT NOT NULL CHECK (period IN ('6m', '1y', '2y', '3y', '5y')),
        flood_days INTEGER NOT NULL,
        impassable_days INTEGER NOT NULL,
        last_date TEXT NOT NULL,
        PRIMARY KEY (point_id, street, period)
      );

      CREATE TABLE point_history_quality (
        point_id TEXT NOT NULL,
        period TEXT NOT NULL CHECK (period IN ('6m', '1y', '2y', '3y', '5y')),
        trecho INTEGER NOT NULL,
        aproximada INTEGER NOT NULL,
        PRIMARY KEY (point_id, period)
      );
    `,
  },
  {
    // B-17: peso histórico calculado, no lugar dos valores manuais das regiões.
    version: 9,
    name: 'pesos-historicos',
    sql: `
      CREATE TABLE historical_weights (
        scope TEXT NOT NULL CHECK (scope IN ('ponto', 'regiao')),
        subject_id TEXT NOT NULL,
        weight REAL NOT NULL,
        basis_days INTEGER NOT NULL,
        latitude REAL NOT NULL,
        longitude REAL NOT NULL,
        computed_at TEXT NOT NULL,
        PRIMARY KEY (scope, subject_id)
      );
    `,
  },
  {
    // B-47 e B-06 completos: o estado da rotina de evidências sobrevive ao reinício (retomada
    // conservadora de até 1 ciclo) e cada ciclo fica registrado, com as lacunas entre eles.
    version: 10,
    name: 'estado-das-evidencias',
    sql: `
      CREATE TABLE evidence_states (
        evidence_key TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('forecast', 'inmet', 'station')),
        stable_level INTEGER NOT NULL,
        rising_level INTEGER,
        rising_since TEXT NOT NULL,
        last_at_or_above_stable TEXT NOT NULL,
        last_observed TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE station_evidence_states (
        station_key TEXT PRIMARY KEY,
        network TEXT NOT NULL CHECK (network IN ('cge', 'cemaden')),
        samples_json TEXT NOT NULL,
        intensity_mm_per_hour REAL,
        effective_mm_per_hour REAL,
        effective_at TEXT,
        strong_last_cycle INTEGER NOT NULL,
        quarantined INTEGER NOT NULL,
        stable_level INTEGER NOT NULL,
        last_read_at TEXT,
        first_read_at TEXT,
        last_rain_at TEXT,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE evidence_routine_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        status TEXT NOT NULL CHECK (status IN ('em_andamento', 'ok', 'erro')),
        start_kind TEXT NOT NULL CHECK (start_kind IN ('continuo', 'retomada', 'inicio_limpo')),
        gap_minutes INTEGER,
        stations_read INTEGER,
        stations_failed INTEGER,
        cemaden_posts_read INTEGER,
        error TEXT
      );
      CREATE INDEX idx_evidence_routine_runs_started ON evidence_routine_runs (started_at);
    `,
  },
  {
    // B-39: monitoramento contínuo dos pontos salvos. Grava só as mudanças de estado de cada ponto,
    // o resumo do dia e cada execução (os intervalos sem execução são os períodos sem monitoramento).
    version: 11,
    name: 'monitoramento-dos-pontos',
    sql: `
      CREATE TABLE monitoring_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        status TEXT NOT NULL CHECK (status IN ('em_andamento', 'ok', 'erro')),
        start_kind TEXT NOT NULL CHECK (start_kind IN ('continuo', 'retomada', 'inicio_limpo')),
        gap_minutes INTEGER,
        points_evaluated INTEGER,
        points_failed INTEGER,
        changes_written INTEGER,
        error TEXT
      );
      CREATE INDEX idx_monitoring_runs_started ON monitoring_runs (started_at);

      CREATE TABLE point_state_changes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        point_id TEXT NOT NULL,
        at TEXT NOT NULL,
        severity_level INTEGER NOT NULL CHECK (severity_level BETWEEN 0 AND 3),
        evidence_origin TEXT
          CHECK (evidence_origin IS NULL OR evidence_origin IN ('previsao', 'observacao', 'provavel', 'confirmado')),
        scene_driver_kind TEXT NOT NULL,
        segment_summary_json TEXT NOT NULL,
        reason TEXT NOT NULL CHECK (reason IN ('inicio', 'mudanca', 'retomada')),
        run_id INTEGER
      );
      CREATE INDEX idx_point_state_changes_point_at ON point_state_changes (point_id, at);

      CREATE TABLE point_daily_summaries (
        point_id TEXT NOT NULL,
        date TEXT NOT NULL,
        minutes_normal INTEGER NOT NULL DEFAULT 0,
        minutes_atencao INTEGER NOT NULL DEFAULT 0,
        minutes_alerta INTEGER NOT NULL DEFAULT 0,
        minutes_critico INTEGER NOT NULL DEFAULT 0,
        alerts INTEGER NOT NULL DEFAULT 0,
        first_alert_at TEXT,
        max_severity_level INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (point_id, date)
      );
    `,
  },
]

const appliedVersionRowSchema = z.object({ version: z.number().int() })

/** Aplica, em ordem e dentro de transação, as migrações ainda não registradas em `schema_migrations`. */
export function applyMigrations(
  db: DatabaseSync,
  migrations: readonly StorageMigration[] = STORAGE_MIGRATIONS,
): number[] {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `)

  const appliedVersions = new Set(
    db
      .prepare('SELECT version FROM schema_migrations')
      .all()
      .map((row) => appliedVersionRowSchema.parse(row).version),
  )

  const pending = [...migrations]
    .sort((a, b) => a.version - b.version)
    .filter((migration) => !appliedVersions.has(migration.version))

  const insertMigration = db.prepare(
    'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
  )

  for (const migration of pending) {
    db.exec('BEGIN IMMEDIATE')
    try {
      db.exec(migration.sql)
      migration.seed?.(db)
      insertMigration.run(migration.version, migration.name, new Date().toISOString())
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  return pending.map((migration) => migration.version)
}
