import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as auditoriaPerdida from "./auditoriaPerdida.js";
import * as catalogos from "./catalogos.js";
import * as cosechas from "./cosechas.js";
import * as cuadreCartera from "./cuadreCartera.js";
import * as desembolsos from "./desembolsos.js";
import * as eficienciaScore from "./eficienciaScore.js";
import * as fechasCorte from "./fechasCorte.js";
import * as limitesRiesgo from "./limitesRiesgo.js";
import * as matrizTransicion from "./matrizTransicion.js";
import * as metodologia from "./metodologia.js";
import * as moraPorSegmento from "./moraPorSegmento.js";
import * as morosidadPorDimension from "./morosidadPorDimension.js";
import * as perdidaEsperada from "./perdidaEsperada.js";
import * as perdidaPorDimension from "./perdidaPorDimension.js";
import * as perfilCosecha from "./perfilCosecha.js";
import * as pronosticoMora from "./pronosticoMora.js";
import * as recuperacion from "./recuperacion.js";
import * as renovacionesEncubiertas from "./renovacionesEncubiertas.js";
import * as resultadoEjercicio from "./resultadoEjercicio.js";
import * as resumenMorosidad from "./resumenMorosidad.js";
import * as riesgoTemprano from "./riesgoTemprano.js";

const HERRAMIENTAS = [
  // Fase 0: base
  fechasCorte,
  catalogos,
  // Fase 1: cartera y morosidad
  resumenMorosidad,
  morosidadPorDimension,
  moraPorSegmento,
  cosechas,
  matrizTransicion,
  // Fase 2: pérdida, recuperación y colocación
  perdidaEsperada,
  perdidaPorDimension,
  recuperacion,
  desembolsos,
  cuadreCartera,
  resultadoEjercicio,
  // Fase 3: analítica avanzada
  pronosticoMora,
  riesgoTemprano,
  perfilCosecha,
  limitesRiesgo,
  eficienciaScore,
  renovacionesEncubiertas,
  // Metodología y auditoría
  metodologia,
  auditoriaPerdida,
];

export function registrarHerramientas(server: McpServer) {
  for (const h of HERRAMIENTAS) h.register(server);
}
