// Formato de respuestas: tablas markdown compactas, montos y porcentajes.
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { RcError } from "../api/rcClient.js";

export const MAX_FILAS = 50;

const nf = (dec: number) => new Intl.NumberFormat("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec });
const n0 = nf(0);
const n2 = nf(2);

const vacio = (v: unknown) => v === null || v === undefined || (typeof v === "number" && Number.isNaN(v));

/** Monto en USD sin decimales: "$1,234,567". */
export const usd = (v: unknown) => (vacio(v) ? "—" : `${Number(v) < 0 ? "-" : ""}$${n0.format(Math.abs(Number(v)))}`);
/** Valor que ya viene en porcentaje (3.6 → "3.60%"). */
export const pct = (v: unknown) => (vacio(v) ? "—" : `${n2.format(Number(v))}%`);
/** Puntos porcentuales con signo (+0.35 pp). */
export const pp = (v: unknown) => (vacio(v) ? "—" : `${Number(v) >= 0 ? "+" : ""}${n2.format(Number(v))} pp`);
/** Entero con separador de miles. */
export const num = (v: unknown) => (vacio(v) ? "—" : n0.format(Number(v)));

export interface Columna<T> {
  titulo: string;
  valor: (fila: T) => string;
}

/** Tabla markdown recortada a `max` filas, indicando cuántas se omitieron. */
export function tabla<T>(filas: T[], columnas: Columna<T>[], max = MAX_FILAS): string {
  if (filas.length === 0) return "_Sin filas._";
  const limpiar = (s: string) => s.replace(/\|/g, "/").replace(/\n/g, " ");
  const visibles = filas.slice(0, max);
  const lineas = [
    `| ${columnas.map((c) => c.titulo).join(" | ")} |`,
    `|${columnas.map(() => "---").join("|")}|`,
    ...visibles.map((f) => `| ${columnas.map((c) => limpiar(c.valor(f))).join(" | ")} |`),
  ];
  if (filas.length > max) lineas.push(`\n_Se omitieron ${filas.length - max} filas (mostrando ${max} de ${filas.length})._`);
  return lineas.join("\n");
}

/** Bloque de trazabilidad al pie de una respuesta: de dónde sale y cómo auditarla. */
export const trazabilidad = (lineas: string[]) => `\n---\n**Trazabilidad:** ${lineas.join(" ")}`;

export const ok = (texto: string): CallToolResult => ({ content: [{ type: "text", text: texto }] });

/**
 * Envuelve la lógica de una herramienta: cualquier error se devuelve como
 * mensaje legible con isError: true, sin tumbar el proceso.
 */
export function manejar<A>(fn: (args: A) => Promise<string>) {
  return async (args: A): Promise<CallToolResult> => {
    try {
      return ok(await fn(args));
    } catch (e) {
      const mensaje = e instanceof RcError ? e.message : "Error inesperado en el servidor MCP de RC.";
      if (!(e instanceof RcError)) console.error("[rc] error inesperado:", e);
      return { content: [{ type: "text", text: mensaje }], isError: true };
    }
  };
}
