import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { RcError, rcGet } from "../api/rcClient.js";
import { idDeFecha, resolverCorte, resolverOpcional } from "../api/resolvers.js";
import { manejar, pct, tabla, usd } from "../utils/formato.js";
import { diasMora, filtros, resolverFiltros, textoFiltros } from "./comunes.js";

type Fila = Record<string, unknown> & {
  colocacion: number;
  totalP: number;
  caida30: number;
  caida30P: number;
  perdida30: number;
  caida30N: number;
  caida30NP: number;
  perdida30N: number;
};

const PERFILES = {
  genero: { endpoint: "Cosecha/GetGenero", campo: "genero" },
  edad: { endpoint: "Cosecha/GetEdad", campo: "rangoEdad" },
  nivel_estudios: { endpoint: "Cosecha/GetNivelEstudios", campo: "nivelEstudios" },
  actividad_economica: { endpoint: "Cosecha/GetActividadEconomica", campo: "actividadEconomica" },
  oficina: { endpoint: "Cosecha/GetOficinaConsecha", campo: "oficina" },
  destino_contable: { endpoint: "Cosecha/GetDestinoContableCosecha", campo: "destinoContable" },
} as const;

/** Meses entre la cohorte (YYYY-MM) y el corte. */
const mesesEntre = (cohorte: string, corte: string) => {
  const [a1, m1] = cohorte.split("-").map(Number);
  const [a2, m2] = corte.split("-").map(Number);
  return (a2 - a1) * 12 + (m2 - m1);
};

export function register(server: McpServer) {
  server.registerTool(
    "rc_perfil_cosecha",
    {
      title: "Perfil del socio en una cosecha",
      description:
        "Dentro de una cohorte de desembolso (mes), reparte la colocación y la mora por perfil: género, edad, nivel de estudios, " +
        "actividad económica, oficina o destino contable. Por segmento devuelve colocación (USD) y su participación (%), saldo " +
        "en mora (USD), % de la mora de la cohorte y mora del propio segmento (%) a la madurez pedida y a la última alcanzada. " +
        "Úsala para '¿qué perfil de socio cae más en mora en la cosecha de marzo 2025?'. Para la matriz de cosechas usa rc_cosechas.",
      inputSchema: {
        perfil: z
          .enum(["genero", "edad", "nivel_estudios", "actividad_economica", "oficina", "destino_contable"])
          .describe("Perfil por el que repartir la cohorte."),
        cohorte: z.string().describe('Mes de desembolso de la cohorte, "YYYY-MM".'),
        madurez: z
          .number()
          .int()
          .min(1)
          .max(60)
          .optional()
          .describe("Madurez a analizar en meses desde el desembolso (por defecto, la última alcanzada, máximo 12)."),
        tipo: z.enum(["PRE", "IPP"]).default("PRE").describe("PRE = prevalencia (vista general), IPP = deterioro inicial."),
        dias_mora: diasMora,
        producto: z.string().optional().describe("Producto para filtrar."),
        ...filtros,
      },
    },
    manejar(async ({ perfil, cohorte, madurez, tipo, dias_mora, producto, ...f }) => {
      if (!/^\d{4}-\d{2}$/.test(cohorte)) throw new RcError(`Cohorte "${cohorte}" no válida. Usa el formato YYYY-MM.`);
      const ultimo = await resolverCorte();
      const alcanzada = mesesEntre(cohorte, ultimo.fecha.slice(0, 7));
      if (alcanzada < 1) throw new RcError(`La cohorte ${cohorte} aún no tiene ningún mes de madurez (último corte ${ultimo.fecha}).`);
      const m = Math.min(madurez ?? Math.min(alcanzada, 12), alcanzada);
      const mFinal = Math.min(alcanzada, Math.max(m, 12));
      const [a, mm] = cohorte.split("-").map(Number);
      const fechaID = idDeFecha(new Date(Date.UTC(a, mm, 0)).toISOString());
      const [ids, productoID] = await Promise.all([resolverFiltros(f), resolverOpcional("producto", producto)]);

      const def = PERFILES[perfil];
      const filas =
        (await rcGet<Fila[]>(def.endpoint, {
          sp: tipo,
          diasMora: dias_mora,
          fechaID,
          madurez: m,
          maduresFinal: mFinal, // el backend lo escribe así
          oficinaID: ids.oficina,
          asesorID: ids.asesor,
          destinoContableID: ids.destino,
          origenID: ids.origen,
          productoID,
        })) ?? [];
      if (filas.length === 0) return `Sin datos de la cohorte ${cohorte} por ${perfil}.`;
      const orden = [...filas].sort((x, y) => y.colocacion - x.colocacion);
      const totalColocado = filas.reduce((s, r) => s + r.colocacion, 0);

      return [
        `## Cohorte ${cohorte} por ${perfil} (umbral de mora ${dias_mora} días, ${tipo === "PRE" ? "prevalencia" : "deterioro inicial"})`,
        textoFiltros({ ...f, producto }),
        `Colocación total ${usd(totalColocado)}. Madurez analizada M${m}${mFinal !== m ? ` y M${mFinal}` : ""}. "Mora del segmento" = saldo en mora / colocación del segmento.`,
        "",
        tabla(orden, [
          { titulo: perfil, valor: (r) => String(r[def.campo] ?? "—") },
          { titulo: "Colocación", valor: (r) => usd(r.colocacion) },
          { titulo: "% particip.", valor: (r) => pct(r.totalP) },
          { titulo: `Saldo mora M${m}`, valor: (r) => usd(r.caida30) },
          { titulo: `% de la mora M${m}`, valor: (r) => pct(r.caida30P) },
          { titulo: `Mora segmento M${m}`, valor: (r) => pct(r.perdida30) },
          ...(mFinal !== m
            ? [
                { titulo: `Saldo mora M${mFinal}`, valor: (r: Fila) => usd(r.caida30N) },
                { titulo: `Mora segmento M${mFinal}`, valor: (r: Fila) => pct(r.perdida30N) },
              ]
            : []),
        ]),
      ].join("\n");
    }),
  );
}
