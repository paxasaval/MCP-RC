// Parámetros que comparten varias herramientas.
import { z } from "zod";
import { RcError } from "../api/rcClient.js";
import { corteAnterior, descripcionPeriodo, resolverCorte, resolverOpcional } from "../api/resolvers.js";

export const periodo = z.string().optional().describe(descripcionPeriodo);

export const diasMora = z
  .number()
  .int()
  .min(0)
  .max(999)
  .default(30)
  .describe("Días de atraso a partir de los cuales una operación se considera en mora. Por defecto 30 (usuales: 15, 30, 60, 90).");

/** Filtros por nombre legible; se resuelven a IDs con los catálogos. */
export const filtros = {
  oficina: z.string().optional().describe("Nombre de la oficina para filtrar (ver rc_catalogos tipo=oficina)."),
  asesor: z.string().optional().describe("Nombre del asesor/oficial de crédito para filtrar."),
  destino_contable: z.string().optional().describe("Destino contable / segmento de crédito (p. ej. Microcrédito, Consumo)."),
  origen: z.string().optional().describe("Origen de la operación (p. ej. original, renovada, reestructurada; ver rc_catalogos tipo=origen)."),
};

export interface FiltrosEntrada {
  oficina?: string;
  asesor?: string;
  destino_contable?: string;
  origen?: string;
}

export async function resolverFiltros(f: FiltrosEntrada) {
  const [oficina, asesor, destino, origen] = await Promise.all([
    resolverOpcional("oficina", f.oficina),
    resolverOpcional("asesor", f.asesor),
    resolverOpcional("destino_contable", f.destino_contable),
    resolverOpcional("origen", f.origen),
  ]);
  return { oficina, asesor, destino, origen };
}

/** Ventanas del modelo de pérdida esperada. La API las nombra CA/12/PA o 11/12/13. */
export const VENTANAS = { CA: { tipo: 11, nombre: "ventana corta" }, "12": { tipo: 12, nombre: "12 meses" }, PA: { tipo: 13, nombre: "ventana larga" } } as const;
export type Ventana = keyof typeof VENTANAS;

export const ventana = z
  .enum(["CA", "12", "PA"])
  .default("12")
  .describe("Ventana del modelo de pérdida esperada: CA = corta (3–9 meses), 12 = 12 meses, PA = larga (18–36 meses).");

/** Rango de cortes "desde"/"hasta" (YYYY-MM); por defecto los últimos `meses` meses. */
export async function resolverRango(desde: string | undefined, hasta: string | undefined, meses = 12) {
  const fin = await resolverCorte(hasta);
  const inicio = desde ? await resolverCorte(desde) : await corteAnterior(fin, meses);
  if (inicio.id > fin.id) throw new RcError("La fecha 'desde' debe ser anterior a 'hasta'.");
  return { inicio, fin };
}

/** Texto "Filtros: oficina=X, …" para dejar claro qué se consultó. */
export function textoFiltros(f: Record<string, string | undefined>): string {
  const partes = Object.entries(f)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${v}`);
  return partes.length ? `Filtros: ${partes.join(", ")}.` : "Sin filtros (toda la cartera).";
}
