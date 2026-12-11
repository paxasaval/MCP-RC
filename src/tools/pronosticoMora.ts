import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { rcGet } from "../api/rcClient.js";
import { normalizarFecha } from "../api/resolvers.js";
import { manejar, pct, tabla } from "../utils/formato.js";
import { diasMora } from "./comunes.js";

interface Pronostico {
  data: { tipo: string; fecha: string; morosidad: number }[];
  limiteExteriorInferior: number;
  limiteExteriorSuperior: number;
  limiteInferiorUR: number;
  limiteSuperiorUR: number;
  rangos: { orden: number; min: number; max: number; etiqueta: string }[];
}

export function register(server: McpServer) {
  server.registerTool(
    "rc_pronostico_mora",
    {
      title: "Pronóstico de morosidad",
      description:
        "Proyección de la morosidad (%) de los próximos meses a partir de la serie histórica, con el rango de riesgo en que cae " +
        "cada mes y los límites estadísticos del pronóstico. Puede pronosticar la mora normal o la ajustada (con castigos). " +
        "Devuelve solo los meses futuros; para la historia usa rc_resumen_morosidad. Úsala para 'proyección de mora a 6 meses'.",
      inputSchema: {
        tipo: z.enum(["normal", "ajustada"]).default("normal").describe("Mora normal o ajustada (incluye castigos)."),
        meses: z.number().int().min(1).max(24).default(6).describe("Meses a pronosticar."),
        dias_mora: diasMora,
      },
    },
    manejar(async ({ tipo, meses, dias_mora }) => {
      const endpoint = tipo === "normal" ? "PronosticoMora/GetPronosticoNormal" : "PronosticoMora/GetPronosticoAjustado";
      // numRangos: el frontend siempre pide 3 rangos de riesgo.
      const r = await rcGet<Pronostico>(endpoint, { diasMora: dias_mora, meses, numRangos: 3 });
      if (!r?.data?.length) return "Sin datos para el pronóstico de mora.";

      const filas = r.data
        .map((d) => ({ ...d, mes: (normalizarFecha(d.fecha) ?? String(d.fecha)).slice(0, 7) }))
        .sort((a, b) => a.mes.localeCompare(b.mes));
      const rango = (v: number) => r.rangos?.find((x) => v >= x.min && v <= x.max)?.etiqueta ?? "fuera de rango";

      return [
        `## Pronóstico de mora ${tipo} a ${meses} meses (umbral de mora ${dias_mora} días)`,
        "",
        tabla(filas, [
          { titulo: "Mes", valor: (f) => f.mes },
          { titulo: "Morosidad proyectada", valor: (f) => pct(f.morosidad) },
          { titulo: "Rango", valor: (f) => rango(f.morosidad) },
        ]),
        "",
        "### Rangos del pronóstico",
        tabla([...(r.rangos ?? [])].sort((a, b) => a.orden - b.orden), [
          { titulo: "Rango", valor: (x) => x.etiqueta },
          { titulo: "Desde", valor: (x) => pct(x.min) },
          { titulo: "Hasta", valor: (x) => pct(x.max) },
        ]),
        `Banda del pronóstico: ${pct(r.limiteInferiorUR)} – ${pct(r.limiteSuperiorUR)}; límites exteriores ${pct(r.limiteExteriorInferior)} – ${pct(r.limiteExteriorSuperior)}.`,
      ].join("\n");
    }),
  );
}
