# Eficiencia del score

> Versión 1.0 · 2026-10-23 · Estado: **pendiente de revisión del área de riesgo**
> Verificado contra `sp_analisisEficienciaScore` (2026-09-29).

## Qué score se evalúa

El **score de buró al momento de la originación** (`ScoreBuroOrigen` del anexo de cartera). No evalúa un score interno. Si la cooperativa no cargó ese campo, el análisis queda vacío.

## Bueno y malo

Se toman los créditos desembolsados entre las fechas Desde y Hasta, y se observa su mora durante los meses del horizonte posteriores a Hasta.

| Configuración | Es "malo" si… |
|---|---|
| Solo mora máxima | Máximo de días de mora > umbral |
| Solo mora promedio | Promedio de días de mora > umbral |
| Ambas, criterio AND | Supera los dos umbrales |
| Ambas, criterio OR | Supera cualquiera de los dos |
| Ambos umbrales en 0 | Se usa mora máxima > 30 |

## Deciles y métricas

- **Deciles:** los créditos se ordenan por score y se reparten en N grupos de igual tamaño. El grupo 1 tiene el score más bajo.
- **Por grupo:** clientes, buenos, malos, % de malos en el grupo y odds (buenos por cada malo).
- **KS:** la máxima distancia entre la distribución acumulada de buenos y la de malos. Cuanto mayor, mejor separa el score.
- **Gini:** entre 0 y 1. Por encima de aproximadamente 0,4 se considera buena discriminación.
- **Equilibrar (opcional):** submuestreo 50/50 de buenos y malos. Es determinista: la misma consulta da siempre la misma muestra.

## Advertencias

Un score que discrimina bien concentra los malos en los primeros deciles. Si la tasa de malos no baja al subir el score, el score no está aportando información.
