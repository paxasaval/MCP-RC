# Cosechas (análisis vintage)

> Versión 1.0 · 2026-10-23 · Estado: **pendiente de revisión del área de riesgo**
> Verificado contra `sp_man_LimitesCosecha` (2025-12-26) para la matriz de prevalencia y los límites LI/LS. La matriz que muestra `rc_cosechas` sale de `sp_cosechas2` y de las funciones `ParaCosecha*`: **pendiente de verificar línea por línea**.

## Conceptos

- **Cohorte o cosecha:** créditos desembolsados en un mismo mes (o trimestre, semestre o año).
- **Madurez (antigüedad, M1…Mn):** meses entre el desembolso y la fecha de corte observada.

## Prevalencia (PRE)

Para cada cohorte y madurez:

`Prevalencia (%) = saldo total de las operaciones de la cohorte con días de mora > umbral en ese mes / monto colocado de la cohorte × 100`

- **Numerador:** se toma la foto de fin de mes de cada operación.
- **Denominador:** es el **monto desembolsado** de la cohorte, no su saldo vivo.
- **Umbral:** en este cálculo la mora es **estrictamente mayor** que el umbral; en morosidad es mayor o igual.

## Límites LI / LS

Se calculan por madurez sobre las cohortes desde la fecha de inicio elegida:

- **LI (límite inferior)** = media de la prevalencia de todas las cohortes a esa madurez. El código indica que se usa la media "por ajuste", en lugar de `media − Z·σ`.
- **LS (límite superior)** = `media + Z × desviación estándar`, con **Z = 2 por defecto**.
- **Semáforo:** bajo si ≤ LI; medio si ≤ LS; alto si supera LS.
- **Límites personalizados:** el usuario puede guardar los suyos; la herramienta muestra los vigentes.

## Advertencias

- **Cohortes recientes:** solo tienen las primeras madureces; las demás aparecen vacías.
- **Mismo umbral:** los límites dependen del umbral de mora y del periodo de cohortes con que se generaron. Compara siempre con el mismo umbral.
