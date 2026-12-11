import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { RcError, rcGet } from "../api/rcClient.js";
import { fechaDeId, mesDeId, normalizarFecha, resolverCorte } from "../api/resolvers.js";
import { manejar, num, pct, pp, tabla, usd } from "../utils/formato.js";
import {
  agregarPorCalificacion,
  backtesting,
  mesesEntre,
  percentil,
  type FilaExploracion,
  type ParametroModelo,
} from "../utils/perdida.js";
import { periodo, VENTANAS, ventana, type Ventana } from "./comunes.js";

interface Modelo {
  fechaCreacion: string;
  ventanaCA: number;
  ventana12: number;
  ventanaPA: number;
  fechaDesdeID: number;
  fechaHastaID: number;
  fechaCorteID: number;
}
interface ProvisionVsPE {
  pe: number;
  provisionConstituida: number;
  p95: number;
  p99: number;
}
interface Distribucion {
  valorMinimo: number;
  valorMaximo: number;
  intervalos: { numeroIntervalo: number; rangoInicio: number; rangoFin: number; cantidadDatos: number; valoresEnIntervalo?: number[] }[];
}
interface FilaCalificacion {
  calificacion: string;
  ead: number;
  pe: number;
  pD_P: number;
  lgD_P: number;
}
interface FilaOperacion {
  numeroOperacion: number | string;
  calificacion: string;
  ead: number;
  porPd: number | null;
  porRec: number | null;
  por95: number | null;
  por99: number | null;
  riesgoP99USD: number | null;
  estadoOperacion: string | null;
  provisionConstituida: number | null;
}

const fraccion = (v: number | null | undefined) => (v === null || v === undefined ? null : v * 100);
/** Tolerancia de conciliación: 0,5 % relativo (la misma que usa el frontend). */
const cuadra = (a: number, b: number) => Math.abs(a - b) <= Math.max(Math.abs(b) * 0.005, 1);

async function modeloVigente(): Promise<Modelo> {
  const m = (await rcGet<Modelo[]>("Perdida/GetCalculoUltimo"))?.[0];
  if (!m) throw new RcError("No hay un modelo de pérdida esperada calibrado.");
  return m;
}
const mesesVentana = (m: Modelo, v: Ventana) => ({ CA: m.ventanaCA, "12": m.ventana12, PA: m.ventanaPA })[v];
const parametrosDe = async (v: Ventana) =>
  ((await rcGet<ParametroModelo[]>("Perdida/GetParametrosModelo")) ?? []).filter((p) => p.tipo === VENTANAS[v].tipo);

export function register(server: McpServer) {
  server.registerTool(
    "rc_auditoria_perdida",
    {
      title: "Auditoría de la pérdida esperada",
      description:
        "Evidencia en vivo para auditar la pérdida esperada (PE): con qué modelo se calculó y los datos intermedios que la " +
        "producen. Vistas: 'modelo' (fecha de calibración, periodo Desde–Hasta, ventanas, si hay simulación bootstrap); " +
        "'parametros' (PD, LGD, tasa de pérdida, P95 y P99 por calificación); 'exploracion' (panel histórico y PD/LGD " +
        "RECALCULADAS con la fórmula del modelo, comparadas con las del modelo); 'backtesting' (pérdida observada vs. " +
        "esperada en meses posteriores a la calibración); 'distribucion' (simulación bootstrap); 'conciliacion' (EAD × tasa " +
        "por calificación vs. PE reportada); 'operaciones' (operaciones que más aportan al riesgo P99, sin identificación del " +
        "socio). Para entender las fórmulas usa rc_metodologia tema='perdida_esperada'.",
      inputSchema: {
        vista: z
          .enum(["modelo", "parametros", "exploracion", "backtesting", "distribucion", "conciliacion", "operaciones"])
          .default("modelo")
          .describe("Qué evidencia mostrar."),
        ventana,
        periodo: periodo.describe('Corte "YYYY-MM" para conciliacion, distribucion y operaciones (por defecto el último).'),
        top: z.number().int().min(1).max(50).default(20).describe("Filas máximas en la vista 'operaciones'."),
      },
    },
    manejar(async ({ vista, ventana: v, periodo, top }) => {
      const nombreV = VENTANAS[v].nombre;

      if (vista === "modelo") {
        const [m, sim] = await Promise.all([modeloVigente(), rcGet<{ simulacion: boolean | number }>("Perdida/GetExistSimulacion")]);
        return [
          "## Modelo de pérdida esperada vigente",
          tabla(
            [
              ["Calibrado el", normalizarFecha(m.fechaCreacion) ?? String(m.fechaCreacion)],
              ["Periodo de calibración (Desde – Hasta)", `${mesDeId(m.fechaDesdeID)} → ${mesDeId(m.fechaHastaID)}`],
              ["Corte del modelo (referencia de madurez)", fechaDeId(m.fechaCorteID)],
              ["Ventana corta (CA)", `${m.ventanaCA} meses`],
              ["Ventana 12", `${m.ventana12} meses`],
              ["Ventana larga (PA)", `${m.ventanaPA} meses`],
              ["Simulación bootstrap (P95/P99)", sim?.simulacion ? "Sí, disponible" : "No: P95, P99 y la distribución no están disponibles"],
            ],
            [
              { titulo: "Dato", valor: (r) => r[0] },
              { titulo: "Valor", valor: (r) => r[1] },
            ],
          ),
          "",
          "Un solo modelo está vigente: todas las cifras de PE (de cualquier corte) usan estas tasas. Recalibrar las cambia todas.",
        ].join("\n");
      }

      if (vista === "parametros") {
        const params = await parametrosDe(v);
        if (!params.length) return `Sin parámetros para la ${nombreV}.`;
        const sinSim = params.every((p) => p.tasaP99 === null);
        return [
          `## Parámetros del modelo — ${nombreV} (por calificación)`,
          "PD = default / saldo; LGD = 1 − recuperación / default; tasa de pérdida = PD × LGD. P95/P99 = percentiles del bootstrap.",
          "",
          tabla(params, [
            { titulo: "Calif.", valor: (p) => p.calificacion },
            { titulo: "Saldo panel", valor: (p) => usd(p.saldoCorte) },
            { titulo: "Saldo en default", valor: (p) => usd(p.saldoDefault) },
            { titulo: "Recuperación", valor: (p) => usd(p.recuperacion) },
            { titulo: "PD", valor: (p) => pct(fraccion(p.pd)) },
            { titulo: "LGD", valor: (p) => pct(fraccion(p.lgd)) },
            { titulo: "Tasa pérdida", valor: (p) => pct(fraccion(p.tasaPE)) },
            { titulo: "Tasa P95", valor: (p) => pct(fraccion(p.tasaP95)) },
            { titulo: "Tasa P99", valor: (p) => pct(fraccion(p.tasaP99)) },
          ]),
          sinSim ? "\n⚠ Sin simulación bootstrap: P95 y P99 no están disponibles (el bootstrap no se ejecutó o falló)." : "",
        ].join("\n");
      }

      if (vista === "exploracion" || vista === "backtesting") {
        const m = await modeloVigente();
        const w = mesesVentana(m, v);
        const [panel, params] = await Promise.all([
          rcGet<FilaExploracion[]>("Perdida/GetExploracionModelo", { ventana: w }),
          parametrosDe(v),
        ]);
        if (!panel?.length) return `La exploración no devolvió datos para ventana de ${w} meses.`;

        if (vista === "backtesting") {
          const meses = backtesting(panel, params, m.fechaHastaID).slice(-12);
          if (!meses.length) {
            return `Aún no hay meses posteriores a ${mesDeId(m.fechaHastaID)} con ventana de ${w} meses cumplida: no se puede validar fuera de muestra.`;
          }
          const tObs = meses.reduce((s, x) => s + x.observada, 0);
          const tEsp = meses.reduce((s, x) => s + x.esperada, 0);
          const sobreP99 = meses.filter((x) => x.techoP99 !== null && x.observada > x.techoP99).length;
          return [
            `## Backtesting fuera de muestra — ${nombreV} (${w} meses)`,
            `Meses de origen posteriores al periodo de calibración (${mesDeId(m.fechaHastaID)}) que ya cumplieron la ventana. Esperada = Σ saldo × tasa del modelo; observada = Σ (default − recuperación).`,
            "",
            `**Observada / esperada: ${pct(tEsp ? (100 * tObs) / tEsp : null)}** (más de 100 % = el modelo subestimó) · meses con observada sobre el P99: ${sobreP99} de ${meses.length}.`,
            "",
            tabla(meses, [
              { titulo: "Mes de origen", valor: (x) => mesDeId(x.fechaCorteID) },
              { titulo: "Esperada", valor: (x) => usd(x.esperada) },
              { titulo: "Observada", valor: (x) => usd(x.observada) },
              { titulo: "Obs./esp.", valor: (x) => pct(x.esperada ? (100 * x.observada) / x.esperada : null) },
              { titulo: "Techo P99", valor: (x) => usd(x.techoP99) },
              { titulo: "¿Sobre P99?", valor: (x) => (x.techoP99 === null ? "—" : x.observada > x.techoP99 ? "⚠ sí" : "no") },
            ]),
            "",
            "Los meses comparten operaciones (se solapan), así que no son pruebas independientes. Los meses más recientes pueden tener recuperación aún en curso.",
          ].join("\n");
        }

        // Exploración: mismas reglas de muestra que la calibración (Desde–Hasta y madurez contra el corte del modelo).
        const muestra = panel.filter(
          (f) => f.fechaCorteID >= m.fechaDesdeID && f.fechaCorteID <= m.fechaHastaID && mesesEntre(f.fechaCorteID, m.fechaCorteID) >= w,
        );
        const recalc = agregarPorCalificacion(muestra);
        const modelo = new Map(params.map((p) => [p.calificacion, p]));
        const filas = recalc.map((r) => {
          const p = modelo.get(r.calificacion);
          const dPd = r.pd !== null && p?.pd != null ? (r.pd - p.pd) * 100 : null;
          const dLgd = r.lgd !== null && p?.lgd != null ? (r.lgd - p.lgd) * 100 : null;
          const ok = (d: number | null) => d === null || Math.abs(d) < 0.01;
          return { r, p, dPd, dLgd, coincide: ok(dPd) && ok(dLgd) };
        });
        const todas = filas.every((f) => f.coincide);
        return [
          `## Exploración y recálculo — ${nombreV} (${w} meses)`,
          `Panel de observaciones sanas (A1–D) de ${mesDeId(m.fechaDesdeID)} a ${mesDeId(m.fechaHastaID)}, maduras respecto al corte del modelo (${fechaDeId(m.fechaCorteID)}). Se recalcula PD = Σ default / Σ saldo y LGD = 1 − Σ recuperación / Σ default.`,
          "",
          tabla(filas, [
            { titulo: "Calif.", valor: (f) => f.r.calificacion },
            { titulo: "Observaciones", valor: (f) => num(f.r.numObs) },
            { titulo: "Defaults", valor: (f) => num(f.r.numDefaults) },
            { titulo: "PD recalculada", valor: (f) => pct(fraccion(f.r.pd)) },
            { titulo: "PD modelo", valor: (f) => pct(fraccion(f.p?.pd)) },
            { titulo: "Δ PD", valor: (f) => pp(f.dPd) },
            { titulo: "LGD recalculada", valor: (f) => pct(fraccion(f.r.lgd)) },
            { titulo: "LGD modelo", valor: (f) => pct(fraccion(f.p?.lgd)) },
            { titulo: "Δ LGD", valor: (f) => pp(f.dLgd) },
            { titulo: "", valor: (f) => (f.coincide ? "✓" : "≠") },
          ]),
          "",
          todas
            ? "✓ Las tasas recalculadas desde el panel coinciden con las del modelo."
            : "≠ Hay diferencias. Causas posibles (no implican error): la exploración se recalcula sobre el histórico ACTUAL; si la cartera se recargó o corrigió después de calibrar, los saldos cambian. La calificación E no aparece en la exploración (su PD es 0 por definición).",
        ].join("\n");
      }

      const corte = await resolverCorte(periodo);

      if (vista === "distribucion") {
        const [dist, ppe] = await Promise.all([
          rcGet<Distribucion>("Perdida/Distribucion", { tipoValor: v, binSize: 20, fechaCorteID: corte.id }),
          rcGet<ProvisionVsPE>("Perdida/GetProvisionVsPE", { table: v, fechaCorteID: corte.id }),
        ]);
        if (!dist?.intervalos?.length) return "Sin simulación bootstrap para esa ventana (el bootstrap no se ejecutó o falló).";
        const valores = dist.intervalos.flatMap((i) => i.valoresEnIntervalo ?? []);
        const p99Dist = percentil(valores, 0.99);
        const p95Dist = percentil(valores, 0.95);
        return [
          `## Distribución de pérdidas simuladas — ${nombreV}, corte ${corte.fecha}`,
          `${num(valores.length)} iteraciones del bootstrap aplicadas a la EAD del corte (sin E). Rango ${usd(dist.valorMinimo)} – ${usd(dist.valorMaximo)}.`,
          "",
          tabla(dist.intervalos, [
            { titulo: "#", valor: (i) => String(i.numeroIntervalo) },
            { titulo: "Desde", valor: (i) => usd(i.rangoInicio) },
            { titulo: "Hasta", valor: (i) => usd(i.rangoFin) },
            { titulo: "Iteraciones", valor: (i) => num(i.cantidadDatos) },
          ]),
          "",
          "| Medida | Distribución (por iteración) | Reporte (suma por calificación) |",
          "|---|---|---|",
          `| PE | — | ${usd(ppe?.pe)} |`,
          `| P95 | ${usd(p95Dist)} | ${usd(ppe?.p95)} |`,
          `| P99 | ${usd(p99Dist)} | ${usd(ppe?.p99)} |`,
          "",
          "El reporte suma el P99 de cada calificación (supone que todas tienen su peor escenario a la vez: conservador). La distribución combina iteración por iteración, por eso su P99 es menor. Ambas cifras son correctas bajo supuestos distintos.",
        ].join("\n");
      }

      if (vista === "conciliacion") {
        const [cc, resumen, params] = await Promise.all([
          rcGet<FilaCalificacion[]>("Perdida/GetTotalCalificacionPerdida", { tipoValor: v, fechaCorteID: corte.id }),
          rcGet<{ tipo: number; ead: number; pe: number }[]>("Perdida/GetResumenPE", { fechaCorteID: corte.id }),
          parametrosDe(v),
        ]);
        const tasa = new Map(params.map((p) => [p.calificacion, p.tasaPE ?? 0]));
        const filas = (cc ?? []).map((f) => {
          const calculada = f.ead * (tasa.get(f.calificacion) ?? 0);
          return { f, calculada, ok: cuadra(calculada, f.pe) };
        });
        const total = resumen?.find((r) => r.tipo === VENTANAS[v].tipo);
        const sumaPe = filas.reduce((s, x) => s + x.f.pe, 0);
        const sumaEad = filas.reduce((s, x) => s + x.f.ead, 0);
        return [
          `## Conciliación de la PE — ${nombreV}, corte ${corte.fecha}`,
          "Por calificación, PE = EAD × tasa de pérdida del modelo. Se recalcula con las tasas de los parámetros y se compara con la PE reportada.",
          "",
          tabla(filas, [
            { titulo: "Calif.", valor: (x) => x.f.calificacion },
            { titulo: "EAD", valor: (x) => usd(x.f.ead) },
            { titulo: "Tasa pérdida", valor: (x) => pct(fraccion(tasa.get(x.f.calificacion))) },
            { titulo: "EAD × tasa", valor: (x) => usd(x.calculada) },
            { titulo: "PE reportada", valor: (x) => usd(x.f.pe) },
            { titulo: "", valor: (x) => (x.ok ? "✓" : "≠") },
          ]),
          "",
          `Suma por calificación: EAD ${usd(sumaEad)}, PE ${usd(sumaPe)}.`,
          total
            ? `Resumen de PE de la misma ventana: EAD ${usd(total.ead)}, PE ${usd(total.pe)}.${
                cuadra(total.pe, sumaPe)
                  ? " ✓ Coinciden."
                  : " La diferencia se explica porque el desglose por calificación excluye además las operaciones canceladas en el mes del corte (el resumen no)."
              }`
            : "",
        ].join("\n");
      }

      // operaciones
      const ops = (await rcGet<FilaOperacion[]>("Perdida/GetDetalleAlCorte", { tipoValor: v, fechaCorteID: corte.id })) ?? [];
      if (!ops.length) return `Sin operaciones para el corte ${corte.fecha}.`;
      const orden = [...ops].sort((a, b) => (b.riesgoP99USD ?? 0) - (a.riesgoP99USD ?? 0));
      const totalRiesgo = ops.reduce((s, o) => s + (o.riesgoP99USD ?? 0), 0);
      return [
        `## Operaciones con mayor riesgo P99 — ${nombreV}, corte ${corte.fecha}`,
        `${num(ops.length)} operaciones vigentes (sin castigadas ni E). Riesgo P99 = EAD × tasa P99 de su calificación. Sin datos de identificación del socio.`,
        "",
        tabla(
          orden,
          [
            { titulo: "Operación", valor: (o) => String(o.numeroOperacion) },
            { titulo: "Calif.", valor: (o) => o.calificacion },
            { titulo: "EAD", valor: (o) => usd(o.ead) },
            { titulo: "PD", valor: (o) => pct(fraccion(o.porPd)) },
            { titulo: "Recup.", valor: (o) => pct(o.porRec) },
            { titulo: "Tasa P99", valor: (o) => pct(o.por99) },
            { titulo: "Riesgo P99", valor: (o) => usd(o.riesgoP99USD) },
            { titulo: "% del riesgo", valor: (o) => pct(totalRiesgo ? (100 * (o.riesgoP99USD ?? 0)) / totalRiesgo : null) },
            { titulo: "Provisión", valor: (o) => usd(o.provisionConstituida) },
          ],
          top,
        ),
      ].join("\n");
    }),
  );
}
