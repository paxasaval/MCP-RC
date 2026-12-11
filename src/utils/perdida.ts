// Recálculos de la pérdida esperada a partir de los datos que expone la API, con las
// mismas fórmulas que sp_pe2 / vwPeParametro (ver docs/metodologias/perdida_esperada.md).
import { fechaDeId } from "../api/resolvers.js";

export interface FilaExploracion {
  fechaCorteID: number;
  calificacion: string;
  saldoCorte: number;
  saldoDefault: number;
  recuperacion: number;
  numObs: number;
  numDefaults: number;
}

export interface ParametroModelo {
  tipo: number;
  calificacion: string;
  saldoCorte: number | null;
  saldoDefault: number | null;
  recuperacion: number | null;
  pd: number | null;
  lgd: number | null;
  tasaPE: number | null;
  tasaP95: number | null;
  tasaP99: number | null;
}

export interface Agregado {
  calificacion: string;
  saldoCorte: number;
  saldoDefault: number;
  recuperacion: number;
  numObs: number;
  numDefaults: number;
  pd: number | null; // fracción
  lgd: number | null; // fracción
  tasaPE: number | null; // fracción
}

/** Meses completos entre dos fechaID (equivalente a DATEDIFF(MONTH, a, b) de SQL Server). */
export function mesesEntre(desdeId: number, hastaId: number): number {
  const a = fechaDeId(desdeId);
  const b = fechaDeId(hastaId);
  return (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + (Number(b.slice(5, 7)) - Number(a.slice(5, 7)));
}

/** PD, LGD y TasaPE por calificación sumando las filas del panel (como sp_pe2 paso 6). */
export function agregarPorCalificacion(filas: FilaExploracion[]): Agregado[] {
  const grupos = new Map<string, Agregado>();
  for (const f of filas) {
    const g = grupos.get(f.calificacion) ?? {
      calificacion: f.calificacion,
      saldoCorte: 0,
      saldoDefault: 0,
      recuperacion: 0,
      numObs: 0,
      numDefaults: 0,
      pd: null,
      lgd: null,
      tasaPE: null,
    };
    g.saldoCorte += f.saldoCorte ?? 0;
    g.saldoDefault += f.saldoDefault ?? 0;
    g.recuperacion += f.recuperacion ?? 0;
    g.numObs += f.numObs ?? 0;
    g.numDefaults += f.numDefaults ?? 0;
    grupos.set(f.calificacion, g);
  }
  return [...grupos.values()]
    .map((g) => ({
      ...g,
      pd: g.saldoCorte ? g.saldoDefault / g.saldoCorte : null,
      lgd: g.saldoDefault ? 1 - g.recuperacion / g.saldoDefault : null,
      tasaPE: g.saldoCorte ? (g.saldoDefault - g.recuperacion) / g.saldoCorte : null,
    }))
    .sort((a, b) => a.calificacion.localeCompare(b.calificacion));
}

export interface MesBacktesting {
  fechaCorteID: number;
  esperada: number;
  observada: number;
  techoP99: number | null;
}

/**
 * Backtesting fuera de muestra: para cada mes T posterior a Hasta presente en el panel
 * (ya maduro), compara la pérdida observada con la que predicen las tasas del modelo.
 */
export function backtesting(filas: FilaExploracion[], parametros: ParametroModelo[], hastaId: number): MesBacktesting[] {
  const tasa = new Map(parametros.map((p) => [p.calificacion, p]));
  const meses = new Map<number, MesBacktesting>();
  for (const f of filas) {
    if (f.fechaCorteID <= hastaId) continue;
    const p = tasa.get(f.calificacion);
    const m = meses.get(f.fechaCorteID) ?? { fechaCorteID: f.fechaCorteID, esperada: 0, observada: 0, techoP99: 0 };
    m.esperada += (f.saldoCorte ?? 0) * (p?.tasaPE ?? 0);
    m.observada += (f.saldoDefault ?? 0) - (f.recuperacion ?? 0);
    m.techoP99 = p?.tasaP99 == null || m.techoP99 === null ? null : m.techoP99 + (f.saldoCorte ?? 0) * p.tasaP99;
    meses.set(f.fechaCorteID, m);
  }
  return [...meses.values()].sort((a, b) => a.fechaCorteID - b.fechaCorteID);
}

/** Percentil (0–1) de una lista de valores, interpolación lineal como quantile tipo 7 de R. */
export function percentil(valores: number[], p: number): number | null {
  if (valores.length === 0) return null;
  const v = [...valores].sort((a, b) => a - b);
  const h = (v.length - 1) * p;
  const lo = Math.floor(h);
  return v[lo] + (h - lo) * ((v[Math.min(lo + 1, v.length - 1)] ?? v[lo]) - v[lo]);
}
