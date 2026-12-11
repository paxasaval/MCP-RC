# Morosidad

> Versión 1.0 · 2026-10-23 · Estado: **pendiente de revisión del área de riesgo**
> Verificado contra `sp_morosidadAjustada` opción `SM` (2026-09-14), que alimenta el resumen de morosidad (`rc_resumen_morosidad`).

## Qué operaciones están "en mora"

Una operación está en mora si sus **días de mora son mayores o iguales al umbral** elegido (por defecto 30). Se toma la cartera con saldo al corte y se **excluyen las operaciones canceladas en ese mismo mes** (con forma de cancelación).

## Indicadores

| Indicador | Fórmula |
|---|---|
| Saldo total | Saldo de todas las operaciones con saldo al corte |
| Saldo en riesgo | **Vencido + no devenga intereses** de las operaciones en mora. **No** incluye la parte por vencer |
| Morosidad normal | `Saldo en riesgo / saldo total × 100` |
| Castigado | Cartera castigada de las operaciones en mora |
| Saldo en riesgo ajustado | `Saldo en riesgo + castigado` |
| Morosidad ajustada | `(Saldo en riesgo + castigado) / (saldo total + castigado) × 100` |
| Operaciones | Número de operaciones **en mora** (no el total de la cartera) |

## Advertencias

- **Por qué la ajustada no baja al castigar:** devuelve los castigos al numerador y al denominador, así que no "mejora" cuando se castiga cartera.
- **Otras fórmulas en el sistema:** en `sp_man_historicoCartera` hay series que calculan la ajustada dividiendo solo por el saldo total (sin sumar el castigado al denominador). Si dos pantallas muestran ajustadas distintas para el mismo mes, esa es la causa probable (registrado en pendientes de backend).
- **Origen de la fórmula de los ranking:** los ranking por dimensión y por segmento usan sus propios SP, con la misma idea de saldo en riesgo, pero no se verificaron línea por línea en esta versión.
