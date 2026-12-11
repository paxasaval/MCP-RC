import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { rcGet } from "../api/rcClient.js";
import { corteAnterior, normalizarFecha, resolverCorte } from "../api/resolvers.js";
import { manejar, num, pct, pp, tabla, usd } from "../utils/formato.js";
import { diasMora, filtros, periodo, resolverFiltros, textoFiltros } from "./comunes.js";

interface Summary {
  saldoTotal: number;
  saldoRiesgo: number;
  morosidad: number;
  castigado: number;
  saldoRiesgoAjustado: number;
  morosidadAjustada: number;
  operaciones: number;
}

interface Variacion {
  fechaCorte: string;
  operaciones: number;
  saldoTotal: number;
  vencido: number;
  castigado: number;
  morosidadNormal: number;
  morosidadAjustada: number;
}

export function register(server: McpServer) {
  server.registerTool(
    "rc_resumen_morosidad",
    {
      title: "Resumen de morosidad",
      description:
        "Foto de la cartera en un corte: saldo total (USD), saldo en riesgo, morosidad normal y ajustada (%), " +
        "castigado (USD) y número de operaciones, más la variación mensual y anual de la mora (puntos porcentuales) " +
        "y la evolución de los últimos 12 meses. Úsala para preguntas generales como '¿cómo cerró la mora en septiembre?'. " +
        "Para saber dónde se concentra la mora usa rc_morosidad_por_dimension o rc_mora_por_segmento.",
      inputSchema: { periodo, dias_mora: diasMora, ...filtros },
    },
    manejar(async ({ periodo, dias_mora, ...f }) => {
      const corte = await resolverCorte(periodo);
      const inicio = await corteAnterior(corte, 12);
      const ids = await resolverFiltros(f);

      const [resumen, serie] = await Promise.all([
        rcGet<Summary[]>("HistoricoCartera/GetSummaryMorosidad", { fechaCorteID: corte.id, diasMora: dias_mora, ...ids }),
        rcGet<Variacion[]>("HistoricoCartera/GetMorosidadVariacion", {
          fechaInicioID: inicio.id,
          fechaCorteID: corte.id,
          diasMora: dias_mora,
          ...ids,
        }),
      ]);
      const s = resumen?.[0];
      if (!s) return `Sin datos para el corte ${corte.fecha}.`;

      const orden = (serie ?? [])
        .map((v) => ({ ...v, fecha: normalizarFecha(v.fechaCorte) ?? "" }))
        .sort((a, b) => a.fecha.localeCompare(b.fecha));
      const ultimo = orden[orden.length - 1];
      const previo = orden[orden.length - 2];
      const hace12 = orden.length >= 13 ? orden[orden.length - 13] : undefined;
      const delta = (campo: "morosidadNormal" | "morosidadAjustada", base?: Variacion) =>
        ultimo && base ? pp(ultimo[campo] - base[campo]) : "—";

      return [
        `## Morosidad al ${corte.fecha} (mora ≥ ${dias_mora} días)`,
        textoFiltros(f),
        "",
        // `operaciones` del resumen son las operaciones en mora (coincide con la suma de operacionesMora por segmento).
        `- Saldo total: ${usd(s.saldoTotal)} · operaciones en mora: ${num(s.operaciones)}`,
        `- Morosidad normal: ${pct(s.morosidad)} (saldo en riesgo ${usd(s.saldoRiesgo)}) · vs mes anterior ${delta("morosidadNormal", previo)} · vs hace 12 meses ${delta("morosidadNormal", hace12)}`,
        `- Morosidad ajustada (incluye castigos): ${pct(s.morosidadAjustada)} (saldo en riesgo ajustado ${usd(s.saldoRiesgoAjustado)}) · vs mes anterior ${delta("morosidadAjustada", previo)} · vs hace 12 meses ${delta("morosidadAjustada", hace12)}`,
        `- Cartera castigada: ${usd(s.castigado)}`,
        "",
        "### Evolución",
        tabla(orden.slice().reverse(), [
          { titulo: "Corte", valor: (v) => v.fecha.slice(0, 7) },
          { titulo: "Saldo total", valor: (v) => usd(v.saldoTotal) },
          { titulo: "Vencido", valor: (v) => usd(v.vencido) },
          { titulo: "Mora normal", valor: (v) => pct(v.morosidadNormal) },
          { titulo: "Mora ajustada", valor: (v) => pct(v.morosidadAjustada) },
        ]),
      ].join("\n");
    }),
  );
}
