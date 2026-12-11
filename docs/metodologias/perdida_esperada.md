# Pérdida Esperada (PE)

> Versión 1.0 · 2026-10-23 · Estado: **pendiente de revisión del área de riesgo**
> Verificado contra el código de la BD `idce_creditrisk_milagrosa`: `sp_modeloPE` (2026-03-19), `sp_pe2` (2026-03-19), script R del bootstrap (`PE.R`), `vwPeParametro` (2026-08-11), `sp_perdida` (2026-08-11), `sp_perdidaDetalle` (2026-08-26), `sp_peExploracion` (2026-09-25).
> Otra cooperativa puede tener otra versión de estos objetos. Los valores vigentes (ventanas, fechas, tasas) no están aquí: se consultan con `rc_auditoria_perdida`.

## Resumen

La PE estima cuánto de la cartera vigente se perderá en un horizonte (la "ventana") a partir de lo que pasó con cartera parecida en el pasado. Se calcula **por calificación SEPS**:

`PE = Σ (saldo al corte de cada operación × tasa de pérdida de su calificación)`

La tasa de pérdida de cada calificación es `PD × LGD`, y ambas se miden sobre un periodo histórico de calibración.

## Calibración del modelo

La lanza un usuario desde la vista de calibración, y el orden es:
1. Se registra el modelo (fecha de creación, ventanas, Desde, Hasta y corte del modelo) y se borran los resultados del modelo anterior.
2. Para cada una de las tres ventanas se construye el panel histórico y los parámetros por calificación (`sp_pe2`).
3. Se ejecuta el bootstrap en R, que produce los percentiles P95 y P99.

Solo hay **un modelo vigente**: el último calibrado.

| Parámetro | Significado |
|---|---|
| Ventana CA | Horizonte corto: 3, 6 o 9 meses |
| Ventana 12 | Horizonte de 12 meses (fijo) |
| Ventana PA | Horizonte largo: 18, 24 o 36 meses |
| Desde – Hasta | Meses de origen T que entran a la muestra de calibración |
| Corte del modelo | Fecha de referencia con la que se decide si un mes ya es "maduro" |

## Panel de observaciones

- **Fuente:** fotos mensuales de la cartera (`HistoricoCartera`) desde el mes Desde. **Se excluye la cartera castigada.**
- **Observación:** una operación en un mes T, con calificación sana (A1, A2, A3, B1, B2, C1, C2 o D), T entre Desde y Hasta.
- **Madurez:** la observación entra solo si entre T y el corte del modelo hay al menos W meses (W = la ventana). Así toda observación tuvo la ventana completa para mostrar si cayó o no.
- La unidad es **operación-mes**: una misma operación aporta una observación por cada mes en que estuvo sana dentro del periodo.

## Default

- **Definición:** el default ocurre cuando la operación aparece **por primera vez en calificación E** entre el mes T y el fin del mes T + W.
- **Sin umbral de días de mora:** la definición depende solo de la calificación, no de días de atraso.
- **SaldoDefault:** el saldo de la operación en el mes exacto de esa primera E.
- Si una operación sigue varios meses en E dentro de la ventana, cuenta **una sola vez** por observación de origen.

## Recuperación y LGD

- **Recuperación** = `SaldoDefault − saldo mínimo observado` en los W meses siguientes al default. Si el saldo no bajó, es 0.
- **Importante:** mide la **reducción del saldo** de la operación ya en default, no el cobro en efectivo. La "cura" contable (pasar de E a una calificación sana) **no** cuenta como recuperación, y se descartó a propósito.
- **LGD** (pérdida dado el default) = `1 − Σ recuperación / Σ SaldoDefault`.

## Parámetros por calificación

Para cada calificación y ventana, sumando todas las observaciones del panel:

| Parámetro | Fórmula |
|---|---|
| PD | `Σ SaldoDefault / Σ saldo en T` (ponderada por saldo, no por número de operaciones) |
| LGD | `1 − Σ Recuperación / Σ SaldoDefault` |
| Tasa de pérdida (TasaPE) | `(Σ SaldoDefault − Σ Recuperación) / Σ saldo en T` = PD × LGD |
| TasaP95 / TasaP99 | Percentil 95 / 99 de la tasa simulada por bootstrap |

La calificación **E** entra con default y recuperación en 0: ya está en default y no se le aplica PE.

## Bootstrap (P95 y P99)

- **Qué se remuestrea:** el script R remuestrea, por calificación y ventana, **las observaciones operación-mes del panel**, con reposición y tantas veces como observaciones haya.
- **Iteraciones:** 1000, con semilla 123, así que el resultado es reproducible.
- **Tasa por iteración:** `max(Σ(SaldoDefault − Recuperación) / Σ saldo en T, 0)`, es decir, la tasa de pérdida neta.
- **Resultado:** la distribución de 1000 tasas por calificación. Se guardan los percentiles P0, P0.1, P1, P5, P10, P50, P90, P95, P99, P99.9 y P100.
- Los percentiles ya son tasas de **pérdida neta**: no se les vuelve a multiplicar por la LGD.

## PE al corte

- **EAD (exposición):** el saldo total de cada operación al corte, **sin cartera castigada y sin calificación E**.
- **PE** = `Σ EAD × TasaPE` de su calificación.
- **PD y recuperación del resumen:** son promedios de las tasas por calificación, ponderados por EAD.
- **P95 / P99 en USD** = `Σ EAD_calificación × TasaP95/P99`. Suma los percentiles de cada calificación como si todas tuvieran su peor año a la vez (comonotonía, sin diversificación). Es una cifra **conservadora**.
- **Pérdida inesperada** = `P95 o P99 − PE`.
- **Provisión − PE:** se compara contra la provisión constituida de las mismas operaciones. Positiva significa que la provisión cubre la PE.

## PE por dimensión

- Usa las mismas tasas por calificación, sumadas operación por operación dentro de cada grupo (destino contable, oficina, provincia, género, nivel de estudios…).
- **Exclusión adicional:** además de castigadas y E, **excluye las operaciones con forma de cancelación** en el corte, por lo que el total puede diferir levemente del total de la PE.
- **PD_P y LGD_P del grupo:** son promedios ponderados por EAD. Como un grupo mezcla calificaciones, `EAD × PD_P × LGD_P` no coincide exactamente con la PE del grupo; la diferencia es la covarianza entre PD y LGD dentro del grupo. Solo por calificación la identidad es exacta.

## Distribución de pérdidas

El histograma de la vista de solvencia combina, **iteración por iteración**, las tasas simuladas de cada calificación por su EAD. Como no supone que todas las calificaciones empeoran a la vez, su P99 es **menor** que el P99 sumado del resumen. Las dos cifras son correctas, pero responden a supuestos distintos.

## Validación (backtesting)

- **Validación fuera de muestra (la recomendada):** se toman los meses posteriores a Hasta que ya son maduros. Para cada uno se compara:
  - **esperada:** `Σ saldo × TasaPE`;
  - **observada:** `Σ (SaldoDefault − Recuperación)`;
  - **techo:** `Σ saldo × TasaP99`.
- **Lectura:**
  - **Observada / esperada > 100 %:** el modelo subestimó.
  - **Meses con observada sobre el P99:** son señales de alarma.
  - Los meses se solapan (comparten operaciones), así que **no son pruebas independientes**.
- **El backtesting que trae la API (`GetBackTesting`) es dentro de muestra:** compara los mismos meses con que se calibró y por construcción tiende a coincidir. No sirve como validación.

## Exploración del modelo

- **Para qué sirve:** muestra el panel mensual con saldo, default, recuperación y número de observaciones y de defaults por calificación, para cualquier ventana de 3 a 36 meses.
- **Diferencias con la calibración:**
  - se calcula sobre **toda la historia**;
  - mide la madurez contra el **último corte cargado**, no contra el corte del modelo;
  - no incluye la calificación E.
- **Consecuencia:** recalcular la PD y la LGD del modelo con la exploración puede dar diferencias pequeñas, y más grandes si el histórico se recargó después de calibrar.

## Limitaciones y supuestos

- **Ventana histórica:** la PD se mide en la historia de calibración; supone que el comportamiento futuro se parecerá a ese periodo.
- **Recuperación:** es reducción de saldo dentro de la ventana; las recuperaciones posteriores no se ven.
- **P95/P99 sumados:** son conservadores (sin diversificación). La distribución es menos conservadora.
- **Si el bootstrap falla:** P95 y P99 quedan vacíos (no hay simulación), y la distribución puede mezclar una simulación anterior con saldos nuevos. Revisa `rc_auditoria_perdida vista=modelo`, que indica si hay simulación.
- **Un solo modelo vigente:** recalibrar cambia todas las cifras, incluidas las de cortes pasados.

## Cómo auditar una cifra

1. `rc_auditoria_perdida vista=modelo`: con qué modelo, ventanas y periodo se calculó.
2. `vista=parametros`: tasas por calificación (PD, LGD, TasaPE, P95, P99).
3. `vista=conciliacion`: EAD × TasaPE por calificación frente a la PE reportada.
4. `vista=exploracion`: el panel histórico, con la PD y la LGD recalculadas.
5. `vista=backtesting`: si el modelo acertó fuera de la muestra.
6. `vista=operaciones`: qué operaciones concentran el riesgo P99.
