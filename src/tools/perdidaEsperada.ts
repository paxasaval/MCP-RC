import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { rcGet } from "../api/rcClient.js";
import { fechaDeId, normalizarFecha, resolverCorte } from "../api/resolvers.js";
import { manejar, pct, tabla, trazabilidad, usd } from "../utils/formato.js";
import { periodo, VENTANAS, type Ventana } from "./comunes.js";

interface CalculoUltimo {
  fechaCreacion: string;
  ventanaCA: number;
  ventana12: number;
  ventanaPA: number;
  fechaDesdeID: number;
  fechaHastaID: number;
  fechaCorteID: number;
}
interface ResumenPE {
  tipo: number;
  pd: number;
  ead: number;
  rec: number;
  pe: number;
}
interface ProvisionVsPE {
  pe: number;
  provisionConstituida: number;
  provisionEspecifica: number;
  p95: number;
  p99: number;
}
interface PerdidaInesperada {
  tipo: number;
  pI95: number;
  pI99: number;
}
interface ParametroCalificacion {
  calificacionSBS: string;
  saldoCorteAnalizado: number;
  pd: number;
  rec: number;
}

const ORDEN: Ventana[] = ["CA", "12", "PA"];

export function register(server: McpServer) {
  server.registerTool(
    "rc_perdida_esperada",
    {
      title: "Pérdida esperada y solvencia",
      description:
        "Pérdida esperada (PE) de la cartera en un corte según el modelo calibrado, para las tres ventanas del modelo " +
        "(corta, 12 meses y larga): exposición EAD (USD), PD y recuperación ponderadas (%), PE (USD), percentiles P95/P99 " +
        "del bootstrap, pérdida inesperada y su comparación con la provisión constituida (si cubre o no la PE). " +
        "Con `por_calificacion=true` añade PD y recuperación por calificación (A1…E) para una ventana. " +
        "Úsala para '¿cuál es la pérdida esperada a 12 meses?' o '¿alcanza la provisión?'. " +
        "Para ver dónde se concentra la pérdida usa rc_perdida_por_dimension.",
      inputSchema: {
        periodo,
        por_calificacion: z.boolean().default(false).describe("Incluir los parámetros PD y recuperación por calificación."),
        ventana: z
          .enum(["CA", "12", "PA"])
          .default("12")
          .describe("Ventana para el detalle por calificación: CA corta, 12 meses, PA larga."),
      },
    },
    manejar(async ({ periodo, por_calificacion, ventana }) => {
      const corte = await resolverCorte(periodo);
      const fc = corte.id;
      const [modelo, resumen, inesperada, ...ppe] = await Promise.all([
        rcGet<CalculoUltimo[]>("Perdida/GetCalculoUltimo"),
        rcGet<ResumenPE[]>("Perdida/GetResumenPE", { fechaCorteID: fc }),
        rcGet<PerdidaInesperada[]>("Perdida/GetPerdidaInesperada", { fechaCorteID: fc }),
        ...ORDEN.map((v) => rcGet<ProvisionVsPE>("Perdida/GetProvisionVsPE", { table: v, fechaCorteID: fc })),
      ]);
      const m = modelo?.[0];
      const meses: Record<Ventana, number | undefined> = { CA: m?.ventanaCA, "12": m?.ventana12, PA: m?.ventanaPA };

      const filas = ORDEN.map((v, i) => {
        const r = resumen?.find((x) => x.tipo === VENTANAS[v].tipo);
        const p = ppe[i] as ProvisionVsPE | null;
        const pi = inesperada?.find((x) => x.tipo === VENTANAS[v].tipo);
        return { v, r, p, pi };
      });
      if (filas.every((f) => !f.r && !f.p)) return `Sin cálculo de pérdida esperada para el corte ${corte.fecha}.`;

      const partes = [
        `## Pérdida esperada al ${corte.fecha}`,
        m
          ? `Modelo calibrado el ${normalizarFecha(m.fechaCreacion) ?? m.fechaCreacion} con datos de ${fechaDeId(m.fechaDesdeID).slice(0, 7)} a ${fechaDeId(m.fechaHastaID).slice(0, 7)}.`
          : "",
        "",
        tabla(filas, [
          { titulo: "Ventana", valor: (f) => `${VENTANAS[f.v].nombre}${meses[f.v] ? ` (${meses[f.v]} m)` : ""}` },
          { titulo: "EAD", valor: (f) => usd(f.r?.ead) },
          { titulo: "PD", valor: (f) => pct(f.r?.pd) },
          { titulo: "Recuperación", valor: (f) => pct(f.r?.rec) },
          { titulo: "PE", valor: (f) => usd(f.p?.pe ?? f.r?.pe) },
          { titulo: "P95", valor: (f) => usd(f.p?.p95) },
          { titulo: "P99", valor: (f) => usd(f.p?.p99) },
          { titulo: "Pérdida inesperada 99%", valor: (f) => usd(f.pi?.pI99) },
          { titulo: "Provisión constituida", valor: (f) => usd(f.p?.provisionConstituida) },
          { titulo: "Provisión − PE", valor: (f) => (f.p ? usd(f.p.provisionConstituida - f.p.pe) : "—") },
        ]),
        "",
        "Provisión − PE positiva = la provisión cubre la pérdida esperada; negativa = déficit.",
      ];

      if (por_calificacion) {
        const endpoint = { CA: "Perdida/GetCierreAnio", "12": "Perdida/GetDoceMeses", PA: "Perdida/GetProximoAnio" }[ventana];
        const params = (await rcGet<ParametroCalificacion[]>(endpoint, { fechaCorteID: fc })) ?? [];
        partes.push(
          "",
          `### Parámetros por calificación (${VENTANAS[ventana].nombre})`,
          tabla(params, [
            { titulo: "Calif.", valor: (p) => p.calificacionSBS },
            { titulo: "Saldo al corte", valor: (p) => usd(p.saldoCorteAnalizado) },
            { titulo: "PD", valor: (p) => pct(p.pd) },
            { titulo: "Recuperación", valor: (p) => pct(p.rec) },
          ]),
        );
      }
      partes.push(
        trazabilidad([
          m
            ? `Modelo calibrado el ${normalizarFecha(m.fechaCreacion) ?? m.fechaCreacion} (datos ${fechaDeId(m.fechaDesdeID).slice(0, 7)} → ${fechaDeId(m.fechaHastaID).slice(0, 7)}), corte ${corte.fecha}.`
            : `Corte ${corte.fecha}.`,
          "Fuente: API RC · Perdida/GetResumenPE, GetProvisionVsPE, GetPerdidaInesperada.",
          "Metodología: rc_metodologia tema='perdida_esperada' · Evidencia: rc_auditoria_perdida (vistas modelo, parametros, conciliacion, backtesting).",
        ]),
      );
      return partes.filter((p, i) => p !== "" || i > 1).join("\n");
    }),
  );
}
