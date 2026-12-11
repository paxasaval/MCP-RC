// Reglas de detección de renovaciones encubiertas, tal como están en
// sp_RenovacionEncubierta_CargaInicial, las columnas calculadas de
// RenovacionEncubierta_Enlace y vw_RenovacionEncubierta_Caso.
// Sirven para explicar un caso con sus propios valores (auditoría), no para recalcularlo.

export interface Parametros {
  diasAntesVencimiento: number;
  ventanaAntes: number;
  ventanaDespues: number;
  restringirMismoMes: boolean;
}

export interface Madre {
  opAnterior: string;
  saldoAntesCancel: number;
  moraAntesCancel: number | null;
  moraM1: number | null;
  moraMaxHistorica: number | null;
  diasAnticipacion: number;
  diasEntreCancelYConsesion: number;
  fechaCancelacion: string;
  fechaVencimientoContractual: string;
}

/** Patrón de un par madre-hija (columna calculada PatronDeteccion). */
export function patronDe(m: Madre, pctRefinanciado: number): { prioridad: number; codigo: string; regla: string } {
  const m0 = m.moraAntesCancel ?? 0;
  const m1 = m.moraM1 ?? 0;
  const max = m.moraMaxHistorica ?? 0;
  if (m.moraAntesCancel === 0 && m1 > 0) return { prioridad: 1, codigo: "CURACION_PREVIA", regla: `mora M0 = 0 y mora M1 = ${m1} > 0` };
  if (m0 > 0) return { prioridad: 2, codigo: "MORA_VISIBLE_M0", regla: `mora M0 = ${m0} > 0` };
  if (pctRefinanciado >= 95 && max > 30) {
    return { prioridad: 3, codigo: "ROLLOVER_CON_HISTORIAL", regla: `% refinanciado ${pctRefinanciado} ≥ 95 y mora máx. ${max} > 30` };
  }
  if (pctRefinanciado >= 95) return { prioridad: 4, codigo: "ROLLOVER_PURO", regla: `% refinanciado ${pctRefinanciado} ≥ 95` };
  return { prioridad: 5, codigo: "SIN_SENAL", regla: "no cumple ninguna condición de los patrones 1–4" };
}

const mismoMes = (a: string, b: string) => a.slice(0, 7) === b.slice(0, 7);

/** Comprueba una madre contra las reglas de emparejamiento de la corrida. */
export function comprobarMadre(m: Madre, montoNuevo: number, fechaConsesion: string, p: Parametros | undefined): string[] {
  const marca = (ok: boolean) => (ok ? "✓" : "✗");
  const d = m.diasEntreCancelYConsesion;
  const lineas = [
    p
      ? `${marca(m.diasAnticipacion > p.diasAntesVencimiento)} cancelada ${m.diasAnticipacion} días antes de su vencimiento (regla: más de ${p.diasAntesVencimiento})`
      : `cancelada ${m.diasAnticipacion} días antes de su vencimiento`,
    p
      ? `${marca(d >= -p.ventanaAntes && d <= p.ventanaDespues)} la nueva se concedió ${d < 0 ? `${-d} días ANTES` : `${d} días después`} de cancelarla (ventana: −${p.ventanaAntes} a +${p.ventanaDespues})`
      : `la nueva se concedió a ${d} días de la cancelación`,
    `${marca(montoNuevo >= m.saldoAntesCancel)} monto nuevo ${Math.round(montoNuevo)} ≥ saldo de la madre ${Math.round(m.saldoAntesCancel)}`,
  ];
  if (p?.restringirMismoMes) {
    lineas.push(`${marca(mismoMes(m.fechaCancelacion, fechaConsesion))} cancelación y concesión en el mismo mes calendario`);
  }
  return lineas;
}
