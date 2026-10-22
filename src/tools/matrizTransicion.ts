import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { rcGet } from "../api/rcClient.js";
import { corteAnterior, resolverCorte, resolverOpcional } from "../api/resolvers.js";
import { manejar, num, pct, tabla, usd } from "../utils/formato.js";
import { filtros, resolverFiltros, textoFiltros } from "./comunes.js";

interface Kpi {
  saldoInicial: number;
  cancelaciones: number;
  amortizado: number;
  nuevos: number;
  saldoFinal: number;
  variacionNeta: number;
  contencion: number;
  recuperacion: number;
  deterioro: number;
  operacionesInicio: number;
  operacionesCanceladas: number;
  pctCancelaciones: number;
  pctAmortizado: number;
  pctNuevos: number;
  pctVariacion: number;
  pctContencion: number;
  pctRecuperacion: number;
  pctDeterioro: number;
}

interface Resumen {
  calificacionSEPS: string;
  contencion: number;
  recuperacion: number;
  deterioro: number;
  cancelado: number;
  contencionPorcentaje: number;
  recuperacionPorcentaje: number;
  deterioroPorcentaje: number;
  canceladoPorcentaje: number;
}

type Fila = Record<string, string | number | null>;

// -1 = escala estándar de calificaciones SEPS (A1…E).
const INDICADOR_SEPS = -1;

export function register(server: McpServer) {
  server.registerTool(
    "rc_matriz_transicion",
    {
      title: "Matriz de transición de calificaciones",
      description:
        "Migración de la cartera entre calificaciones SEPS (A1…E) de un corte inicial a uno final. Devuelve KPIs del flujo " +
        "(saldo inicial y final, cancelaciones, amortización, nuevos, en USD y %), y por calificación de origen cuánto saldo " +
        "se mantuvo (contención), mejoró (recuperación), empeoró (deterioro) o se canceló. Opcionalmente añade la matriz " +
        "completa en USD o en %. Úsala para '¿cuánta cartera A pasó a B entre marzo y junio?'.",
      inputSchema: {
        fecha_fin: z.string().optional().describe('Corte final "YYYY-MM". Por defecto el último corte cargado.'),
        fecha_inicio: z.string().optional().describe('Corte inicial "YYYY-MM". Por defecto 12 meses antes del corte final.'),
        matriz: z
          .enum(["no", "saldos", "porcentual"])
          .default("no")
          .describe("Incluir la matriz completa: 'saldos' en USD, 'porcentual' en % por fila, 'no' solo KPIs y resumen."),
        producto: z.string().optional().describe("Nombre del producto para filtrar."),
        ...filtros,
      },
    },
    manejar(async ({ fecha_fin, fecha_inicio, matriz, producto, ...f }) => {
      const fin = await resolverCorte(fecha_fin);
      const inicio = fecha_inicio ? await resolverCorte(fecha_inicio) : await corteAnterior(fin, 12);
      if (inicio.id >= fin.id) return "La fecha de inicio debe ser anterior a la fecha final.";
      const [ids, productoID] = await Promise.all([resolverFiltros(f), resolverOpcional("producto", producto)]);
      const params = {
        fechaInicio: inicio.id,
        fechaFin: fin.id,
        indicadorID: INDICADOR_SEPS,
        oficinaID: ids.oficina,
        asesorID: ids.asesor,
        destinoContableID: ids.destino,
        origen: ids.origen,
        productoID,
      };

      const [kpi, resumen, filasMatriz] = await Promise.all([
        rcGet<Kpi>("MatrizTransicion/GetMatrizTransicionKPI", params),
        rcGet<Resumen[]>("MatrizTransicion/GetMatrizTransicionResumen", params),
        matriz === "saldos"
          ? rcGet<Fila[]>("MatrizTransicion/GetMatrizTransicion", params)
          : matriz === "porcentual"
            ? rcGet<Fila[]>("MatrizTransicion/GetMatrizTransicionPorcentual", params)
            : Promise.resolve(null),
      ]);

      const partes = [`## Matriz de transición ${inicio.fecha} → ${fin.fecha}`, textoFiltros({ ...f, producto }), ""];
      if (kpi) {
        partes.push(
          "### Flujo de la cartera",
          `- Saldo inicial: ${usd(kpi.saldoInicial)} (${num(kpi.operacionesInicio)} operaciones) → saldo final: ${usd(kpi.saldoFinal)} (variación ${pct(kpi.pctVariacion)})`,
          `- Cancelaciones: ${usd(kpi.cancelaciones)} (${pct(kpi.pctCancelaciones)}, ${num(kpi.operacionesCanceladas)} ops) · Amortizado: ${usd(kpi.amortizado)} (${pct(kpi.pctAmortizado)}) · Nuevos: ${usd(kpi.nuevos)} (${pct(kpi.pctNuevos)})`,
          `- Contención: ${usd(kpi.contencion)} (${pct(kpi.pctContencion)}) · Recuperación: ${usd(kpi.recuperacion)} (${pct(kpi.pctRecuperacion)}) · Deterioro: ${usd(kpi.deterioro)} (${pct(kpi.pctDeterioro)})`,
          "",
        );
      }
      if (resumen?.length) {
        partes.push(
          "### Por calificación de origen (USD y % del saldo inicial de esa calificación)",
          tabla(resumen, [
            { titulo: "Calif.", valor: (r) => r.calificacionSEPS },
            { titulo: "Se mantiene", valor: (r) => `${usd(r.contencion)} (${pct(r.contencionPorcentaje)})` },
            { titulo: "Mejora", valor: (r) => `${usd(r.recuperacion)} (${pct(r.recuperacionPorcentaje)})` },
            { titulo: "Empeora", valor: (r) => `${usd(r.deterioro)} (${pct(r.deterioroPorcentaje)})` },
            { titulo: "Cancelado", valor: (r) => `${usd(r.cancelado)} (${pct(r.canceladoPorcentaje)})` },
          ]),
          "",
        );
      }
      if (filasMatriz?.length) {
        const etiqueta = (r: Fila) => String(r.calificacionSEPS ?? r.Nivel_Origen ?? r.Caption ?? "");
        const omitir = new Set(["calificacionSEPS", "Nivel_Origen", "Caption"]);
        const claves = Object.keys(filasMatriz[0]).filter((k) => !omitir.has(k));
        const fmt = matriz === "saldos" ? usd : pct;
        partes.push(
          `### Matriz ${matriz === "saldos" ? "en USD" : "en % por fila"} (filas = calificación inicial, columnas = final)`,
          tabla(filasMatriz, [
            { titulo: "Inicial \\ Final", valor: etiqueta },
            ...claves.map((k) => ({ titulo: k.toUpperCase(), valor: (r: Fila) => fmt(r[k]) })),
          ]),
        );
      }
      if (!kpi && !resumen?.length) return `Sin datos de transición entre ${inicio.fecha} y ${fin.fecha}.`;
      return partes.join("\n");
    }),
  );
}
