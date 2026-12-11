# Matriz de transición

> Versión 1.0 · 2026-10-23 · Estado: **pendiente de revisión del área de riesgo**
> Verificado contra `sp_matrizTransicion` opción `G` (2026-08-26).

## Cómo se arma

- **Filas:** cada operación con saldo en el **corte inicial** se ubica por su calificación SEPS inicial (A1…E).
- **Columnas:** se busca la misma operación en el **corte final** y se ubica por su calificación final.
- **Valor de cada celda:** es el **saldo inicial** de las operaciones que hicieron esa transición.
- **Universo:** aplica los filtros elegidos (oficina, producto, destino, origen, asesor, tipo de crédito).

## Casos especiales del corte final

| Situación de la operación en el corte final | Se clasifica como |
|---|---|
| No aparece | Cancelado |
| Saldo = 0 | Cancelado |
| Tiene forma de cancelación | Cancelado |
| Sin calificación pero con saldo | E |

## Lecturas

El orden de riesgo es A1 < A2 < A3 < B1 < B2 < C1 < C2 < D < E.

| Lectura | Significado |
|---|---|
| Contención | Saldo que terminó en la **misma** calificación |
| Recuperación | Saldo que pasó a una calificación **mejor** |
| Deterioro | Saldo que pasó a una calificación **peor** |
| Cancelado | Saldo de operaciones canceladas en el periodo |

Los porcentajes de cada fila se expresan sobre el saldo inicial de esa calificación.

## Advertencias

- **Inicio contra fin:** la matriz compara solo esos dos cortes; no ve lo que pasó en los meses intermedios. Una operación que empeoró y volvió a su calificación cuenta como contención.
- **Operaciones nuevas:** las otorgadas después del corte inicial no están en las filas; aparecen como "nuevos" en los KPIs del flujo.
