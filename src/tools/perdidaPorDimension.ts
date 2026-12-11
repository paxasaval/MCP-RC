import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { rcGet } from "../api/rcClient.js";
import { resolverCorte, resolverOpcional } from "../api/resolvers.js";
import { manejar, pct, tabla, trazabilidad, usd } from "../utils/formato.js";
import { periodo, textoFiltros, VENTANAS, ventana } from "./comunes.js";

type Fila = Record<string, unknown> & {
  ead: number;
  provision: number;
  pe: number;
  pE_99: number;
  pD_P: number;
  lgD_P: number;
};

// conFecha=false: el endpoint no recibe corte y devuelve el último cálculo.
const DIMENSIONES = {
  calificacion: { endpoint: "Perdida/GetTotalCalificacionPerdida", conFecha: true },
  destino_contable: { endpoint: "Perdida/GetDestinoContablePerdida", conFecha: true },
  provincia_canton: { endpoint: "Perdida/GetDetalleProvinciaCantonPerdida", conFecha: true },
  nivel_estudios: { endpoint: "Perdida/GetNivelEstudioPerdida", conFecha: true },
  genero: { endpoint: "Perdida/GetGeneroPerdida", conFecha: true },
  oficina: { endpoint: "Perdida/GetOficinaPerdida", conFecha: false },
  destino_producto: { endpoint: "Perdida/GetDestinoProductoPerdida", conFecha: false },
} as const;

// Campos de texto que no identifican al grupo (composición opcional del backend).
const NO_ETIQUETA = new Set(["calificacionDominante", "calificacionRiesgo"]);
const etiqueta = (f: Fila) =>
  Object.entries(f)
    .filter(([k, v]) => typeof v === "string" && !NO_ETIQUETA.has(k))
    .map(([, v]) => String(v).trim())
    .join(" / ") || "—";

export function register(server: McpServer) {
  server.registerTool(
    "rc_perdida_por_dimension",
    {
      title: "Pérdida esperada por dimensión",
      description:
        "Reparte la pérdida esperada (PE) de una ventana del modelo por calificación, destino contable, provincia/cantón, " +
        "nivel de estudios, género, oficina o destino+producto. Por grupo devuelve exposición EAD, provisión, PE y PE al 99 % " +
        "(USD), PD y LGD (%), tasa de pérdida PE/EAD (%) y su participación en la PE total. Úsala para '¿dónde se concentra " +
        "la pérdida?'. Nota: oficina y destino_producto no aceptan corte y usan el último cálculo del modelo.",
      inputSchema: {
        dimension: z
          .enum(["calificacion", "destino_contable", "provincia_canton", "nivel_estudios", "genero", "oficina", "destino_producto"])
          .describe("Dimensión por la que repartir la pérdida."),
        ventana,
        periodo,
        top: z.number().int().min(1).max(50).default(20).describe("Máximo de filas (ordenadas por PE)."),
        oficina: z.string().optional().describe("Nombre de la oficina para filtrar."),
        destino_contable: z.string().optional().describe("Destino contable para filtrar."),
        producto: z.string().optional().describe("Producto para filtrar."),
      },
    },
    manejar(async ({ dimension, ventana, periodo, top, oficina, destino_contable, producto }) => {
      const def = DIMENSIONES[dimension];
      const corte = def.conFecha ? await resolverCorte(periodo) : undefined;
      const [oficinaID, destinoContableID, productoID] = await Promise.all([
        resolverOpcional("oficina", oficina),
        resolverOpcional("destino_contable", destino_contable),
        resolverOpcional("producto", producto),
      ]);
      const filas =
        (await rcGet<Fila[]>(def.endpoint, { tipoValor: ventana, fechaCorteID: corte?.id, oficinaID, destinoContableID, productoID })) ?? [];
      if (filas.length === 0) return `Sin datos de pérdida por ${dimension}.`;

      const totalPe = filas.reduce((s, f) => s + (f.pe ?? 0), 0);
      const totalEad = filas.reduce((s, f) => s + (f.ead ?? 0), 0);
      const orden = [...filas].sort((a, b) => (b.pe ?? 0) - (a.pe ?? 0));
      return [
        `## Pérdida esperada por ${dimension} (${VENTANAS[ventana].nombre})${corte ? ` al ${corte.fecha}` : " — último cálculo del modelo"}`,
        textoFiltros({ oficina, destino_contable, producto }),
        `Total: EAD ${usd(totalEad)}, PE ${usd(totalPe)} (${pct(totalEad ? (100 * totalPe) / totalEad : null)} de la exposición).`,
        "",
        tabla(
          orden,
          [
            { titulo: dimension, valor: etiqueta },
            { titulo: "EAD", valor: (f) => usd(f.ead) },
            { titulo: "Provisión", valor: (f) => usd(f.provision) },
            { titulo: "PE", valor: (f) => usd(f.pe) },
            { titulo: "PE 99%", valor: (f) => usd(f.pE_99) },
            { titulo: "PD", valor: (f) => pct(f.pD_P * 100) },
            { titulo: "LGD", valor: (f) => pct(f.lgD_P * 100) },
            { titulo: "PE/EAD", valor: (f) => pct(f.ead ? (100 * f.pe) / f.ead : null) },
            { titulo: "% de la PE", valor: (f) => pct(totalPe ? (100 * f.pe) / totalPe : null) },
          ],
          top,
        ),
        "",
        "PD y LGD del grupo son promedios ponderados por EAD; como el grupo mezcla calificaciones, EAD × PD × LGD no coincide exactamente con su PE (la identidad solo es exacta por calificación).",
        trazabilidad([
          `Fuente: API RC · ${def.endpoint} (sp_perdidaDetalle), ventana ${ventana}${corte ? `, corte ${corte.fecha}` : ""}. Excluye castigadas, calificación E y operaciones canceladas en el mes.`,
          "Metodología: rc_metodologia tema='perdida_esperada' sección='PE por dimensión' · Evidencia: rc_auditoria_perdida vista='conciliacion'.",
        ]),
      ].join("\n");
    }),
  );
}
