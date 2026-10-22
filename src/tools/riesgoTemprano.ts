import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { RcError, rcGet } from "../api/rcClient.js";
import { corteAnterior, cortes, resolverCorte, type Corte } from "../api/resolvers.js";
import { manejar, num, pct, pp, tabla, usd } from "../utils/formato.js";
import { filtros, resolverFiltros, textoFiltros } from "./comunes.js";

interface Punto {
  antiguedad: number;
  cosecha: number | null;
}
interface Resumen {
  metrica: string;
  totalUsuarios: number;
  clientes: number;
  noClientes: number;
  bancarizado: number;
  noBancarizado: number;
}

// Segmentos por tipo de cliente que usa la vista de riesgo temprano del frontend.
const SEGMENTOS = [
  { nombre: "Total", campo: "totalUsuarios" },
  { nombre: "Clientes", tipoClienteID: 1, campo: "clientes" },
  { nombre: "No clientes", tipoClienteID: 2, campo: "noClientes" },
  { nombre: "No clientes bancarizados", tipoClienteID: 2, tipoBancarizadoID: 1, campo: "bancarizado" },
  { nombre: "No clientes no bancarizados", tipoClienteID: 2, tipoBancarizadoID: 2, campo: "noBancarizado" },
] as const;

// Endpoints pesados: el frontend les da hasta 20 minutos.
const TIMEOUT_MS = 20 * 60_000;

async function cortesEntre(desde: string, hasta: string): Promise<Corte[]> {
  const lista = (await cortes()).filter((c) => c.fecha.slice(0, 7) >= desde && c.fecha.slice(0, 7) <= hasta);
  if (lista.length === 0) throw new RcError(`No hay cortes cargados entre ${desde} y ${hasta}.`);
  return lista;
}

/** Última antigüedad con dato en ambas curvas, y la brecha análisis − apetito (pp). */
function comparar(apetito: Punto[], analisis: Punto[]) {
  const a = new Map(apetito.map((p) => [p.antiguedad, p.cosecha]));
  const comunes = analisis
    .filter((p) => p.cosecha !== null && a.get(p.antiguedad) !== null && a.get(p.antiguedad) !== undefined)
    .sort((x, y) => y.antiguedad - x.antiguedad);
  const u = comunes[0];
  if (!u) return undefined;
  const ap = a.get(u.antiguedad) as number;
  return { antiguedad: u.antiguedad, apetito: ap, analisis: u.cosecha as number, brecha: (u.cosecha as number) - ap };
}

export function register(server: McpServer) {
  server.registerTool(
    "rc_riesgo_temprano",
    {
      title: "Alertas de riesgo temprano",
      description:
        "Compara la mora temprana de las cosechas recientes ('análisis') contra la de cosechas de referencia ya maduras " +
        "('apetito') a la misma antigüedad (meses desde el desembolso). Si la mora del análisis supera al apetito hay alerta. " +
        "Con por_tipo_cliente=true separa clientes, no clientes, bancarizados y no bancarizados, e incluye operaciones y " +
        "colocación por segmento. Úsala para 'alertas de riesgo temprano' o '¿las colocaciones nuevas se deterioran más rápido?'. " +
        "Es una consulta pesada: puede tardar varios minutos.",
      inputSchema: {
        analisis_desde: z.string().optional().describe('Primera cohorte del análisis "YYYY-MM" (por defecto 5 meses antes del último corte).'),
        analisis_hasta: z.string().optional().describe('Última cohorte del análisis "YYYY-MM" (por defecto el último corte).'),
        apetito_desde: z.string().optional().describe('Primera cohorte del apetito "YYYY-MM" (por defecto 24 meses antes del último corte).'),
        apetito_hasta: z.string().optional().describe('Última cohorte del apetito "YYYY-MM" (por defecto 13 meses antes del último corte).'),
        meses: z.number().int().min(1).max(36).default(12).describe("Antigüedad máxima a comparar, en meses."),
        por_tipo_cliente: z.boolean().default(false).describe("Separar por tipo de cliente (más lento: 5 consultas)."),
        ...filtros,
      },
    },
    manejar(async ({ analisis_desde, analisis_hasta, apetito_desde, apetito_hasta, meses, por_tipo_cliente, ...f }) => {
      const ultimo = await resolverCorte();
      const mes = async (n: number) => (await corteAnterior(ultimo, n)).fecha.slice(0, 7);
      const analisis = await cortesEntre(analisis_desde ?? (await mes(5)), analisis_hasta ?? ultimo.fecha.slice(0, 7));
      const apetito = await cortesEntre(apetito_desde ?? (await mes(24)), apetito_hasta ?? (await mes(13)));
      const ids = await resolverFiltros(f);
      const base = {
        opcion: "M",
        numMeses: meses,
        oficinaID: ids.oficina,
        asesorID: ids.asesor,
        destinoContableID: ids.destino,
        origenID: ids.origen,
      };
      const curva = (periodos: Corte[], extra: Record<string, number | undefined> = {}) =>
        rcGet<Punto[]>("RiesgoTemprano/GetCosechaAgrupada", { ...base, ...extra, fechaAnalisisID: periodos.map((p) => p.id).join(",") }, TIMEOUT_MS);

      const segmentos = por_tipo_cliente ? SEGMENTOS : SEGMENTOS.slice(0, 1);
      const [curvaApetito, resumen, ...curvas] = await Promise.all([
        curva(apetito),
        por_tipo_cliente
          ? rcGet<Resumen[]>("RiesgoTemprano/GetSummaryCosechaAgrupada", { ...base, fechaAnalisisID: analisis.map((p) => p.id).join(",") }, TIMEOUT_MS)
          : Promise.resolve(null),
        ...segmentos.map((s) =>
          curva(analisis, { tipoClienteID: "tipoClienteID" in s ? s.tipoClienteID : undefined, tipoBancarizadoID: "tipoBancarizadoID" in s ? s.tipoBancarizadoID : undefined }),
        ),
      ]);
      const ap = curvaApetito ?? [];
      if (ap.length === 0) return "Sin datos de cosechas para el periodo de apetito.";

      const comparaciones = segmentos.map((s, i) => ({ s, c: comparar(ap, curvas[i] ?? []) }));
      const alertas = comparaciones.filter((x) => x.c && x.c.brecha > 0);
      const rango = (l: Corte[]) => `${l[0].fecha.slice(0, 7)} → ${l[l.length - 1].fecha.slice(0, 7)}`;
      const partes = [
        `## Riesgo temprano: análisis ${rango(analisis)} contra apetito ${rango(apetito)}`,
        textoFiltros(f),
        alertas.length
          ? `**${alertas.length} segmento(s) en alerta:** ${alertas.map((x) => `${x.s.nombre} (${pp(x.c!.brecha)})`).join(", ")}.`
          : "Sin alertas: la mora de las cosechas analizadas no supera al apetito a la misma antigüedad.",
        "",
        tabla(comparaciones, [
          { titulo: "Segmento", valor: (x) => x.s.nombre },
          { titulo: "Antigüedad", valor: (x) => (x.c ? `M${x.c.antiguedad}` : "—") },
          { titulo: "Mora apetito", valor: (x) => pct(x.c?.apetito) },
          { titulo: "Mora análisis", valor: (x) => pct(x.c?.analisis) },
          { titulo: "Brecha", valor: (x) => pp(x.c?.brecha) },
          { titulo: "Estado", valor: (x) => (!x.c ? "Sin datos comparables" : x.c.brecha > 0 ? "⚠ Alerta" : "OK") },
        ]),
      ];

      // Curva del total, alineada por antigüedad.
      const total = new Map((curvas[0] ?? []).map((p) => [p.antiguedad, p.cosecha]));
      const antig = [...new Set([...ap.map((p) => p.antiguedad), ...total.keys()])].sort((a, b) => a - b);
      const apMap = new Map(ap.map((p) => [p.antiguedad, p.cosecha]));
      partes.push(
        "",
        "### Curva del total (% de mora por antigüedad)",
        tabla(antig, [
          { titulo: "Antigüedad", valor: (k) => `M${k}` },
          { titulo: "Apetito", valor: (k) => pct(apMap.get(k)) },
          { titulo: "Análisis", valor: (k) => pct(total.get(k)) },
        ]),
      );

      if (resumen?.length) {
        const fmt = (m: string, v: number) => (/porcentaje/i.test(m) ? pct(v) : /saldo|cartera/i.test(m) ? usd(v) : num(v));
        partes.push(
          "",
          "### Composición de las cosechas analizadas",
          tabla(resumen, [
            { titulo: "Métrica", valor: (r) => r.metrica },
            ...SEGMENTOS.map((s) => ({ titulo: s.nombre, valor: (r: Resumen) => fmt(r.metrica, r[s.campo]) })),
          ]),
        );
      }
      return partes.join("\n");
    }),
  );
}
