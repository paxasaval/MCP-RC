import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { rcGet } from "../api/rcClient.js";
import { cortesB11, fechaDeId, resolverCorteB11 } from "../api/resolvers.js";
import { manejar, pct, tabla, usd } from "../utils/formato.js";

interface Resultados {
  resultados: { nombre: string; valor: number; esCabecera: boolean }[];
  analisis: { orden: number; nombre: string; porcentaje: number }[];
}
interface ICC {
  fechaID: number;
  valorICC: number;
}

const ES_RATIO = /\b(ICC|COBERTURA|[IÍ]NDICE)\b/i;

export function register(server: McpServer) {
  server.registerTool(
    "rc_resultado_ejercicio",
    {
      title: "Resultado del ejercicio e ICC",
      description:
        "Estado de resultados de la institución en un mes con balance B11: ingresos, gastos y utilidad por línea (USD), " +
        "más los indicadores de análisis (%). Incluye la serie histórica del ICC (índice de calidad de cartera) en el rango " +
        "pedido. Úsala para 'resultado del ejercicio de junio' o 'evolución del ICC'.",
      inputSchema: {
        periodo: z.string().optional().describe('Mes "YYYY-MM" con balance B11. Por defecto el último cargado.'),
        icc_desde: z.string().optional().describe('Primer mes "YYYY-MM" de la serie del ICC (por defecto 12 meses antes).'),
      },
    },
    manejar(async ({ periodo, icc_desde }) => {
      const corte = await resolverCorteB11(periodo);
      const lista = await cortesB11();
      const inicio = icc_desde ? await resolverCorteB11(icc_desde) : lista[Math.max(0, lista.findIndex((c) => c.id === corte.id) - 12)];
      const [res, icc] = await Promise.all([
        rcGet<Resultados>("ResultadoEjercicio/GetResultadoEjercicio", { fechaCorteID: corte.id }),
        rcGet<ICC[]>("ResultadoEjercicio/GetHistoricoICC", { fechaIniID: inicio.id, fechaFinID: corte.id }),
      ]);
      if (!res?.resultados?.length) return `Sin resultado del ejercicio para ${corte.fecha}.`;

      const partes = [
        `## Resultado del ejercicio al ${corte.fecha}`,
        "",
        tabla(
          res.resultados,
          [
            { titulo: "Concepto", valor: (r) => (r.esCabecera ? `**${r.nombre}**` : r.nombre) },
            // Algunas líneas (ICC, cobertura) son ratios, no montos.
            { titulo: "Valor", valor: (r) => (ES_RATIO.test(r.nombre) ? r.valor.toFixed(4) : usd(r.valor)) },
          ],
          60,
        ),
      ];
      if (res.analisis?.length) {
        partes.push(
          "",
          "### Indicadores",
          tabla([...res.analisis].sort((a, b) => a.orden - b.orden), [
            { titulo: "Indicador", valor: (a) => a.nombre },
            { titulo: "%", valor: (a) => pct(a.porcentaje) },
          ]),
        );
      }
      if (icc?.length) {
        partes.push(
          "",
          `### ICC histórico (${inicio.fecha.slice(0, 7)} → ${corte.fecha.slice(0, 7)})`,
          tabla([...icc].sort((a, b) => b.fechaID - a.fechaID), [
            { titulo: "Mes", valor: (i) => fechaDeId(i.fechaID).slice(0, 7) },
            { titulo: "ICC", valor: (i) => pct(i.valorICC) },
          ]),
        );
      }
      return partes.join("\n");
    }),
  );
}
