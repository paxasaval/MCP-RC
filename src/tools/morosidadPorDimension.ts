import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { rcGet } from "../api/rcClient.js";
import { resolverCorte } from "../api/resolvers.js";
import { manejar, num, pct, tabla, usd } from "../utils/formato.js";
import { diasMora, periodo } from "./comunes.js";

interface Fila {
  nombre: string;
  detalle?: string;
  operaciones: number;
  operacionesMora: number;
  saldoTotal: number;
  saldoMora: number;
  morosidad: number;
  saldoMoraAjustado: number;
  morosidadAjustado: number;
  castigado: number;
  data?: Fila[];
}

// Cada dimensión usa el endpoint agrupado que consume el frontend; su segundo
// nivel (data) es el desglose cruzado.
const DIMENSIONES = {
  oficina: { endpoint: "HistoricoCartera/GetDimensionalOficinaDestino", desglose: "destino contable" },
  destino_contable: { endpoint: "HistoricoCartera/GetDestinoContableOficina", desglose: "oficina" },
  origen: { endpoint: "HistoricoCartera/GetDimensionalOrigenDestino", desglose: "destino contable" },
  producto: { endpoint: "HistoricoCartera/GetDimensionalProducto", desglose: undefined },
} as const;

/**
 * La escala de la morosidad no es uniforme: el primer nivel de estos endpoints
 * viene como fracción (0.1076 = 10.76 %) y el segundo (data) ya en porcentaje.
 * Se detecta en cada nivel comparando con saldoMora/saldoTotal y se lleva a %.
 */
function escalarAPorcentaje(filas: Fila[]): Fila[] {
  const ref = filas.find((f) => f.saldoTotal > 0 && f.saldoMora > 0);
  const real = ref ? (100 * ref.saldoMora) / ref.saldoTotal : 0;
  const factor = ref && Math.abs(ref.morosidad * 100 - real) < Math.abs(ref.morosidad - real) ? 100 : 1;
  return filas.map((f) => ({
    ...f,
    morosidad: f.morosidad * factor,
    morosidadAjustado: f.morosidadAjustado * factor,
    data: f.data ? escalarAPorcentaje(f.data) : undefined,
  }));
}

const ORDEN = {
  morosidad: (f: Fila) => f.morosidad,
  morosidad_ajustada: (f: Fila) => f.morosidadAjustado,
  saldo_mora: (f: Fila) => f.saldoMora,
  saldo_total: (f: Fila) => f.saldoTotal,
};

export function register(server: McpServer) {
  server.registerTool(
    "rc_morosidad_por_dimension",
    {
      title: "Morosidad por oficina, producto, destino u origen",
      description:
        "Ranking de la morosidad en un corte según una dimensión de la cartera: oficina, destino contable (segmento), " +
        "origen de la operación o producto. Por cada valor devuelve saldo total y en mora (USD), morosidad normal y " +
        "ajustada (%), operaciones y su participación en la mora total. Con desglose=true añade el cruce con un segundo " +
        "nivel (oficina→destino, destino→oficina, origen→destino). Úsala para '¿qué oficina tiene más mora?'. " +
        "Para perfiles del socio (edad, género, buró…) usa rc_mora_por_segmento.",
      inputSchema: {
        dimension: z.enum(["oficina", "destino_contable", "origen", "producto"]).describe("Dimensión por la que agrupar."),
        periodo,
        dias_mora: diasMora,
        ordenar_por: z
          .enum(["morosidad", "morosidad_ajustada", "saldo_mora", "saldo_total"])
          .default("morosidad")
          .describe("Criterio del ranking (de mayor a menor)."),
        top: z.number().int().min(1).max(50).default(20).describe("Número máximo de filas a devolver."),
        desglose: z.boolean().default(false).describe("Incluir el desglose del segundo nivel para las primeras 5 filas."),
      },
    },
    manejar(async ({ dimension, periodo, dias_mora, ordenar_por, top, desglose }) => {
      const corte = await resolverCorte(periodo);
      const def = DIMENSIONES[dimension];
      const params: Record<string, number> = { fechaCorteID: corte.id, diasMora: dias_mora };
      // tipoMorosidad: el frontend siempre envía 0 (significado no documentado en el backend).
      if (dimension !== "producto") params.tipoMorosidad = 0;
      const filas = escalarAPorcentaje((await rcGet<Fila[]>(def.endpoint, params)) ?? []);
      if (filas.length === 0) return `Sin datos de ${dimension} para el corte ${corte.fecha}.`;

      const totalMora = filas.reduce((s, f) => s + (f.saldoMora ?? 0), 0);
      const totalSaldo = filas.reduce((s, f) => s + (f.saldoTotal ?? 0), 0);
      const clave = ORDEN[ordenar_por];
      const orden = [...filas].sort((a, b) => clave(b) - clave(a));
      const columnas = [
        { titulo: dimension, valor: (f: Fila) => (f.detalle ? `${f.nombre} (${f.detalle})` : f.nombre) },
        { titulo: "Ops", valor: (f: Fila) => num(f.operaciones) },
        { titulo: "Saldo total", valor: (f: Fila) => usd(f.saldoTotal) },
        { titulo: "Saldo mora", valor: (f: Fila) => usd(f.saldoMora) },
        { titulo: "Mora normal", valor: (f: Fila) => pct(f.morosidad) },
        { titulo: "Mora ajustada", valor: (f: Fila) => pct(f.morosidadAjustado) },
        { titulo: "% de la mora total", valor: (f: Fila) => pct(totalMora ? (100 * f.saldoMora) / totalMora : null) },
      ];

      const partes = [
        `## Morosidad por ${dimension} al ${corte.fecha} (mora ≥ ${dias_mora} días)`,
        `Total: saldo ${usd(totalSaldo)}, saldo en mora ${usd(totalMora)} (${pct(totalSaldo ? (100 * totalMora) / totalSaldo : null)}). Ordenado por ${ordenar_por}.`,
        "",
        tabla(orden, columnas, top),
      ];

      if (desglose && def.desglose) {
        for (const f of orden.slice(0, 5)) {
          if (!f.data?.length) continue;
          const sub = [...f.data].sort((a, b) => clave(b) - clave(a));
          // En el segundo nivel, `detalle` trae el valor de la dimensión cruzada.
          const subColumnas = [{ titulo: def.desglose, valor: (s: Fila) => s.detalle || s.nombre }, ...columnas.slice(1, 6)];
          partes.push("", `### ${f.nombre} por ${def.desglose}`, tabla(sub, subColumnas, 15));
        }
      }
      return partes.join("\n");
    }),
  );
}
