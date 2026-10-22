import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { RcError, rcGet } from "../api/rcClient.js";
import { resolverCorte, resolverOpcional } from "../api/resolvers.js";
import { manejar, num, pct, tabla, usd } from "../utils/formato.js";

// Solo lectura: POST /derivaciones y /anular quedan fuera a propósito.
const BASE = "renovaciones-encubiertas";

interface Enum {
  codigo: string;
  etiqueta: string;
}
interface Kpis {
  fechaCorteSituacion: string;
  casos: number;
  socios: number;
  saldoVivo: number;
  casosEnMora: number;
  saldoEnMora: number;
  provisionConstituida: number;
  porBanda: { banda: Enum; casos: number; saldoVivo: number }[];
  porEstadoDerivacion: { estado: Enum; casos: number }[];
  casosConDescendencia: number;
  sociosReincidentes: number;
  cadenaProfundaOculta?: { casos: number; socios: number; saldoVivo: number };
}
interface Caso {
  opNueva: string;
  identificacion: string;
  patronDeteccion: Enum;
  tipoEnlace: Enum;
  score: { valor: number; banda: Enum; indicadores?: { etiqueta: string; peso: number; detalle: string | null }[] };
  montoNuevo: number;
  fechaConsesion: string;
  saldoTotalMadres: number;
  dineroFresco: number;
  pctRefinanciado: number;
  madres: number;
  saldoVivo: number | null;
  diasMoraActual: number | null;
  calificacionActual: Enum | null;
  estadoOperacion: Enum | null;
  oficina: Enum;
  asesorAlCorte: Enum;
  producto: Enum;
  estadoDerivacion: Enum;
  casosDelSocio: number;
  madresResumen?: { opAnterior: string; montoOriginal: number; saldoAntesCancel: number; moraMaxHistorica: number | null; fechaCancelacion: string; diasEntreCancelYConsesion: number }[];
}

/** La identificación del socio nunca sale completa: 0912345678 → 09******78. */
const enmascarar = (id?: string) => (!id ? "—" : id.length <= 4 ? "****" : `${id.slice(0, 2)}${"*".repeat(id.length - 4)}${id.slice(-2)}`);
const fecha = (s?: string) => (s ? String(s).slice(0, 10) : "—");

export function register(server: McpServer) {
  server.registerTool(
    "rc_renovaciones_encubiertas",
    {
      title: "Renovaciones encubiertas",
      description:
        "Detección de posibles renovaciones encubiertas: créditos nuevos que cancelan créditos anteriores del mismo socio " +
        "(refinanciamientos no declarados). Tres vistas: 'kpis' = casos, socios, saldo vivo y en mora (USD), reparto por banda " +
        "de score (A alta, M media, B baja) y por estado de gestión; 'listado' = casos ordenados por score con patrón, montos, " +
        "dinero fresco, mora y oficina; 'detalle' = un caso concreto (por número de operación nueva) con sus operaciones madre e " +
        "indicadores del score. La identificación del socio se muestra enmascarada. Úsala para 'operaciones con posible " +
        "renovación encubierta'.",
      inputSchema: {
        vista: z.enum(["kpis", "listado", "detalle"]).default("kpis").describe("Resumen, listado de casos o detalle de un caso."),
        operacion: z.string().optional().describe("Número de la operación nueva (obligatorio con vista='detalle')."),
        periodo: z.string().optional().describe('Corte "YYYY-MM" de la situación (por defecto el último procesado).'),
        bandas: z.array(z.enum(["A", "M", "B"])).optional().describe("Bandas de score a incluir: A alta, M media, B baja."),
        incluir_sin_senal: z.boolean().default(false).describe("Incluir casos con patrón SIN_SENAL (por defecto se excluyen)."),
        solo_gestionables: z.boolean().default(true).describe("Solo casos aún gestionables (vivos y sin derivar)."),
        oficina: z.string().optional().describe("Nombre de la oficina para filtrar."),
        producto: z.string().optional().describe("Producto para filtrar."),
        saldo_min: z.number().min(0).optional().describe("Saldo vivo mínimo en USD."),
        mora_min: z.number().int().min(0).optional().describe("Días de mora actuales mínimos."),
        ordenar_por: z
          .enum(["score", "saldoVivo", "diasMoraActual", "montoNuevo", "pctRefinanciado", "fechaConsesion"])
          .default("score")
          .describe("Orden del listado (descendente)."),
        cantidad: z.number().int().min(1).max(50).default(20).describe("Casos a devolver en el listado."),
      },
    },
    manejar(async ({ vista, operacion, periodo, bandas, incluir_sin_senal, solo_gestionables, oficina, producto, saldo_min, mora_min, ordenar_por, cantidad }) => {
      if (vista === "detalle") {
        if (!operacion) throw new RcError("Indica el número de la operación nueva en `operacion` para ver el detalle.");
        const d = await rcGet<{ caso: Caso }>(`${BASE}/deteccion/${encodeURIComponent(operacion)}`);
        if (!d?.caso) return `No se encontró el caso ${operacion}.`;
        const c = d.caso;
        return [
          `## Caso ${c.opNueva} — score ${c.score.valor} (banda ${c.score.banda.etiqueta})`,
          `- Socio: ${enmascarar(c.identificacion)} (${num(c.casosDelSocio)} caso(s) detectados) · Oficina ${c.oficina?.etiqueta} · Asesor ${c.asesorAlCorte?.etiqueta} · Producto ${c.producto?.etiqueta}`,
          `- Patrón: ${c.patronDeteccion.etiqueta} · Enlace: ${c.tipoEnlace.etiqueta} · Concesión ${fecha(c.fechaConsesion)}`,
          `- Monto nuevo ${usd(c.montoNuevo)} cancela ${num(c.madres)} operación(es) por ${usd(c.saldoTotalMadres)} (${pct(c.pctRefinanciado)} refinanciado); dinero fresco ${usd(c.dineroFresco)}`,
          `- Situación: saldo vivo ${usd(c.saldoVivo)}, ${c.diasMoraActual ?? "—"} días de mora, calificación ${c.calificacionActual?.etiqueta ?? "—"}, ${c.estadoOperacion?.etiqueta ?? "—"} · Gestión: ${c.estadoDerivacion.etiqueta}`,
          "",
          "### Operaciones canceladas (madres)",
          tabla(c.madresResumen ?? [], [
            { titulo: "Operación", valor: (m) => m.opAnterior },
            { titulo: "Monto original", valor: (m) => usd(m.montoOriginal) },
            { titulo: "Saldo al cancelar", valor: (m) => usd(m.saldoAntesCancel) },
            { titulo: "Mora máx. histórica", valor: (m) => (m.moraMaxHistorica === null ? "—" : `${m.moraMaxHistorica} días`) },
            { titulo: "Cancelada", valor: (m) => fecha(m.fechaCancelacion) },
            { titulo: "Días hasta la nueva", valor: (m) => num(m.diasEntreCancelYConsesion) },
          ]),
          ...(c.score.indicadores?.length
            ? [
                "",
                "### Indicadores del score",
                tabla(c.score.indicadores, [
                  { titulo: "Indicador", valor: (i) => i.etiqueta },
                  { titulo: "Peso", valor: (i) => String(i.peso) },
                  { titulo: "Detalle", valor: (i) => i.detalle ?? "" },
                ]),
              ]
            : []),
        ].join("\n");
      }

      const [corte, oficinaId, productoId] = await Promise.all([
        periodo ? resolverCorte(periodo) : Promise.resolve(undefined),
        resolverOpcional("oficina", oficina),
        resolverOpcional("producto", producto),
      ]);
      const filtros = {
        fechaCorteId: corte?.id,
        prioridadMax: incluir_sin_senal ? 5 : 4,
        soloGestionables: solo_gestionables,
        bandas,
        oficinaId,
        productoId,
        saldoMin: saldo_min,
        moraMin: mora_min,
      };

      if (vista === "kpis") {
        const k = await rcGet<Kpis>(`${BASE}/kpis`, filtros);
        if (!k) return "Sin datos de renovaciones encubiertas.";
        return [
          `## Renovaciones encubiertas — situación al ${fecha(k.fechaCorteSituacion)}`,
          `${solo_gestionables ? "Solo casos gestionables" : "Todos los casos"}${incluir_sin_senal ? ", incluidos los SIN_SENAL" : ""}.`,
          "",
          `- Casos: ${num(k.casos)} de ${num(k.socios)} socios · saldo vivo ${usd(k.saldoVivo)} · provisión ${usd(k.provisionConstituida)}`,
          `- En mora: ${num(k.casosEnMora)} casos, ${usd(k.saldoEnMora)} (${pct(k.saldoVivo ? (100 * k.saldoEnMora) / k.saldoVivo : null)} del saldo vivo)`,
          `- Con descendencia (renovados otra vez): ${num(k.casosConDescendencia)} · socios reincidentes: ${num(k.sociosReincidentes)}`,
          k.cadenaProfundaOculta?.casos
            ? `- Cadenas profundas ocultas por el filtro (SIN_SENAL, generación ≥ 2): ${num(k.cadenaProfundaOculta.casos)} casos, ${usd(k.cadenaProfundaOculta.saldoVivo)}`
            : "",
          "",
          tabla(k.porBanda ?? [], [
            { titulo: "Banda de score", valor: (b) => b.banda.etiqueta },
            { titulo: "Casos", valor: (b) => num(b.casos) },
            { titulo: "Saldo vivo", valor: (b) => usd(b.saldoVivo) },
          ]),
          "",
          tabla(k.porEstadoDerivacion ?? [], [
            { titulo: "Estado de gestión", valor: (e) => e.estado.etiqueta },
            { titulo: "Casos", valor: (e) => num(e.casos) },
          ]),
        ]
          .filter((l, i, arr) => !(l === "" && arr[i - 1] === ""))
          .join("\n");
      }

      const r = await rcGet<{ total: number; fechaCorteSituacion: string; items: Caso[] }>(`${BASE}/deteccion`, {
        ...filtros,
        page: 1,
        pageSize: cantidad,
        sortBy: ordenar_por,
        sortDir: "desc",
      });
      const items = r?.items ?? [];
      if (items.length === 0) return "No hay casos con esos filtros.";
      return [
        `## Renovaciones encubiertas — ${num(r!.total)} casos (situación al ${fecha(r!.fechaCorteSituacion)}), ordenados por ${ordenar_por}`,
        `Mostrando ${items.length}. Usa vista='detalle' con el número de operación para ver un caso.`,
        "",
        tabla(items, [
          { titulo: "Op. nueva", valor: (c) => c.opNueva },
          { titulo: "Socio", valor: (c) => enmascarar(c.identificacion) },
          { titulo: "Score", valor: (c) => `${c.score.valor} (${c.score.banda.codigo})` },
          { titulo: "Patrón", valor: (c) => c.patronDeteccion.etiqueta },
          { titulo: "Concesión", valor: (c) => fecha(c.fechaConsesion) },
          { titulo: "Monto nuevo", valor: (c) => usd(c.montoNuevo) },
          { titulo: "% refinanciado", valor: (c) => pct(c.pctRefinanciado) },
          { titulo: "Saldo vivo", valor: (c) => usd(c.saldoVivo) },
          { titulo: "Mora", valor: (c) => (c.diasMoraActual === null ? "—" : `${c.diasMoraActual} d`) },
          { titulo: "Oficina", valor: (c) => c.oficina?.etiqueta ?? "—" },
        ]),
      ].join("\n");
    }),
  );
}
