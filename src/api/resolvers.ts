// Traduce lo que entiende una persona (fechas "YYYY-MM", nombres de oficina…)
// a los IDs internos que espera la API. Los catálogos se guardan en caché.
import { RcError, rcGet } from "./rcClient.js";

// ---------- Caché en memoria ----------

const TTL_MS = 10 * 60_000;
const cache = new Map<string, { expira: number; valor: Promise<unknown> }>();

function enCache<T>(clave: string, cargar: () => Promise<T>): Promise<T> {
  const hit = cache.get(clave);
  if (hit && hit.expira > Date.now()) return hit.valor as Promise<T>;
  const valor = cargar();
  cache.set(clave, { expira: Date.now() + TTL_MS, valor });
  // Si falla, no dejamos el error cacheado.
  valor.catch(() => cache.delete(clave));
  return valor;
}

// ---------- Fechas ----------
// En RC una fecha se guarda como entero: días transcurridos desde 1950-01-01
// (funciones dbo.fn_fecha / dbo.fn_fechaid de la BD).

const BASE = Date.UTC(1950, 0, 1);
const DIA_MS = 86_400_000;

export const fechaDeId = (id: number): string => new Date(BASE + id * DIA_MS).toISOString().slice(0, 10);
export const idDeFecha = (iso: string): number => Math.round((Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) - BASE) / DIA_MS);
export const mesDeId = (id: number): string => fechaDeId(id).slice(0, 7);

/**
 * Convierte las fechas que devuelve la API a "YYYY-MM-DD". La API usa ISO o
 * "MM/dd/yyyy HH:mm:ss" (p. ej. "08/31/2026 00:00:00"); si el primer número
 * pasa de 12 se interpreta como dd/MM.
 */
export function normalizarFecha(valor: unknown): string | undefined {
  if (typeof valor !== "string") return undefined;
  const iso = valor.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const m = valor.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!m) return undefined;
  let [mes, dia] = [Number(m[1]), Number(m[2])];
  if (mes > 12) [mes, dia] = [dia, mes];
  return `${m[3]}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

export interface Corte {
  id: number;
  fecha: string; // YYYY-MM-DD
}

/** Cortes de cartera cargados en RC, del más antiguo al más reciente. */
export function cortes(): Promise<Corte[]> {
  return enCache("cortes", async () => {
    const filas = (await rcGet<{ fechaCorteID: number }[]>("HistoricoCartera/GetFechaCorte")) ?? [];
    return filas
      .map((f) => ({ id: f.fechaCorteID, fecha: fechaDeId(f.fechaCorteID) }))
      .sort((a, b) => a.id - b.id);
  });
}

export const descripcionPeriodo =
  'Mes de corte en formato "YYYY-MM" (p. ej. "2025-09"). Si se omite, se usa el último corte cargado.';

/** "YYYY-MM" (o "YYYY-MM-DD") → corte cargado de ese mes. Sin valor → último corte. */
export async function resolverCorte(periodo?: string): Promise<Corte> {
  const lista = await cortes();
  if (lista.length === 0) throw new RcError("RC no tiene cortes de cartera cargados.");
  if (!periodo || /^(ultimo|último|actual)$/i.test(periodo.trim())) return lista[lista.length - 1];

  const mes = periodo.trim().slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(mes)) throw new RcError(`Fecha "${periodo}" no válida. Usa el formato YYYY-MM.`);
  const delMes = lista.filter((c) => c.fecha.startsWith(mes));
  if (delMes.length === 0) {
    throw new RcError(
      `Sin datos para ${mes}: no hay corte cargado. Cortes disponibles de ${mesDeId(lista[0].id)} a ${mesDeId(lista[lista.length - 1].id)}.`,
    );
  }
  return delMes[delMes.length - 1];
}

/** Corte cargado `meses` meses antes de `corte` (o el más antiguo disponible). */
export async function corteAnterior(corte: Corte, meses: number): Promise<Corte> {
  const lista = await cortes();
  const [a, m] = corte.fecha.split("-").map(Number);
  const total = a * 12 + (m - 1) - meses;
  const objetivo = `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
  const delMes = lista.filter((c) => c.fecha.startsWith(objetivo));
  return delMes.length ? delMes[delMes.length - 1] : lista[0];
}

// ---------- Cortes contables B11 (cuadre y resultado del ejercicio) ----------

/** Cortes con balance B11 cargado, del más antiguo al más reciente. */
export function cortesB11(): Promise<Corte[]> {
  return enCache("cortesB11", async () => {
    const filas = (await rcGet<{ fechaCorteID: number }[]>("ResultadoEjercicio/GetFechasB11")) ?? [];
    return filas
      .map((f) => ({ id: f.fechaCorteID, fecha: fechaDeId(f.fechaCorteID) }))
      .sort((a, b) => a.id - b.id);
  });
}

/** "YYYY-MM" → corte B11 de ese mes. Sin valor → el último B11 cargado. */
export async function resolverCorteB11(periodo?: string): Promise<Corte> {
  const lista = await cortesB11();
  if (lista.length === 0) throw new RcError("RC no tiene balances B11 cargados.");
  if (!periodo) return lista[lista.length - 1];
  const mes = periodo.trim().slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(mes)) throw new RcError(`Fecha "${periodo}" no válida. Usa el formato YYYY-MM.`);
  const delMes = lista.filter((c) => c.fecha.startsWith(mes));
  if (delMes.length === 0) {
    throw new RcError(
      `Sin datos para ${mes}: no hay balance B11 cargado. B11 disponibles de ${mesDeId(lista[0].id)} a ${mesDeId(lista[lista.length - 1].id)}.`,
    );
  }
  return delMes[delMes.length - 1];
}

// ---------- Periodos agrupados (trimestre, semestre, año) ----------

export type Agrupacion = "M" | "TR" | "SM" | "AN";

export interface Periodo {
  id: number;
  fin: string; // YYYY-MM-DD
  etiqueta: string;
}

const PERIODOS: Record<Exclude<Agrupacion, "M">, { endpoint: string; id: string; fin: string; etiqueta: string }> = {
  TR: { endpoint: "HistoricoCartera/GetFechaPorTriemestre", id: "fechaCorteTrimestralID", fin: "fechaFinTrimestre", etiqueta: "trimestre" },
  SM: { endpoint: "HistoricoCartera/GetFechaPorSemestre", id: "fechaCorteSemestreID", fin: "fechaFinSemestre", etiqueta: "semestre" },
  AN: { endpoint: "HistoricoCartera/GetFechaPorAnio", id: "fechaCorteAnioID", fin: "fechaFinAnio", etiqueta: "anio" },
};

export function periodos(agrupacion: Agrupacion): Promise<Periodo[]> {
  if (agrupacion === "M") {
    return cortes().then((l) => l.map((c) => ({ id: c.id, fin: c.fecha, etiqueta: c.fecha.slice(0, 7) })));
  }
  const def = PERIODOS[agrupacion];
  return enCache(`periodos:${agrupacion}`, async () => {
    const filas = (await rcGet<Record<string, unknown>[]>(def.endpoint)) ?? [];
    return filas
      .map((f) => {
        const id = Number(f[def.id]);
        return { id, fin: normalizarFecha(f[def.fin]) ?? fechaDeId(id), etiqueta: String(f[def.etiqueta] ?? "") };
      })
      .sort((a, b) => a.fin.localeCompare(b.fin));
  });
}

/** Periodo (de la agrupación indicada) que contiene el mes "YYYY-MM". */
export async function resolverPeriodo(agrupacion: Agrupacion, mes: string): Promise<Periodo> {
  if (!/^\d{4}-\d{2}$/.test(mes)) throw new RcError(`Fecha "${mes}" no válida. Usa el formato YYYY-MM.`);
  const lista = await periodos(agrupacion);
  const p = lista.find((x) => x.fin.slice(0, 7) >= mes);
  if (!p) throw new RcError(`Sin datos para ${mes}: no hay periodos cargados desde esa fecha.`);
  return p;
}

// ---------- Catálogos (nombre → ID) ----------

export type TipoCatalogo =
  | "oficina"
  | "producto"
  | "destino_contable"
  | "origen"
  | "asesor"
  | "calificacion"
  | "canal"
  | "tipo_credito";

interface DefCatalogo {
  endpoint: string;
  id: string;
  nombre: (f: Record<string, unknown>) => string;
}

export const CATALOGOS: Record<TipoCatalogo, DefCatalogo> = {
  oficina: { endpoint: "Oficina/GetAllOficinas", id: "oficinaID", nombre: (f) => String(f.nombre) },
  producto: { endpoint: "Producto/GetAllProductos", id: "productoID", nombre: (f) => String(f.nombre) },
  destino_contable: { endpoint: "DestinoContable/GetAllDestinosContables", id: "destinoContableID", nombre: (f) => String(f.nombre) },
  origen: { endpoint: "Origen/GetOrigenAll", id: "estadoOperacionID", nombre: (f) => String(f.descripcion) },
  asesor: { endpoint: "Asesor/GetAsesorAll", id: "asesorID", nombre: (f) => String(f.nombre) },
  calificacion: { endpoint: "CatCalificacion/GetAllCalificaciones", id: "calificacionID", nombre: (f) => String(f.codigoSEPS) },
  canal: { endpoint: "Canal/GetAllCanales", id: "canal", nombre: (f) => String(f.canal) },
  tipo_credito: { endpoint: "TipoCredito/GetTipoCreditoAll", id: "tipoCreditoID", nombre: (f) => String(f.descripcion) },
};

export interface ItemCatalogo {
  id: number | string;
  nombre: string;
  fila: Record<string, unknown>;
}

export function catalogo(tipo: TipoCatalogo): Promise<ItemCatalogo[]> {
  const def = CATALOGOS[tipo];
  return enCache(`cat:${tipo}`, async () => {
    const filas = (await rcGet<Record<string, unknown>[]>(def.endpoint)) ?? [];
    return filas.map((f) => ({ id: f[def.id] as number | string, nombre: def.nombre(f).trim(), fila: f }));
  });
}

const normalizar = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Nombre legible → ID. Acepta coincidencia exacta o parcial si es única. */
export async function resolverNombre(tipo: TipoCatalogo, nombre: string): Promise<number | string> {
  const lista = await catalogo(tipo);
  const buscado = normalizar(nombre);
  const exactos = lista.filter((i) => normalizar(i.nombre) === buscado);
  if (exactos.length >= 1) return exactos[0].id;
  const parciales = lista.filter((i) => normalizar(i.nombre).includes(buscado));
  if (parciales.length === 1) return parciales[0].id;
  if (parciales.length > 1) {
    const opciones = parciales.slice(0, 10).map((i) => `"${i.nombre}"`).join(", ");
    throw new RcError(`"${nombre}" es ambiguo en ${tipo}. Coincide con: ${opciones}${parciales.length > 10 ? "…" : ""}.`);
  }
  throw new RcError(`No existe ${tipo} "${nombre}". Consulta los valores válidos con rc_catalogos.`);
}

/** Resuelve un nombre opcional; devuelve undefined si no se indicó. */
export async function resolverOpcional(tipo: TipoCatalogo, nombre?: string): Promise<number | string | undefined> {
  return nombre ? resolverNombre(tipo, nombre) : undefined;
}
