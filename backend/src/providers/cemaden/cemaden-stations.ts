// Arquivo gerado por `npm run cemaden:stations` (scripts/fetch-cemaden-stations.ts). Não edite à mão.
// Fonte: camada de pluviômetros do mapa interativo do CEMADEN (https://resources.cemaden.gov.br/dados/311_24.json),
// atualizada em 2026-11-30 20:40:46 UTC.

export interface CemadenStation {
  /** `idestacao` do CEMADEN (o mesmo do JSON de leituras). */
  id: string
  /** `codestacao` do CEMADEN. */
  code: string
  name: string
  latitude: number
  longitude: number
}

/** Pluviômetros do CEMADEN na capital (IBGE 3550308), com coordenadas (B-48). */
export const CEMADEN_SP_STATIONS: readonly CemadenStation[] = [
  { id: '3082', code: '355030806A', name: "Cidade Tiradentes 2", latitude: -23.58, longitude: -46.383 },
  { id: '3085', code: '355030812A', name: "Luz", latitude: -23.53102, longitude: -46.63253 },
  { id: '3087', code: '355030814A', name: "Vila das Belezas", latitude: -23.647, longitude: -46.744 },
  { id: '3088', code: '355030816A', name: "Jardim Sapopemba", latitude: -23.609, longitude: -46.494 },
  { id: '3089', code: '355030818A', name: "Itaquera2", latitude: -23.522, longitude: -46.457 },
  { id: '3090', code: '355030819A', name: "Boa Esperança", latitude: -23.603, longitude: -46.449 },
  { id: '3092', code: '355030824A', name: "Jardim Angela", latitude: -23.697, longitude: -46.765 },
  { id: '3095', code: '355030834A', name: "Santo Amaro Paulista", latitude: -23.6504, longitude: -46.70818 },
  { id: '3098', code: '355030838A', name: "Residencial Cocaia", latitude: -23.745, longitude: -46.66 },
  { id: '3103', code: '355030801A', name: "Jardim Paulistano", latitude: -23.582, longitude: -46.751 },
  { id: '3104', code: '355030803A', name: "São João Clímaco", latitude: -23.622, longitude: -46.583 },
  { id: '3108', code: '355030817A', name: "Jardim Paraná", latitude: -23.448, longitude: -46.688 },
  { id: '3110', code: '355030828A', name: "Jabaquara", latitude: -23.668, longitude: -46.635 },
  { id: '3177', code: '355030811A', name: "AC Santana", latitude: -23.50248, longitude: -46.62884 },
  { id: '3178', code: '355030831A', name: "AC Almeida Lima", latitude: -23.55196, longitude: -46.60861 },
  { id: '3179', code: '355030833A', name: "AC Central de SP", latitude: -23.54331, longitude: -46.63599 },
  { id: '3197', code: '355030822A', name: "Vila Leopoldina", latitude: -23.5351, longitude: -46.73533 },
  { id: '3235', code: '355030843A', name: "Jardim Santa Lucrécia", latitude: -23.436, longitude: -46.751 },
  { id: '3236', code: '355030844A', name: "Barro Branco", latitude: -23.767, longitude: -46.68 },
  { id: '3237', code: '355030845A', name: "Interlagos", latitude: -23.711, longitude: -46.704 },
  { id: '3238', code: '355030832A', name: "Jardim Previdência", latitude: -23.622, longitude: -46.617 },
  { id: '3580', code: '355030868A', name: "Subprefeitura de Itaquera", latitude: -23.532, longitude: -46.447 },
  { id: '3608', code: '355030865A', name: "Vila Constância", latitude: -23.668, longitude: -46.674 },
  { id: '3610', code: '355030869A', name: "Vila Prudente", latitude: -23.584, longitude: -46.561 },
  { id: '3611', code: '355030873A', name: "Perus", latitude: -23.407, longitude: -46.753 },
  { id: '3612', code: '355030878A', name: "Lapa", latitude: -23.522, longitude: -46.695 },
  { id: '3613', code: '355030849A', name: "Vila Carrão", latitude: -23.575, longitude: -46.526 },
  { id: '3614', code: '355030871A', name: "Ipiranga", latitude: -23.587, longitude: -46.602 },
  { id: '3615', code: '355030808A', name: "Vila Clementino", latitude: -23.599, longitude: -46.65 },
  { id: '3616', code: '355030809A', name: "Jardim São Luis", latitude: -23.65312, longitude: -46.72438 },
  { id: '3617', code: '355030881A', name: "Itaim Paulista", latitude: -23.494, longitude: -46.417 },
  { id: '3618', code: '355030813A', name: "Jardim Guapira", latitude: -23.457, longitude: -46.584 },
  { id: '3619', code: '355030876A', name: "Ermelino Matarazzo", latitude: -23.5, longitude: -46.473 },
  { id: '3620', code: '355030860A', name: "Limão", latitude: -23.511, longitude: -46.667 },
  { id: '3622', code: '355030864A', name: "São Mateus", latitude: -23.6, longitude: -46.468 },
  { id: '3623', code: '355030826A', name: "Mooca", latitude: -23.547, longitude: -46.596 },
  { id: '3624', code: '355030853A', name: "Pinheiros", latitude: -23.563, longitude: -46.703 },
  { id: '3625', code: '355030852A', name: "Cidade Dutra", latitude: -23.72, longitude: -46.702 },
  { id: '3626', code: '355030848A', name: "São Miguel Paulista", latitude: -23.5, longitude: -46.451 },
  { id: '3627', code: '355030810A', name: "Chacara Dona Olivia", latitude: -23.513, longitude: -46.389 },
  { id: '3629', code: '355030870A', name: "Jabaquara", latitude: -23.649, longitude: -46.64 },
  { id: '3631', code: '355030807A', name: "Jardim dos Alamos", latitude: -23.816, longitude: -46.736 },
  { id: '3633', code: '355030820A', name: "Cidade Tiradentes", latitude: -23.595, longitude: -46.406 },
  { id: '3634', code: '355030861A', name: "Pedreira", latitude: -23.705, longitude: -46.644 },
  { id: '3635', code: '355030802A', name: "COHAB Inácio Monteiro", latitude: -23.569, longitude: -46.411 },
  { id: '3666', code: '355030846A', name: "Butantã", latitude: -23.589, longitude: -46.738 },
  { id: '3667', code: '355030847A', name: "Vila Rubi", latitude: -23.728, longitude: -46.697 },
  { id: '3668', code: '355030851A', name: "Jaraguá", latitude: -23.48, longitude: -46.762 },
  { id: '3669', code: '355030854A', name: "Vila Maria", latitude: -23.502, longitude: -46.591 },
  { id: '3670', code: '355030855A', name: "Jardim Nossa S. Aparecida", latitude: -23.462, longitude: -46.712 },
  { id: '3671', code: '355030858A', name: "Jardim Vera Cruz", latitude: -23.73573, longitude: -46.78054 },
  { id: '3672', code: '355030872A', name: "Freguesia do Ó", latitude: -23.476, longitude: -46.665 },
  { id: '3674', code: '355030875A', name: "Jardim São Roberto", latitude: -23.622, longitude: -46.501 },
  { id: '3675', code: '355030880A', name: "Iguatemi", latitude: -23.609, longitude: -46.427 },
  { id: '3676', code: '355030884A', name: "Lajeado", latitude: -23.545, longitude: -46.401 },
  { id: '3677', code: '355030885A', name: "Jardim Anhanguera", latitude: -23.44, longitude: -46.788 },
  { id: '3807', code: '355030850A', name: "CEU São Rafael", latitude: -23.62034, longitude: -46.45687 },
  { id: '3808', code: '355030856A', name: "Jardim Imperador", latitude: -23.64412, longitude: -46.60851 },
  { id: '3809', code: '355030857A', name: "Centro", latitude: -23.541, longitude: -46.629 },
  { id: '3810', code: '355030859A', name: "Vila Aricanduva", latitude: -23.569, longitude: -46.504 },
  { id: '3812', code: '355030863A', name: "Capão Redondo2", latitude: -23.674, longitude: -46.77 },
  { id: '3813', code: '355030866A', name: "Penha3", latitude: -23.519, longitude: -46.521 },
  { id: '3814', code: '355030867A', name: "C.E.U Parelheiros", latitude: -23.829, longitude: -46.724 },
  { id: '3815', code: '355030877A', name: "Vila Formosa", latitude: -23.561, longitude: -46.564 },
  { id: '3816', code: '355030879A', name: "Avenida Tucuruvi", latitude: -23.481, longitude: -46.604 },
  { id: '3818', code: '355030886A', name: "Cangaíba", latitude: -23.499, longitude: -46.496 },
  { id: '3821', code: '355030889A', name: "Capão Redondo", latitude: -23.686, longitude: -46.794 },
  { id: '3825', code: '355030894A', name: "Parque Morumbi", latitude: -23.623, longitude: -46.727 },
  { id: '3826', code: '355030895A', name: "Pirajussara", latitude: -23.638, longitude: -46.78 },
  { id: '3827', code: '355030896A', name: "Jardim João XXIII", latitude: -23.6, longitude: -46.789 },
  { id: '3828', code: '355030897A', name: "Jaguaré", latitude: -23.55, longitude: -46.743 },
  { id: '3829', code: '355030898A', name: "Jardim Romano", latitude: -23.47888, longitude: -46.38121 },
  { id: '3830', code: '355030899A', name: "Jardim Eledy", latitude: -23.649, longitude: -46.786 },
  { id: '4177', code: '355030801B', name: "José Bonifácio", latitude: -23.547, longitude: -46.439 },
  { id: '4182', code: '355030806B', name: "Cidade Líder", latitude: -23.571, longitude: -46.482 },
  { id: '4184', code: '355030808B', name: "Senai Pirituba", latitude: -23.501, longitude: -46.751 },
  { id: '4397', code: '355030820B', name: "Vila Babilônia", latitude: -23.644, longitude: -46.655 },
  { id: '4399', code: '355030822B', name: "Avenida Oratório", latitude: -23.613, longitude: -46.523 },
  { id: '4404', code: '355030827B', name: "Jardim Valparaiso", latitude: -23.424, longitude: -46.59 },
]

export function findCemadenStationById(stationId: string): CemadenStation | null {
  return CEMADEN_SP_STATIONS.find((station) => station.id === stationId) ?? null
}
