import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { rcGet } from "../api/rcClient.js";
import { corteAnterior, normalizarFecha, resolverCorte, resolverOpcional, resolverPeriodo, type Agrupacion } from "../api/resolvers.js";
import { manejar, pct, tabla, usd } from "../utils/formato.js";
import { diasMora, filtros, resolverFiltros, textoFiltros } from "./comunes.js";

interface Cosecha {
  fechaDesembolso: string;
  colocacion: number;
  valoresM: Record<string, number | null>;
  // La API marca por madurez si el valor es proyectado o tiene dato insuficiente: {"M1": false, …}.
  esProyectado?: Record<string, boolean>;
  datoInsuficiente?: Record<string, boolean>;
}

/**
 * Valor observado de una madurez. Las madureces que la cohorte aún no alcanza
 * vienen marcadas como proyectadas (con valor 0), así que se muestran como "—".
 * Con ? se marcan las de dato insuficiente.
 */
function observado(c: Cosecha, m: string): number | undefined {
  const v = c.valoresM?.[m];
  if (v === null || v === undefined || c.esProyectado?.[m]) return undefined;
  return v;
}

function celda(c: Cosecha, m: string): string {
  const v = observado(c, m);
  return v === undefined ? "—" : `${pct(v)}${c.datoInsuficiente?.[m] ? "?" : ""}`;
}

interface RespuestaCosechas {
  cosecha: Cosecha[];
  limites?: { nombreMetrica: string; valorM: Record<string, number | null> }[];
}

const MESES_ATRAS: Record<Agrupacion, number> = { M: 12, TR: 36, SM: 48, AN: 60 };

/** Madureces a mostrar como columnas según el horizonte. */
function puntos(nMeses: number): number[] {
  const base = nMeses <= 12 ? [1, 3, 6, 9, 12] : [3, 6, 12, 18, 24, 36];
  return base.filter((m) => m <= nMeses);
}

export function register(server: McpServer) {
  server.registerTool(
    "rc_cosechas",
    {
      title: "Análisis de cosechas (vintage)",
      description:
        "Matriz de cosechas: para cada cohorte de desembolso (mes, trimestre, semestre o año) devuelve el monto colocado " +
        "(USD) y el % de la cohorte que está en mora a cada madurez (M1, M3, M6, M12…, meses desde el desembolso), " +
        "más los límites de riesgo aprobados si existen. Úsala para '¿cómo maduran las cosechas de 2025?' o para comparar " +
        "la calidad de originación entre periodos. Para el perfil del socio dentro de una cosecha usa rc_perfil_cosecha.",
      inputSchema: {
        desde: z
          .string()
          .optional()
          .describe('Primera cohorte a incluir, "YYYY-MM". Por defecto 12 meses atrás (o 3–5 años si se agrupa por trimestre, semestre o año). La matriz llega siempre hasta el último corte.'),
        agrupacion: z.enum(["M", "TR", "SM", "AN"]).default("M").describe("Agrupación de las cohortes: M mensual, TR trimestral, SM semestral, AN anual."),
        meses: z.number().int().min(1).max(60).default(12).describe("Horizonte de madurez en meses (por defecto 12)."),
        tipo: z
          .enum(["PRE", "IPP"])
          .default("PRE")
          .describe("PRE = prevalencia (mora vigente de la cohorte en cada madurez, la vista general). IPP = deterioro inicial (puede no estar disponible)."),
        dias_mora: diasMora,
        incluye_castigo: z.boolean().default(true).describe("Contar la cartera castigada como mora."),
        producto: z.string().optional().describe("Nombre del producto para filtrar."),
        ...filtros,
      },
    },
    manejar(async ({ desde, agrupacion, meses, tipo, dias_mora, incluye_castigo, producto, ...f }) => {
      const mesDesde = desde ?? (await corteAnterior(await resolverCorte(), MESES_ATRAS[agrupacion])).fecha.slice(0, 7);
      const periodo = await resolverPeriodo(agrupacion, mesDesde);
      const [ids, productoID] = await Promise.all([resolverFiltros(f), resolverOpcional("producto", producto)]);

      const r = await rcGet<RespuestaCosechas>("Cosecha/GetCosechas", {
        sp: tipo,
        desde: periodo.id,
        mora: dias_mora,
        agrupacionFecha: agrupacion,
        nMeses: meses,
        incluyeCastigo: incluye_castigo ? 1 : 0,
        oficinaID: ids.oficina,
        asesorID: ids.asesor,
        destinoID: ids.destino,
        origenID: ids.origen,
        productoID,
      });
      const cohortes = r?.cosecha ?? [];
      if (cohortes.length === 0) return `Sin cosechas desde ${mesDesde}.`;

      const cols = puntos(meses);
      const ultimaMadurez = (c: Cosecha) => {
        const disponibles = Object.entries(c.valoresM ?? {})
          .filter(([k]) => observado(c, k) !== undefined && k !== "M0")
          .map(([k, v]) => [Number(k.replace(/\D/g, "")), v] as const)
          .sort((a, b) => a[0] - b[0]);
        const u = disponibles[disponibles.length - 1];
        return u ? `M${u[0]}: ${celda(c, `M${u[0]}`)}` : "—";
      };
      const orden = [...cohortes].sort((a, b) => String(b.fechaDesembolso).localeCompare(String(a.fechaDesembolso)));

      const partes = [
        `## Cosechas ${tipo === "PRE" ? "(prevalencia)" : "(deterioro inicial)"} desde ${mesDesde}, mora > ${dias_mora} días${incluye_castigo ? ", con castigos" : ""}`,
        textoFiltros({ ...f, producto }),
        "Valores: % del saldo de la cohorte en mora a cada madurez (M = meses desde el desembolso). — = la cohorte aún no alcanza esa madurez; ? = dato insuficiente.",
        "",
        tabla(orden, [
          { titulo: "Cohorte", valor: (c) => (normalizarFecha(c.fechaDesembolso) ?? String(c.fechaDesembolso)).slice(0, 7) },
          { titulo: "Colocación", valor: (c) => usd(c.colocacion) },
          ...cols.map((m) => ({ titulo: `M${m}`, valor: (c: Cosecha) => celda(c, `M${m}`) })),
          { titulo: "Última madurez", valor: ultimaMadurez },
        ]),
      ];

      const limites = r?.limites ?? [];
      if (limites.length) {
        partes.push(
          "",
          "### Límites de riesgo",
          tabla(limites, [
            { titulo: "Métrica", valor: (l) => l.nombreMetrica },
            ...cols.map((m) => ({ titulo: `M${m}`, valor: (l: (typeof limites)[number]) => pct(l.valorM?.[`M${m}`]) })),
          ]),
        );
      }
      return partes.join("\n");
    }),
  );
}
