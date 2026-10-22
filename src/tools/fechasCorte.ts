import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { periodos } from "../api/resolvers.js";
import { manejar } from "../utils/formato.js";

const NOMBRES = { M: "mensuales", TR: "trimestrales", SM: "semestrales", AN: "anuales" } as const;

export function register(server: McpServer) {
  server.registerTool(
    "rc_fechas_corte",
    {
      title: "Fechas de corte disponibles",
      description:
        "Lista los periodos de cartera cargados en RC (por defecto los cortes mensuales). " +
        "Úsala para saber qué meses se pueden consultar antes de llamar a otras herramientas rc_*, " +
        "o cuando una herramienta responda que no hay datos para un periodo.",
      inputSchema: {
        agrupacion: z
          .enum(["M", "TR", "SM", "AN"])
          .default("M")
          .describe("M = cortes mensuales, TR = trimestres, SM = semestres, AN = años."),
      },
    },
    manejar(async ({ agrupacion }) => {
      const lista = await periodos(agrupacion);
      if (lista.length === 0) return `No hay periodos ${NOMBRES[agrupacion]} cargados en RC.`;
      const recientes = [...lista].reverse().slice(0, 36);
      const etiquetas = recientes.map((p) => (agrupacion === "M" ? p.fin.slice(0, 7) : `${p.etiqueta || p.fin.slice(0, 7)} (fin ${p.fin})`));
      return [
        `Periodos ${NOMBRES[agrupacion]} cargados: ${lista.length}.`,
        `Primero: ${lista[0].fin}. Último: ${lista[lista.length - 1].fin}.`,
        `Más recientes${lista.length > 36 ? " (36)" : ""}: ${etiquetas.join(", ")}.`,
      ].join("\n");
    }),
  );
}
