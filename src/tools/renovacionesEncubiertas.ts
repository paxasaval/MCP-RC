import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { RcError, rcGet } from "../api/rcClient.js";
import { resolverCorte, resolverOpcional } from "../api/resolvers.js";
import { manejar, num, pct, tabla, trazabilidad, usd } from "../utils/formato.js";
import { comprobarMadre, patronDe, type Madre, type Parametros } from "../utils/renovaciones.js";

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
  prioridadOrden?: number;
  tipoEnlace: Enum;
  score: { valor: number; banda: Enum; indicadores?: { codigo: string; etiqueta: string; peso: number; detalle: string | null }[] };
  montoNuevo: number;
  fechaConsesion: string;
  saldoTotalMadres: number;
  dineroFresco: number;
  pctRefinanciado: number;
  madres: number;
  alertaGrupoInflado?: boolean;
  saldoVivo: number | null;
  diasMoraActual: number | null;
  calificacionActual: Enum | null;
  estadoOperacion: Enum | null;
  oficina: Enum;
  asesorAlCorte: Enum;
  producto: Enum;
  estadoDerivacion: Enum;
  casosDelSocio: number;
  generacion?: number | null;
}
interface Detalle {
  caso: Caso;
  madres?: (Madre & { montoOriginal: number; tasaEfectivaAnual?: number; tipoEnlace?: Enum })[];
  comparativo?: {
    montoOriginalMadres: number | null;
    montoNuevo: number | null;
    plazoMesesMadres: number | null;
    plazoMesesNueva: number | null;
    tasaMadres: number | null;
    tasaNueva: number | null;
    destinoContableMadres: Enum | null;
    destinoContableNueva: Enum | null;
  };
  socio?: { casosDetectados: number; operacionesVigentes: number; exposicionVigente: number; moraMaximaVigente: number };
  parametrosDeteccion?: Parametros & { fechaCorteDeteccion: string; fechaProceso: string; origenProceso: string };
}
interface Catalogos {
  cortes?: { fechaCorteId: number; fecha: string; esVigente: boolean }[];
  patrones?: { codigo: string; etiqueta: string; prioridad: number }[];
}

/** La identificación del socio nunca sale completa: 0912345678 → 09******78. */
const enmascarar = (id?: string) => (!id ? "—" : id.length <= 4 ? "****" : `${id.slice(0, 2)}${"*".repeat(id.length - 4)}${id.slice(-2)}`);
const fecha = (s?: string) => (s ? String(s).slice(0, 10) : "—");

function resumenCaso(c: Caso): string[] {
  return [
    `## Caso ${c.opNueva} — score ${c.score.valor} (banda ${c.score.banda.etiqueta})`,
    `- Socio: ${enmascarar(c.identificacion)} (${num(c.casosDelSocio)} caso(s) detectados) · Oficina ${c.oficina?.etiqueta} · Asesor ${c.asesorAlCorte?.etiqueta} · Producto ${c.producto?.etiqueta}`,
    `- Patrón: ${c.patronDeteccion.etiqueta} · Enlace: ${c.tipoEnlace.etiqueta} · Concesión ${fecha(c.fechaConsesion)}`,
    `- Monto nuevo ${usd(c.montoNuevo)} cancela ${num(c.madres)} operación(es) por ${usd(c.saldoTotalMadres)} (${pct(c.pctRefinanciado)} refinanciado); dinero fresco ${usd(c.dineroFresco)}${c.alertaGrupoInflado ? " · ⚠ grupo inflado (% refinanciado > 100: emparejamiento dudoso)" : ""}`,
    `- Situación: saldo vivo ${usd(c.saldoVivo)}, ${c.diasMoraActual ?? "—"} días de mora, calificación ${c.calificacionActual?.etiqueta ?? "—"}, ${c.estadoOperacion?.etiqueta ?? "—"} · Gestión: ${c.estadoDerivacion.etiqueta}`,
  ];
}

/** Recorrido auditable del caso: parámetros → emparejamiento → patrón → score. */
function comoSeLlego(d: Detalle): string[] {
  const c = d.caso;
  const p = d.parametrosDeteccion;
  const madres = d.madres ?? [];
  const partes = ["## Cómo se llegó a este caso", ""];

  partes.push("### 1. Parámetros de la detección");
  partes.push(
    p
      ? `Corrida ${p.origenProceso ?? ""} del ${fecha(p.fechaProceso)} sobre el corte ${fecha(p.fechaCorteDeteccion)}: madre cancelada más de **${p.diasAntesVencimiento}** días antes de su vencimiento; nueva concedida entre **${p.ventanaAntes}** días antes y **${p.ventanaDespues}** días después de la cancelación; ${p.restringirMismoMes ? "**en el mismo mes calendario**" : "sin exigir el mismo mes"}; monto nuevo ≥ saldo de la madre; mismo socio.`
      : "La API no devolvió los parámetros de la corrida.",
    "",
  );

  partes.push("### 2. Emparejamiento de cada madre");
  for (const m of madres) {
    partes.push(`**Madre ${m.opAnterior}** (saldo al cancelar ${usd(m.saldoAntesCancel)}):`);
    for (const linea of comprobarMadre(m, c.montoNuevo, fecha(c.fechaConsesion), p)) partes.push(`- ${linea}`);
  }
  if (!madres.length) partes.push("La API no devolvió el detalle de las madres.");
  partes.push("");

  partes.push("### 3. Patrón");
  const evaluados = madres.map((m) => ({ m, r: patronDe(m, c.pctRefinanciado) })).sort((a, b) => a.r.prioridad - b.r.prioridad);
  for (const { m, r } of evaluados) partes.push(`- Madre ${m.opAnterior}: ${r.regla} → **${r.codigo}** (prioridad ${r.prioridad})`);
  if (evaluados.length) {
    const masCritico = evaluados[0].r.codigo;
    partes.push(
      `El caso toma el patrón más crítico de sus madres: **${masCritico}**${masCritico === c.patronDeteccion.codigo ? " ✓ coincide con el reportado." : ` ≠ el sistema reporta ${c.patronDeteccion.codigo}: revisar.`}`,
    );
  }
  partes.push(`Topología: **${c.tipoEnlace.etiqueta}** (según cuántas madres tiene esta hija y cuántas hijas tiene cada madre).`, "");

  partes.push("### 4. Score");
  const ind = c.score.indicadores ?? [];
  if (ind.length) {
    const bruto = ind.reduce((s, i) => s + i.peso, 0);
    const acotado = Math.max(0, Math.min(100, bruto));
    partes.push(
      tabla(ind, [
        { titulo: "Componente", valor: (i) => (i.codigo?.startsWith("BASE_") ? `Base del patrón (${i.etiqueta})` : i.etiqueta) },
        { titulo: "Peso", valor: (i) => (i.peso > 0 ? `+${i.peso}` : String(i.peso)) },
        { titulo: "Evidencia", valor: (i) => i.detalle ?? "" },
      ]),
      "",
      `Score bruto = ${ind.map((i) => i.peso).join(" + ").replace(/\+ -/g, "− ")} = **${bruto}** → acotado a [0, 100] = **${acotado}**${acotado === c.score.valor ? " ✓ coincide con el score reportado" : ` ≠ score reportado ${c.score.valor}: revisar`} → banda **${c.score.banda.etiqueta}** (umbrales vigentes de la tabla de parámetros de la cooperativa).`,
      "Solo aparecen los indicadores que se activaron; la lista completa de indicadores y sus umbrales está en rc_metodologia tema='renovaciones_encubiertas' sección='Score'.",
    );
  } else {
    partes.push("La API no devolvió el desglose del score.");
  }

  if (d.comparativo) {
    const k = d.comparativo;
    partes.push(
      "",
      "### 5. Madres frente a la operación nueva",
      tabla(
        [
          ["Monto", usd(k.montoOriginalMadres), usd(k.montoNuevo)],
          ["Plazo (meses)", num(k.plazoMesesMadres), num(k.plazoMesesNueva)],
          ["Tasa efectiva anual", pct(k.tasaMadres), pct(k.tasaNueva)],
          ["Destino contable", k.destinoContableMadres?.etiqueta ?? "—", k.destinoContableNueva?.etiqueta ?? "—"],
        ],
        [
          { titulo: "", valor: (r) => r[0] },
          { titulo: "Madres", valor: (r) => r[1] },
          { titulo: "Nueva", valor: (r) => r[2] },
        ],
      ),
    );
  }
  if (d.socio) {
    partes.push(
      "",
      `Socio: ${num(d.socio.casosDetectados)} caso(s) detectados, ${num(d.socio.operacionesVigentes)} operaciones vigentes por ${usd(d.socio.exposicionVigente)}, mora máxima vigente ${num(d.socio.moraMaximaVigente)} días.`,
    );
  }

  partes.push("", "> **Indicio, no veredicto.** Puede ser una novación legítima, una consolidación autorizada o un error de datos. La decisión es del analista.");
  partes.push(
    trazabilidad([
      `Fuente: API RC · ${BASE}/deteccion/${c.opNueva} (vw_RenovacionEncubierta_Caso).`,
      "Metodología: rc_metodologia tema='renovaciones_encubiertas'.",
    ]),
  );
  return partes;
}

export function register(server: McpServer) {
  server.registerTool(
    "rc_renovaciones_encubiertas",
    {
      title: "Renovaciones encubiertas",
      description:
        "Detección de posibles renovaciones encubiertas: créditos nuevos que cancelan créditos anteriores del mismo socio " +
        "(refinanciamientos no declarados). Vistas: 'kpis' = casos, socios, saldo vivo y en mora (USD), reparto por banda " +
        "de score (A alta, M media, B baja) y por estado de gestión; 'listado' = casos ordenados por score con patrón, montos, " +
        "dinero fresco, mora y oficina; 'detalle' = un caso concreto (por número de operación nueva) con sus madres y el " +
        "recorrido AUDITABLE de cómo se detectó (parámetros, reglas de emparejamiento, patrón evaluado y desglose del score); " +
        "'patrones' = patrones con su prioridad y cortes disponibles. La identificación del socio se muestra enmascarada.",
      inputSchema: {
        vista: z.enum(["kpis", "listado", "detalle", "patrones"]).default("kpis").describe("Resumen, listado, detalle auditable de un caso o catálogo de patrones."),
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
      if (vista === "patrones") {
        const cat = await rcGet<Catalogos>(`${BASE}/catalogos`);
        return [
          "## Patrones de detección y cortes disponibles",
          tabla([...(cat?.patrones ?? [])].sort((a, b) => a.prioridad - b.prioridad), [
            { titulo: "Prioridad", valor: (x) => String(x.prioridad) },
            { titulo: "Patrón", valor: (x) => x.codigo },
            { titulo: "Descripción", valor: (x) => x.etiqueta },
          ]),
          "",
          `Cortes con detección: ${(cat?.cortes ?? []).map((x) => `${fecha(x.fecha)}${x.esVigente ? " (vigente)" : ""}`).join(", ") || "—"}.`,
          "La condición exacta de cada patrón está en rc_metodologia tema='renovaciones_encubiertas' sección='Patrón'.",
        ].join("\n");
      }

      if (vista === "detalle") {
        if (!operacion) throw new RcError("Indica el número de la operación nueva en `operacion` para ver el detalle.");
        const d = await rcGet<Detalle>(`${BASE}/deteccion/${encodeURIComponent(operacion)}`);
        if (!d?.caso) return `No se encontró el caso ${operacion}.`;
        return [...resumenCaso(d.caso), "", ...comoSeLlego(d)].join("\n");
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
          trazabilidad([
            `Fuente: API RC · ${BASE}/kpis. Casos con indicios, no veredictos.`,
            "Metodología: rc_metodologia tema='renovaciones_encubiertas' · Auditar un caso: vista='detalle'.",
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
        `Mostrando ${items.length}. Usa vista='detalle' con el número de operación para ver cómo se detectó un caso.`,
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
