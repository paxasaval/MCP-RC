import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { rcGet } from "../api/rcClient.js";
import { corteAnterior, fechaDeId, resolverCorte } from "../api/resolvers.js";
import { manejar, pct, pp, tabla } from "../utils/formato.js";
import { diasMora, periodo } from "./comunes.js";

interface Configuracion {
  configuracionLimiteID: number;
  nombre: string;
  fechaAprobacionID: number;
  vigencia: number;
}
interface Nivel {
  nombre: string;
  descripcion: string;
  rangoInicio: number;
  rangoFin: number;
}
interface Summary {
  morosidad: number;
  morosidadAjustada: number;
}
interface LimiteCosecha {
  nombreMetrica: string;
  valorM: Record<string, number | null>;
}

export function register(server: McpServer) {
  server.registerTool(
    "rc_limites_riesgo",
    {
      title: "Límites de riesgo aprobados",
      description:
        "Compara la morosidad institucional de un corte (%) con los niveles de riesgo del límite aprobado vigente para mora " +
        "normal o ajustada (rangos en %), e indica en qué nivel cae y cuánto falta para el siguiente. Con incluir_cosechas=true " +
        "añade los límites inferior/superior (LI/LS, %) vigentes para las cosechas por madurez. Úsala para '¿estamos dentro " +
        "de los límites aprobados?'. Para comparar oficinas contra el límite usa rc_morosidad_por_dimension.",
      inputSchema: {
        indicador: z.enum(["mora_normal", "mora_ajustada"]).default("mora_normal").describe("Indicador de mora a evaluar."),
        periodo,
        dias_mora: diasMora,
        incluir_cosechas: z.boolean().default(false).describe("Incluir los límites LI/LS de las cosechas (prevalencia, 12 meses)."),
      },
    },
    manejar(async ({ indicador, periodo, dias_mora, incluir_cosechas }) => {
      const corte = await resolverCorte(periodo);
      const nombreIndicador = indicador === "mora_normal" ? "Mora Normal" : "Mora Ajustada";
      const [configs, resumen] = await Promise.all([
        rcGet<Configuracion[]>("ConfiguracionLimite/GetConfLimiteAprobadoByIndicador", { indicador: nombreIndicador }),
        rcGet<Summary[]>("HistoricoCartera/GetSummaryMorosidad", { fechaCorteID: corte.id, diasMora: dias_mora }),
      ]);
      const config = configs?.[0];
      const mora = indicador === "mora_normal" ? resumen?.[0]?.morosidad : resumen?.[0]?.morosidadAjustada;

      const partes = [`## Límites de riesgo — ${nombreIndicador} al ${corte.fecha} (mora > ${dias_mora} días)`, ""];
      if (!config) {
        partes.push(`No hay un límite aprobado para ${nombreIndicador}. Morosidad actual: ${pct(mora)}.`);
      } else {
        const niveles = ((await rcGet<Nivel[]>("NivelRiesgo/GetNivelRiesgoByConfigID", { configID: config.configuracionLimiteID })) ?? []).sort(
          (a, b) => a.rangoInicio - b.rangoInicio,
        );
        const actual = mora === undefined ? undefined : niveles.find((n) => mora >= n.rangoInicio && mora <= n.rangoFin);
        const siguiente = actual ? niveles[niveles.indexOf(actual) + 1] : undefined;
        partes.push(
          `Límite vigente: **${config.nombre}**${config.fechaAprobacionID ? ` (aprobado ${fechaDeId(config.fechaAprobacionID)})` : ""}.`,
          `Morosidad actual: **${pct(mora)}** → nivel **${actual?.nombre ?? "fuera de los rangos definidos"}**` +
            (siguiente && mora !== undefined ? `; margen hasta el nivel "${siguiente.nombre}": ${pp(siguiente.rangoInicio - mora)}.` : "."),
          "",
          tabla(niveles, [
            { titulo: "Nivel", valor: (n) => (n === actual ? `**${n.nombre}** ◀ actual` : n.nombre) },
            { titulo: "Desde", valor: (n) => pct(n.rangoInicio) },
            { titulo: "Hasta", valor: (n) => pct(n.rangoFin) },
            { titulo: "Descripción", valor: (n) => n.descripcion ?? "" },
          ]),
        );
      }

      if (incluir_cosechas) {
        const desde = await corteAnterior(corte, 12);
        const limites =
          (await rcGet<LimiteCosecha[]>("LimitesCosecha/GetLimitesUltimos", {
            tipoCosecha: "PRE",
            numMeses: 12,
            agrupacionFecha: "M",
            fechaID: desde.id,
          })) ?? [];
        const ms = [1, 3, 6, 9, 12];
        partes.push(
          "",
          "### Límites de cosechas (prevalencia, % de mora por madurez)",
          limites.length
            ? tabla(limites, [
                { titulo: "Métrica", valor: (l) => l.nombreMetrica },
                ...ms.map((m) => ({ titulo: `M${m}`, valor: (l: LimiteCosecha) => pct(l.valorM?.[`M${m}`]) })),
              ])
            : "No hay límites de cosechas definidos.",
        );
      }
      return partes.join("\n");
    }),
  );
}
