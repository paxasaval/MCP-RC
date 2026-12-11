# Renovaciones encubiertas

> Versión 1.0 · 2026-10-23 · Estado: **pendiente de revisión del área de riesgo**
> Verificado contra el código de la BD `idce_creditrisk_milagrosa`: `sp_RenovacionEncubierta_CargaInicial` (2026-08-04), tabla `RenovacionEncubierta_Enlace` (columnas calculadas), `vw_RenovacionEncubierta_Caso` (2026-08-14), tabla `RenovacionEncubierta_ScoreParam`.
> Pesos y umbrales de banda se leen de la tabla de parámetros y pueden cambiar por cooperativa y por calibración. Los pesos que se aplicaron a un caso concreto aparecen en su detalle (`rc_renovaciones_encubiertas vista=detalle`).

## Qué se busca

- **Qué es:** un crédito nuevo (la **hija**) que cancela uno o más créditos anteriores del mismo socio (las **madres**) antes de su vencimiento, sin declararse como refinanciamiento o reestructuración.
- **Por qué importa:** puede ocultar mora y mejorar artificialmente la calificación.
- **Es un indicio, no un veredicto:** el resultado es una lista de **casos con indicios**. Puede tratarse de una novación legítima, una consolidación autorizada, una coincidencia o un error de datos. La reclasificación la decide el analista, nunca el algoritmo.

## Detección: madres e hijas

Una corrida de detección usa cuatro parámetros, que quedan guardados con cada par para trazabilidad:

| Parámetro | Valor por defecto | Regla |
|---|---|---|
| Días antes del vencimiento | 60 | La madre se canceló **más de N días antes** de su vencimiento contractual |
| Ventana antes | 15 | La hija pudo concederse hasta N días **antes** de cancelar la madre |
| Ventana después | 45 | …o hasta N días **después** |
| Mismo mes | Sí | Cancelación y concesión deben caer en el **mismo mes calendario** |

**Condiciones para emparejar una madre con una hija:**
- mismo socio (identificación);
- operaciones distintas;
- la concesión de la hija cae dentro de la ventana alrededor de la cancelación de la madre;
- **monto de la hija ≥ saldo de la madre antes de cancelarse**;
- mismo mes calendario, si así se configuró.

Se guardan **todos** los pares (sin forzar 1 a 1), para no perder consolidaciones ni divisiones.

**Datos de la madre:**
- **Saldo antes de cancelar:** el del último corte con saldo.
- **Mora M0:** días de mora en ese corte.
- **Mora M1:** días de mora en el corte anterior.
- **Mora máxima histórica:** la mayor mora de toda la vida de la operación.

## Campos derivados

| Campo | Fórmula |
|---|---|
| Saldo total de madres | Suma de los saldos antes de cancelar de todas las madres de la hija |
| Dinero fresco | `Monto de la hija − saldo total de madres` (lo que el socio recibió de verdad) |
| % refinanciado | `Saldo total de madres / monto de la hija × 100` |
| Días de anticipación | `Vencimiento contractual de la madre − fecha de cancelación` |
| Días entre cancelación y concesión | `Concesión de la hija − cancelación de la madre`, **con signo**: negativo = la hija se concedió **antes** de cancelar la madre (más sospechoso) |
| Grupo inflado | % refinanciado > 100: emparejamiento dudoso. Es una alerta de calidad del emparejamiento, **no** suma al score |

## Patrón de detección

Se evalúa por par, en este orden, y la hija toma **el patrón más crítico** de sus pares:

| Prioridad | Patrón | Condición |
|---|---|---|
| 1 | CURACION_PREVIA | Mora M0 = 0 **y** mora M1 > 0 (se puso al día justo antes de renovar) |
| 2 | MORA_VISIBLE_M0 | Mora M0 > 0 (se canceló estando en mora) |
| 3 | ROLLOVER_CON_HISTORIAL | % refinanciado ≥ 95 **y** mora máxima histórica > 30 |
| 4 | ROLLOVER_PURO | % refinanciado ≥ 95 |
| 5 | SIN_SENAL | Ninguna de las anteriores |

Por defecto la bandeja muestra prioridades 1 a 4. Los SIN_SENAL son la gran mayoría y suelen ser ruido.

## Topología

| Tipo | Regla |
|---|---|
| SIMPLE | Una madre, una hija |
| CONSOLIDACION | Varias madres para una hija |
| DIVISION | Una madre para varias hijas |
| MIXTO | Varias madres y varias hijas cruzadas |

La hija toma el tipo **más específico** de sus pares (MIXTO > CONSOLIDACION > DIVISION > SIMPLE).

## Score (0–100) y banda

`score bruto = peso base del patrón + Σ (indicador activado × su peso)`

El score bruto se **recorta a [0, 100]** y la banda se decide sobre el score recortado.

**Umbrales de los indicadores** (fijos en el código):

| Indicador | Se activa si… |
|---|---|
| SIN_DINERO_FRESCO | Dinero fresco ≤ 0 |
| FRESCO_MARGINAL | Dinero fresco > 0 y < 10 % del saldo de las madres |
| COBERTURA_TOTAL | % refinanciado ≥ 95 |
| COBERTURA_ALTA | % refinanciado ≥ 80 y < 95 |
| DESEMBOLSO_PREVIO | La hija se concedió antes de cancelar alguna madre (días < 0) |
| ANTICIPACION_FUERTE | Alguna madre se canceló ≥ 550 días antes de su vencimiento. El 550 es el percentil 75 de Milagrosa y debe recalibrarse por cooperativa |
| RECURRENCIA | La hija es a su vez madre de otro par (se volvió a renovar) |
| CADENA_INICIAL / MEDIA / PROFUNDA | Generación del grupo = 1 / 2 / ≥ 3 (excluyentes entre sí) |
| SOCIO_REINCIDENTE | El socio tiene 2 o más hijas detectadas |
| MORA_HISTORICA_ALTA | Mora máxima histórica entre las madres ≥ 60 días |
| TOPOLOGIA_NO_SIMPLE | El tipo de enlace no es SIMPLE |
| DECLARADA_CONTABLE (resta) | La hija se registró con destino contable refinanciado o reestructurado (IDs 9–12) |
| DECLARA_PREDECESORA (resta) | La hija tiene poblado el número de operación anterior |

**Dónde están los pesos:** en la tabla de parámetros. Solo cuentan los activos; los anteriores quedan inactivos como historial, para poder reconstruir con qué pesos se calculó un score antiguo.

**Bandas:** A si score ≥ `BANDA_ALTA_DESDE`; M si score ≥ `BANDA_MEDIA_DESDE`; si no, B. Los cortes también vienen de la tabla de parámetros.

**Precondición:** si la tabla de grupos no está cargada, los indicadores de cadena no se activan y el score se **subestima sin aviso**.

## Calibración del score

Los pesos se recalibran por cooperativa, cada seis meses o cuando cambian los parámetros de detección. El procedimiento:
1. Revisar la volumetría por patrón.
2. Medir con qué frecuencia se activa cada indicador. Un indicador que se activa en más del 40 % de los casos no discrimina.
3. Ajustar los umbrales con percentiles de los datos.
4. Simular la distribución de bandas. La meta aproximada es A 8–20 %, M 40–60 % y B 25–45 % de los casos gestionables.

## Cómo auditar un caso

`rc_renovaciones_encubiertas vista=detalle operacion=<número>` muestra:
- los parámetros de detección de la corrida;
- cada madre comprobada contra las reglas de emparejamiento;
- la condición del patrón evaluada con los valores del caso;
- el desglose del score (base + pesos = bruto → recorte → banda).

`vista=patrones` muestra los patrones con su prioridad y los cortes disponibles.
