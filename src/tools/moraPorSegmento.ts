import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { rcGet } from "../api/rcClient.js";
import { fechaDeId, resolverCorte } from "../api/resolvers.js";
import { manejar, num, pct, pp, tabla, usd } from "../utils/formato.js";
import { diasMora, filtros, periodo, resolverFiltros, textoFiltros } from "./comunes.js";

// Segmentos que entiende MoraPorSegmentacion (parámetro `segmento`).
const SEGMENTOS = {
  provincia: "PROVINCIA",
  canton: "CANTON",
  edad: "EDAD",
  genero: "GENERO",
  estudios: "ESTUDIOS",
  actividad_sujeto: "SUJETO",
  ingresos: "INGRESOS",
  buro: "BURO",
  bancarizado: "BANCARIZADO",
  producto: "PRODUCTO",
  garantia: "GARANTIA",
  tipo_credito: "CREDITO",
  amortizacion: "AMORTIZACION",
  origen: "ORIGEN",
  asesor: "ASESOR",
  oficina: "OFICINA",
  condicion_ingreso: "INICIO",
  destino_financiero: "FINANCIERO",
  actividad_economica: "ACTIVIDAD",
} as const;

type Segmento = keyof typeof SEGMENTOS;
const CLAVES = Object.keys(SEGMENTOS) as [Segmento, ...Segmento[]];

interface FilaSegmento {
  nombre: string;
  operaciones: number;
  operacionesMora: number;
  saldoTotal: number;
  moraNormal: number;
  moraAjustada: number;
  moraAnteriorNormal: number;
  moraAnteriorAjustada: number;
}

interface FilaHistorica {
  fechaCorteID: number;
  operaciones: number;
  saldoTotal: number;
  saldoRiesgo: number;
  moraNormal: number;
  moraAjustada: number;
}

export function register(server: McpServer) {
  server.registerTool(
    "rc_mora_por_segmento",
    {
      title: "Morosidad por segmento del socio o del crédito",
      description:
        "Morosidad normal y ajustada (%) por segmento: perfil del socio (provincia, cantón, edad, género, estudios, " +
        "actividad, ingresos), comportamiento externo (buró, bancarizado), atributos del crédito (producto, garantía, " +
        "tipo de crédito, amortización, origen) o gestión (asesor, oficina, condición de ingreso, destino financiero, " +
        "actividad económica). Incluye saldo (USD), operaciones y el cambio frente al mes anterior (pp). " +
        "Si se indica `valor`, devuelve en cambio la evolución histórica mensual de ese valor del segmento " +
        "(p. ej. segmento=genero, valor='FEMENINO').",
      inputSchema: {
        segmento: z.enum(CLAVES).describe("Segmento por el que agrupar la cartera."),
        valor: z
          .string()
          .optional()
          .describe("Valor concreto del segmento (tal como aparece en el ranking) para obtener su serie histórica."),
        periodo,
        dias_mora: diasMora,
        top: z.number().int().min(1).max(50).default(25).describe("Máximo de filas del ranking."),
        ...filtros,
      },
    },
    manejar(async ({ segmento, valor, periodo, dias_mora, top, ...f }) => {
      const corte = await resolverCorte(periodo);
      const ids = await resolverFiltros(f);
      const base = { fechaCorteID: corte.id, diasMora: dias_mora, segmento: SEGMENTOS[segmento], ...ids };

      if (valor) {
        const serie = (await rcGet<FilaHistorica[]>("MoraPorSegmentacion/GetMoraHistoricaPorSegmento", { ...base, valorFiltro: valor })) ?? [];
        if (serie.length === 0) return `Sin datos para ${segmento}="${valor}". Revisa el valor con el ranking del segmento.`;
        const orden = [...serie].sort((a, b) => b.fechaCorteID - a.fechaCorteID);
        return [
          `## Evolución de la mora de ${segmento} = "${valor}" (mora > ${dias_mora} días)`,
          textoFiltros(f),
          "",
          tabla(orden, [
            { titulo: "Corte", valor: (r) => fechaDeId(r.fechaCorteID).slice(0, 7) },
            // En la serie histórica, `operaciones` son las operaciones en mora.
            { titulo: "Ops en mora", valor: (r) => num(r.operaciones) },
            { titulo: "Saldo total", valor: (r) => usd(r.saldoTotal) },
            { titulo: "Saldo en riesgo", valor: (r) => usd(r.saldoRiesgo) },
            { titulo: "Mora normal", valor: (r) => pct(r.moraNormal) },
            { titulo: "Mora ajustada", valor: (r) => pct(r.moraAjustada) },
          ]),
        ].join("\n");
      }

      const filas = (await rcGet<FilaSegmento[]>("MoraPorSegmentacion/GetMoraPorSegmento", base)) ?? [];
      if (filas.length === 0) return `Sin datos del segmento ${segmento} para el corte ${corte.fecha}.`;
      const orden = [...filas].sort((a, b) => b.saldoTotal - a.saldoTotal);
      return [
        `## Mora por ${segmento} al ${corte.fecha} (mora > ${dias_mora} días)`,
        textoFiltros(f),
        "Ordenado por saldo total. Δ = cambio de la mora normal frente al mes anterior.",
        "",
        tabla(
          orden,
          [
            { titulo: segmento, valor: (r) => r.nombre },
            { titulo: "Ops", valor: (r) => num(r.operaciones) },
            { titulo: "Ops en mora", valor: (r) => num(r.operacionesMora) },
            { titulo: "Saldo total", valor: (r) => usd(r.saldoTotal) },
            { titulo: "Mora normal", valor: (r) => pct(r.moraNormal) },
            { titulo: "Δ mes", valor: (r) => pp(r.moraNormal - r.moraAnteriorNormal) },
            { titulo: "Mora ajustada", valor: (r) => pct(r.moraAjustada) },
          ],
          top,
        ),
      ].join("\n");
    }),
  );
}
