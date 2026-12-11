// Recurso rc://glosario: definiciones que Claude puede leer para interpretar
// correctamente las respuestas de las herramientas rc_*. Fuentes: frontend de RC
// (vistas y docs/) y respuestas reales de la API.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

const GLOSARIO = `# Glosario de Riesgo Crediticio (RC)

## Fechas y periodos
- **Corte**: fecha de cierre mensual de la cartera (último día del mes). Las herramientas reciben el mes como "YYYY-MM".
- **Corte B11**: mes con balance contable B11 cargado. Lo usan el cuadre de cartera y el resultado del ejercicio.
- Internamente RC guarda las fechas como días transcurridos desde 1950-01-01; las herramientas ya hacen la conversión.

## Morosidad
- **Días de mora**: días de atraso de una operación. El umbral habitual es 30: una operación con 30 o más días de atraso está "en mora" (en cosechas y límites se usa estrictamente más de 30). Las herramientas aceptan otros umbrales (15, 60, 90…).
- **Saldo total**: capital pendiente de la cartera vigente al corte (USD).
- **Saldo en riesgo**: parte vencida + parte que no devenga intereses de las operaciones en mora (no incluye la parte por vencer).
- **Morosidad normal** = saldo en riesgo / saldo total (%).
- **Cartera castigada**: saldo dado de baja contablemente por incobrable.
- **Morosidad ajustada** = saldo en riesgo ajustado / (saldo total + castigado). Incluye los castigos, así que siempre es mayor o igual que la normal y no "mejora" al castigar.
- **Vencido**: parte del saldo con cuotas impagas que superaron los días de gracia.
- **pp (puntos porcentuales)**: diferencia entre dos porcentajes (de 7.12 % a 7.21 % = +0.09 pp).

## Calificaciones de riesgo (escala SEPS)
- **A1, A2, A3**: riesgo normal.
- **B1, B2**: riesgo potencial.
- **C1, C2**: riesgo deficiente.
- **D**: dudoso recaudo.
- **E**: pérdida.
Los rangos de días de mora de cada calificación dependen del segmento de crédito (consumo, microcrédito, inmobiliario, productivo) según la norma de la SEPS.

## Destino contable y origen
- **Destino contable**: segmento de crédito de la SEPS (consumo, microcrédito, inmobiliario, productivo) y sus variantes refinanciado o reestructurado.
- **Origen**: cómo nació la operación (original, renovada, refinanciada, reestructurada).

## Cosechas (análisis vintage)
- **Cosecha o cohorte**: conjunto de créditos desembolsados en un mismo periodo (mes, trimestre, semestre o año).
- **Madurez (M1, M3, M6, M12…)**: meses transcurridos desde el desembolso. M6 de la cosecha 2025-03 es su situación en 2025-09.
- **Prevalencia (PRE)**: % del saldo desembolsado de la cohorte que está en mora en cada madurez. Es la vista general de cosechas.
- **Deterioro inicial (IPP)**: mide la primera caída en mora de la cohorte. Puede no estar disponible en todas las instituciones.
- **LI / LS**: límites inferior y superior de mora por madurez. Por defecto LI = media y LS = media + una desviación estándar de las cosechas históricas. Por debajo de LI el riesgo es bajo; por encima de LS, alto.
- **Apetito (riesgo temprano)**: curva de mora de cosechas de referencia ya maduras. El **análisis** son las cosechas recientes. Hay **alerta** cuando la mora del análisis supera al apetito a la misma antigüedad.

## Matriz de transición
- Muestra cómo migra el saldo entre calificaciones de un corte inicial a uno final. Las filas son la calificación inicial y las columnas, la final.
- **Contención**: saldo que se mantiene en su calificación.
- **Deterioro**: saldo que pasa a una calificación de mayor riesgo.
- **Recuperación**: saldo que mejora de calificación.
- **Cancelado**: saldo que se pagó o canceló en el periodo.
- **Nuevos**: saldo de operaciones desembolsadas después del corte inicial.
- **Amortizado**: reducción de saldo por pagos de cuotas.

## Pérdida esperada (PE)
- **EAD (exposición al default)**: saldo expuesto al corte (USD).
- **PD (probabilidad de default)**: probabilidad de que el saldo caiga en default dentro de la ventana. PD = saldo que entró en default / saldo al inicio.
- **LGD (pérdida dado el default)**: parte del saldo en default que no se recupera. LGD = 1 − recuperación / saldo en default.
- **PE = EAD × PD × LGD** (USD).
- **Ventanas del modelo**: CA = corta (3, 6 o 9 meses), 12 = 12 meses, PA = larga (18, 24 o 36 meses). La ventana de 12 meses es la referencia habitual.
- **P95 / P99**: percentiles de la distribución de pérdidas simulada por bootstrap (1.000 iteraciones).
- **Pérdida inesperada**: percentil (95 o 99) menos la PE. Es el colchón de capital por encima de lo esperado.
- **Provisión − PE**: positiva = la provisión constituida cubre la pérdida esperada; negativa = déficit.

## Recuperación
- **% de recuperación**: parte del saldo en mora que se recuperó en el periodo.
- **Costo por riesgo**: pérdida asociada al saldo no recuperado (USD).
- **Tipo de cancelación**: agrupación de la recuperación según el origen de la operación.

## Contabilidad y resultados
- **B11**: balance contable mensual que se reporta a la SEPS.
- **C02**: estructura de operaciones de cartera que se reporta a la SEPS.
- **Cuadre**: verificación de que el saldo de C02 coincide con las cuentas contables del B11.
- **ICC (índice de calidad de cartera)**: indicador que calcula el resultado del ejercicio de RC (ICC real y anualizado). Se compara con la capacidad máxima de riesgo.
- **Capacidad máxima de riesgo**: indicador del resultado del ejercicio contra el que se contrasta el ICC. La línea "Diferencia" es capacidad − ICC.

## Score y renovaciones
- **KS (Kolmogorov-Smirnov)**: máxima separación entre las distribuciones acumuladas de buenos y malos pagadores. Cuanto mayor, mejor discrimina el score.
- **Gini** (0–1): poder de discriminación del score. Por encima de 0.4 se considera bueno.
- **Odds**: buenos por cada malo en un tramo de score.
- **Renovación encubierta**: crédito nuevo que cancela uno o más créditos anteriores del mismo socio (las **madres**) sin declararse como refinanciamiento. Lo usual es que ocurra cuando la operación anterior estaba en mora o cerca de estarlo.
- **Score de detección (0–100) y banda**: A = alta probabilidad de renovación encubierta, M = media, B = baja.
- **Dinero fresco**: parte del monto nuevo que no se usó para cancelar las madres.
- **Gestionable**: caso vivo que aún puede derivarse a gestión.
`;

export function register(server: McpServer) {
  server.registerResource(
    "glosario",
    "rc://glosario",
    {
      title: "Glosario de Riesgo Crediticio",
      description:
        "Definiciones de los indicadores de RC: morosidad normal y ajustada, calificaciones SEPS, cosechas y madurez, matriz de transición, pérdida esperada (PD, LGD, EAD), recuperación, ICC, score y renovaciones encubiertas.",
      mimeType: "text/markdown",
    },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: GLOSARIO }] }),
  );
}
