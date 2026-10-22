import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { rcGet } from "../api/rcClient.js";
import { mesDeId as resolverMes, resolverCorte } from "../api/resolvers.js";
import { manejar, pct, tabla, usd } from "../utils/formato.js";
import { filtros, periodo, resolverFiltros, resolverRango, textoFiltros } from "./comunes.js";

// La API devuelve "provicion" (con errata) y "costoPorRiesgos" en la serie histórica.
interface Historica {
  fechaCorteID: number;
  saldo: number;
  recuperacionPromedio: number;
  provicion?: number;
  provision?: number;
  costoPorRiesgos?: number;
  costoPorRiesgo?: number;
}
type PorCalificacion = { fechaCorteID: number } & Record<string, number>;
type Dimensional = Record<string, string | number> & {
  saldo: number;
  saldoRecuperado: number;
  provision: number;
  recuperacionPromedio: number;
  costoPorRiesgos: number;
};

const DIMENSIONES = {
  calificacion: { endpoint: "Recuperacion/GetDimensionalPorCalificacion", campo: "calificacionInicio" },
  oficina: { endpoint: "Recuperacion/GetDimensionalPorOficina", campo: "oficina" },
  destino_contable: { endpoint: "Recuperacion/GetDimensionalPorDestino", campo: "destinoContable" },
  tipo_cancelacion: { endpoint: "Recuperacion/GetDimensionalPorTipoCancelacion", campo: "origen" },
  producto: { endpoint: "Recuperacion/GetDimensionalPorProducto", campo: "producto" },
} as const;

const CALIFICACIONES = ["a1", "a2", "a3", "b1", "b2", "c1", "c2", "d", "e"];

export function register(server: McpServer) {
  server.registerTool(
    "rc_recuperacion",
    {
      title: "Recuperación de cartera en mora",
      description:
        "Recuperación de la cartera que cayó en mora. Tres vistas: 'historica' = serie mensual de saldo, % de recuperación " +
        "promedio, provisión y costo por riesgo (USD); 'calificacion' = % de recuperación mensual por calificación (A1…E); " +
        "'dimension' = en un corte, saldo, saldo recuperado, provisión, % de recuperación y costo por riesgo por calificación " +
        "de inicio, oficina, destino contable, tipo de cancelación o producto. Úsala para '¿cuánto recuperamos por tipo de cancelación?'.",
      inputSchema: {
        vista: z.enum(["historica", "calificacion", "dimension"]).default("historica").describe("Tipo de análisis."),
        dimension: z
          .enum(["calificacion", "oficina", "destino_contable", "tipo_cancelacion", "producto"])
          .default("tipo_cancelacion")
          .describe("Solo con vista='dimension': dimensión del desglose."),
        periodo: periodo.describe('Solo con vista="dimension": corte "YYYY-MM" (por defecto el último).'),
        desde: z.string().optional().describe('Vistas historica/calificacion: primer corte "YYYY-MM" (por defecto 12 meses atrás).'),
        hasta: z.string().optional().describe('Vistas historica/calificacion: último corte "YYYY-MM" (por defecto el último).'),
        ...filtros,
      },
    },
    manejar(async ({ vista, dimension, periodo, desde, hasta, ...f }) => {
      if (vista === "dimension") {
        const corte = await resolverCorte(periodo);
        const def = DIMENSIONES[dimension];
        const filas = (await rcGet<Dimensional[]>(def.endpoint, { fechaValor: corte.id })) ?? [];
        if (filas.length === 0) return `Sin datos de recuperación por ${dimension} al ${corte.fecha}.`;
        const orden = [...filas].sort((a, b) => b.saldo - a.saldo);
        return [
          `## Recuperación por ${dimension} al ${corte.fecha}`,
          "Esta vista no admite filtros: siempre es toda la cartera.",
          "",
          tabla(orden, [
            { titulo: dimension, valor: (r) => String(r[def.campo] ?? "—") },
            { titulo: "Saldo", valor: (r) => usd(r.saldo) },
            { titulo: "Recuperado", valor: (r) => usd(r.saldoRecuperado) },
            { titulo: "% recuperación", valor: (r) => pct(r.recuperacionPromedio) },
            { titulo: "Provisión", valor: (r) => usd(r.provision) },
            { titulo: "Costo por riesgo", valor: (r) => usd(r.costoPorRiesgos) },
          ]),
        ].join("\n");
      }

      const { inicio, fin } = await resolverRango(desde, hasta);
      const ids = await resolverFiltros(f);
      const params = {
        fechaInicio: inicio.id,
        fechaFin: fin.id,
        oficinaID: ids.oficina,
        asesorID: ids.asesor,
        destinoContableID: ids.destino,
        origenID: ids.origen,
      };
      const cabecera = [`## Recuperación ${inicio.fecha.slice(0, 7)} → ${fin.fecha.slice(0, 7)}`, textoFiltros(f), ""];

      if (vista === "calificacion") {
        const filas = (await rcGet<PorCalificacion[]>("Recuperacion/GetRecuperacionCalificacion", params)) ?? [];
        if (filas.length === 0) return "Sin datos de recuperación por calificación en ese rango.";
        const orden = [...filas].sort((a, b) => b.fechaCorteID - a.fechaCorteID);
        return [
          ...cabecera,
          "% de recuperación mensual por calificación.",
          tabla(orden, [
            { titulo: "Corte", valor: (r) => resolverMes(r.fechaCorteID) },
            ...CALIFICACIONES.map((c) => ({ titulo: c.toUpperCase(), valor: (r: PorCalificacion) => pct(r[c]) })),
          ]),
        ].join("\n");
      }

      const filas = (await rcGet<Historica[]>("Recuperacion/GetRecuperacionHistorica", params)) ?? [];
      if (filas.length === 0) return "Sin datos de recuperación en ese rango.";
      const orden = [...filas].sort((a, b) => b.fechaCorteID - a.fechaCorteID);
      return [
        ...cabecera,
        tabla(orden, [
          { titulo: "Corte", valor: (r) => resolverMes(r.fechaCorteID) },
          { titulo: "Saldo", valor: (r) => usd(r.saldo) },
          { titulo: "% recuperación", valor: (r) => pct(r.recuperacionPromedio) },
          { titulo: "Costo por riesgo", valor: (r) => usd(r.costoPorRiesgos ?? r.costoPorRiesgo) },
        ]),
      ].join("\n");
    }),
  );
}
