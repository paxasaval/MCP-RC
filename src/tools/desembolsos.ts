import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { RcError, rcGet } from "../api/rcClient.js";
import { corteAnterior, idDeFecha, resolverCorte, resolverOpcional } from "../api/resolvers.js";
import { manejar, num, tabla, usd } from "../utils/formato.js";
import { filtros, resolverFiltros, textoFiltros } from "./comunes.js";

interface Fila {
  periodoLabel: string;
  periodoID: number;
  montoDesembolsado: number;
  numeroOperaciones: number;
  ticketPromedio?: number;
  oficina?: string;
  asesor?: string;
}

const mesValido = (m: string) => {
  if (!/^\d{4}-\d{2}$/.test(m)) throw new RcError(`Fecha "${m}" no válida. Usa el formato YYYY-MM.`);
  return m;
};
/** Primer y último día del mes como fechaID. */
const inicioMes = (m: string) => idDeFecha(`${m}-01`);
const finMes = (m: string) => {
  const [a, mm] = m.split("-").map(Number);
  return idDeFecha(new Date(Date.UTC(a, mm, 0)).toISOString());
};

export function register(server: McpServer) {
  server.registerTool(
    "rc_desembolsos",
    {
      title: "Desembolsos (colocación)",
      description:
        "Monto desembolsado (USD), número de operaciones y ticket promedio en un rango de meses. 'por' = total da la serie por " +
        "periodo (día, semana, mes o año); 'oficina' u 'oficial' dan el ranking del rango agrupado por oficina o por " +
        "oficial/asesor de crédito. Úsala para 'desembolsos del trimestre por oficial' o '¿cuánto colocamos este año?'.",
      inputSchema: {
        desde: z.string().optional().describe('Primer mes "YYYY-MM" (por defecto 11 meses antes del último corte).'),
        hasta: z.string().optional().describe('Último mes "YYYY-MM" (por defecto el mes del último corte).'),
        por: z.enum(["total", "oficina", "oficial"]).default("total").describe("Serie total o ranking por oficina u oficial."),
        agrupacion: z.enum(["D", "S", "M", "A"]).default("M").describe("Solo para la serie total: D día, S semana, M mes, A año."),
        producto: z.string().optional().describe("Producto para filtrar."),
        tipo_credito: z.string().optional().describe("Tipo de crédito para filtrar."),
        canal: z.string().optional().describe("Canal de originación (p. ej. 'Agencia')."),
        top: z.number().int().min(1).max(50).default(25).describe("Máximo de filas del ranking."),
        ...filtros,
      },
    },
    manejar(async ({ desde, hasta, por, agrupacion, producto, tipo_credito, canal, top, ...f }) => {
      const ultimo = await resolverCorte();
      const mHasta = mesValido(hasta ?? ultimo.fecha.slice(0, 7));
      const mDesde = mesValido(desde ?? (await corteAnterior(ultimo, 11)).fecha.slice(0, 7));
      if (mDesde > mHasta) throw new RcError("La fecha 'desde' debe ser anterior a 'hasta'.");
      const [ids, productoID, tipoCreditoID] = await Promise.all([
        resolverFiltros(f),
        resolverOpcional("producto", producto),
        resolverOpcional("tipo_credito", tipo_credito),
      ]);
      const params = {
        fechaInicio: inicioMes(mDesde),
        fechaFin: finMes(mHasta),
        agrupacion: por === "total" ? agrupacion : "A",
        oficinaID: ids.oficina,
        asesorID: ids.asesor,
        destinoContableID: ids.destino,
        origenID: ids.origen,
        productoID,
        tipoCreditoID,
        canal,
      };
      const endpoint = { total: "Desembolso/GetSerie", oficina: "Desembolso/GetPorOficina", oficial: "Desembolso/GetPorOficial" }[por];
      const filas = (await rcGet<Fila[]>(endpoint, params)) ?? [];
      const cabecera = [
        `## Desembolsos ${mDesde} → ${mHasta}`,
        textoFiltros({ ...f, producto, tipo_credito, canal }),
      ];
      if (filas.length === 0) return [...cabecera, "", "No hubo desembolsos en ese rango."].join("\n");

      const totalMonto = filas.reduce((s, r) => s + r.montoDesembolsado, 0);
      const totalOps = filas.reduce((s, r) => s + r.numeroOperaciones, 0);
      cabecera.push(`Total: ${usd(totalMonto)} en ${num(totalOps)} operaciones (ticket promedio ${usd(totalOps ? totalMonto / totalOps : null)}).`, "");

      if (por === "total") {
        return [
          ...cabecera,
          tabla(filas, [
            { titulo: "Periodo", valor: (r) => r.periodoLabel },
            { titulo: "Monto", valor: (r) => usd(r.montoDesembolsado) },
            { titulo: "Operaciones", valor: (r) => num(r.numeroOperaciones) },
            { titulo: "Ticket promedio", valor: (r) => usd(r.ticketPromedio) },
          ]),
        ].join("\n");
      }

      // Ranking: se suman los periodos del rango por oficina u oficial.
      const grupos = new Map<string, { nombre: string; oficina?: string; monto: number; ops: number }>();
      for (const r of filas) {
        const nombre = (por === "oficina" ? r.oficina : r.asesor) ?? "(sin asignar)";
        const clave = por === "oficial" ? `${nombre}|${r.oficina}` : nombre;
        const g = grupos.get(clave) ?? { nombre, oficina: r.oficina, monto: 0, ops: 0 };
        g.monto += r.montoDesembolsado;
        g.ops += r.numeroOperaciones;
        grupos.set(clave, g);
      }
      const ranking = [...grupos.values()].sort((a, b) => b.monto - a.monto);
      const columnas = [
        { titulo: por === "oficina" ? "Oficina" : "Oficial", valor: (g: (typeof ranking)[number]) => g.nombre },
        ...(por === "oficial" ? [{ titulo: "Oficina", valor: (g: (typeof ranking)[number]) => g.oficina ?? "—" }] : []),
        { titulo: "Monto", valor: (g: (typeof ranking)[number]) => usd(g.monto) },
        { titulo: "% del total", valor: (g: (typeof ranking)[number]) => `${((100 * g.monto) / totalMonto).toFixed(2)}%` },
        { titulo: "Operaciones", valor: (g: (typeof ranking)[number]) => num(g.ops) },
        { titulo: "Ticket promedio", valor: (g: (typeof ranking)[number]) => usd(g.ops ? g.monto / g.ops : null) },
      ];
      return [...cabecera, tabla(ranking, columnas, top)].join("\n");
    }),
  );
}
