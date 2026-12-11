import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { RcError, rcGet } from "../api/rcClient.js";
import { corteAnterior, idDeFecha, resolverCorte } from "../api/resolvers.js";
import { manejar, num, pct, tabla } from "../utils/formato.js";

interface Decil {
  corte: number;
  de: number;
  hasta: number;
  numClientes: number;
  numBuenos: number;
  numMalos: number;
  malosFilaP: number;
  odds: string;
  ks: number;
}
interface Totales {
  totalClientes: number;
  totalBuenos: number;
  totalMalos: number;
  oddsTotal: string;
  ksMaximo: number;
  giniTotal: number;
}

const finDeMes = (m: string) => {
  if (!/^\d{4}-\d{2}$/.test(m)) throw new RcError(`Fecha "${m}" no válida. Usa el formato YYYY-MM.`);
  const [a, mm] = m.split("-").map(Number);
  return idDeFecha(new Date(Date.UTC(a, mm, 0)).toISOString());
};

export function register(server: McpServer) {
  server.registerTool(
    "rc_eficiencia_score",
    {
      title: "Eficiencia del score de buró de originación",
      description:
        "Mide qué tan bien el score de buró registrado al originar el crédito (ScoreBuroOrigen) separa a los buenos de los malos pagadores. Toma los créditos desembolsados " +
        "entre `desde` y `hasta`, observa su comportamiento durante `horizonte_meses` y los ordena en deciles de score. Devuelve " +
        "por decil el rango de score, los clientes, los malos, la tasa de malos (%), las odds y el KS, más el KS máximo y el " +
        "Gini total (0–1; por encima de 0.4 se considera buena discriminación). Úsala para '¿qué tan bien discrimina el score?'.",
      inputSchema: {
        desde: z.string().optional().describe('Primer mes de desembolso "YYYY-MM" (por defecto 6 meses antes de `hasta`).'),
        hasta: z
          .string()
          .optional()
          .describe('Último mes de desembolso "YYYY-MM" (por defecto el último corte menos el horizonte, para que el comportamiento esté completo).'),
        horizonte_meses: z.number().int().min(1).max(36).default(12).describe("Meses de comportamiento observados tras el desembolso."),
        deciles: z.number().int().min(2).max(20).default(10).describe("Número de grupos de score (2–20)."),
        mora_maxima: z.number().int().min(0).default(30).describe("Malo si los días de mora máximos superan este valor (0 = no usar)."),
        mora_promedio: z.number().int().min(0).default(0).describe("Malo si los días de mora promedio superan este valor (0 = no usar)."),
        criterio: z.enum(["AND", "OR"]).default("AND").describe("Con ambos umbrales: AND = deben cumplirse los dos; OR = basta uno."),
        equilibrar: z.boolean().default(false).describe("Submuestreo 50/50 de buenos y malos."),
      },
    },
    manejar(async ({ desde, hasta, horizonte_meses, deciles, mora_maxima, mora_promedio, criterio, equilibrar }) => {
      const ultimo = await resolverCorte();
      const mHasta = hasta ?? (await corteAnterior(ultimo, horizonte_meses)).fecha.slice(0, 7);
      const [a, m] = mHasta.split("-").map(Number);
      const mDesde = desde ?? new Date(Date.UTC(a, m - 6, 1)).toISOString().slice(0, 7);
      const r = await rcGet<{ scoreDeciles: Decil[]; scoreTotales: Totales[] }>("AnalisisEficienciaScore/GetAnalisisEficienciaScore", {
        numDeciles: deciles,
        horizonteMeses: horizonte_meses,
        moraMaxima: mora_maxima,
        moraPromedio: mora_promedio,
        fechaDesde: finDeMes(mDesde),
        fechaHasta: finDeMes(mHasta),
        equilibrar: equilibrar ? 1 : 0,
        criterioMalo: criterio,
      });
      const t = r?.scoreTotales?.[0];
      if (!t || t.totalClientes === 0) {
        return `Sin créditos con score de originación desembolsados entre ${mDesde} y ${mHasta}. Si ocurre en cualquier rango, la institución no tiene scores cargados en RC.`;
      }

      const regla = [mora_maxima > 0 && `mora máxima > ${mora_maxima} días`, mora_promedio > 0 && `mora promedio > ${mora_promedio} días`]
        .filter(Boolean)
        .join(criterio === "AND" ? " y " : " o ");
      return [
        `## Eficiencia del score: desembolsos ${mDesde} → ${mHasta}, horizonte ${horizonte_meses} meses`,
        `Malo = ${regla || "mora máxima > 30 días"}${equilibrar ? " · muestra equilibrada 50/50" : ""}.`,
        `**KS máximo ${pct(t.ksMaximo)} · Gini ${t.giniTotal.toFixed(3)}** · ${num(t.totalClientes)} clientes (${num(t.totalBuenos)} buenos, ${num(t.totalMalos)} malos, odds ${t.oddsTotal}).`,
        "Decil 1 = score más bajo. Un score que discrimina bien concentra la tasa de malos en los primeros deciles.",
        "",
        tabla(r.scoreDeciles, [
          { titulo: "Decil", valor: (d) => String(d.corte) },
          { titulo: "Score", valor: (d) => `${num(d.de)} – ${num(d.hasta)}` },
          { titulo: "Clientes", valor: (d) => num(d.numClientes) },
          { titulo: "Malos", valor: (d) => num(d.numMalos) },
          { titulo: "Tasa de malos", valor: (d) => pct(d.malosFilaP) },
          { titulo: "Odds", valor: (d) => d.odds },
          { titulo: "KS", valor: (d) => pct(d.ks) },
        ]),
      ].join("\n");
    }),
  );
}
