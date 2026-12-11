// Prompt MCP: una plantilla que el usuario elige en Claude (p. ej. desde el menú
// de prompts) y que guía a Claude para encadenar varias herramientas rc_*.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

export function register(server: McpServer) {
  server.registerPrompt(
    "informe_mensual_cartera",
    {
      title: "Informe mensual de cartera",
      description:
        "Genera el informe mensual de calidad de cartera: resumen de morosidad, dónde se concentra el deterioro, cosechas, migración de calificaciones y límites aprobados.",
      argsSchema: {
        periodo: z.string().optional().describe('Mes del informe "YYYY-MM". Si se omite, el último corte cargado.'),
        dias_mora: z.string().optional().describe("Umbral de días de mora (por defecto 30)."),
      },
    },
    ({ periodo, dias_mora }) => {
      const mes = periodo ? `el corte ${periodo}` : "el último corte cargado";
      const dias = dias_mora && /^\d+$/.test(dias_mora) ? Number(dias_mora) : 30;
      const texto = `Prepara el informe mensual de calidad de cartera para ${mes}, con umbral de mora de ${dias} días, usando las herramientas de RC en este orden:

1. **Resumen**: llama a \`rc_resumen_morosidad\`${periodo ? ` con periodo="${periodo}"` : ""} y dias_mora=${dias}. Anota el saldo, la mora normal y la ajustada, y su variación mensual y anual en pp.
2. **Dónde está el deterioro**: llama a \`rc_morosidad_por_dimension\` con dimension="oficina" y luego con dimension="destino_contable". Elige la dimensión y el valor con mayor deterioro (mayor mora o mayor participación en la mora total) y repite esa dimensión con desglose=true.
3. **Perfil del socio**: llama a \`rc_mora_por_segmento\` con el segmento más relevante para el hallazgo anterior (por ejemplo "producto", "edad" o "buro").
4. **Cosechas**: llama a \`rc_cosechas\` con los valores por defecto. Señala las cohortes que superan el límite superior (LS) a la misma madurez.
5. **Migración**: llama a \`rc_matriz_transicion\` entre el corte de hace 3 meses y el del informe. Destaca el deterioro de A1 y las calificaciones con mayor % que empeora.
6. **Límites**: llama a \`rc_limites_riesgo\` para mora_normal y para mora_ajustada. Indica en qué nivel está la institución.

Si una herramienta devuelve un error, menciónalo en una línea y continúa con las demás. Si dudas de algún término, consulta el recurso rc://glosario.

Redacta el informe en español con estas secciones: **Resumen ejecutivo** (3–5 viñetas con cifras), **Morosidad**, **Concentración del riesgo**, **Cosechas**, **Migración de calificaciones**, **Límites** y **Recomendaciones**. Usa USD para los montos, % para las tasas y pp para las variaciones. No inventes cifras: usa solo las que devuelvan las herramientas.`;
      return { messages: [{ role: "user", content: { type: "text", text: texto } }] };
    },
  );
}
