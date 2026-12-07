import { PROVISIONAL_PROXIMITY_RADIUS_METERS } from '../evidence/provisional-evidence-thresholds.js'

/**
 * Valores provisórios da base histórica (B-17, parte da DEC-22). Revistos com a distribuição dos
 * 5 anos do CGE (docs/11 §2.1 e §8.1).
 */

/** Trecho crônico: pelo menos este número de dias com alagamento em 5 anos (CGE ou SIGRC). */
export const CHRONIC_MIN_FLOOD_DAYS = 3

/**
 * Peso histórico sem nenhum registro (C11: a ausência de registro nunca reduz o peso; é o mesmo
 * valor que a API já usava para coordenadas na capital sem região próxima).
 */
export const HISTORICAL_WEIGHT_BASE = 0.75
export const HISTORICAL_WEIGHT_MAX = 1

/** Dias-trecho em 5 anos a partir dos quais o peso de um ponto chega ao máximo. */
export const POINT_WEIGHT_SATURATION_DAYS = 10

/** Trechos que contam para o peso de um ponto: a até o raio de proximidade (docs/11 §8.1). */
export const POINT_WEIGHT_RADIUS_METERS = PROVISIONAL_PROXIMITY_RADIUS_METERS

/**
 * Bairro limítrofe de um ponto (DEC-11): bairro do CGE com pelo menos este número de ocorrências
 * localizadas no trecho na área do ponto em 5 anos. Filtra a maior parte dos bairros trocados pelo
 * CGE (ex.: São Mateus no ponto da 23 de Maio).
 */
export const BORDERING_NEIGHBORHOOD_MIN_OCCURRENCES = 3

/** Distância máxima entre a coordenada consultada e um ponto salvo para usar o peso dele. */
export const POINT_WEIGHT_MATCH_METERS = 30
