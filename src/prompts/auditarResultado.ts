// Prompt MCP: guía a Claude para auditar un resultado de RC de punta a punta.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

export function register(server: McpServer) {
  server.registerPrompt(
    "auditar_resultado",
    {
      title: "Auditar un resultado de RC",
      description:
        "Recorre cómo se produjo un resultado (pérdida esperada o un caso de renovación encubierta): parámetros, metodología, datos intermedios, conciliación y limitaciones, y lo entrega como informe de auditoría.",
      argsSchema: {
        indicador: z
          .string()
          .describe('Qué auditar, p. ej. "pérdida esperada a 12 meses", "PE de microcrédito" o "caso de renovación 41330".'),
        periodo: z.string().optional().describe('Corte "YYYY-MM" (por defecto el último).'),
      },
    },
    ({ indicador, periodo }) => {
      const corte = periodo ? `del corte ${periodo}` : "del último corte";
      const texto = `Audita el siguiente resultado de RC ${corte}: **${indicador}**.

Sigue este recorrido y cita, para cada cifra, la herramienta de la que sale:

1. **Reproducir el resultado.** Obtén la cifra con la herramienta habitual (rc_perdida_esperada / rc_perdida_por_dimension, o rc_renovaciones_encubiertas vista="detalle" para un caso).
2. **Con qué se calculó.** Para pérdida esperada: rc_auditoria_perdida vista="modelo" (fecha de calibración, periodo, ventanas, si hay simulación). Para un caso: los parámetros de detección que trae el detalle.
3. **Cómo se calcula.** Consulta rc_metodologia con el tema correspondiente; usa la sección específica cuando baste (por ejemplo "Default", "Bootstrap", "Score").
4. **Evidencia.**
   - Pérdida esperada: rc_auditoria_perdida vista="parametros", "exploracion" (PD/LGD recalculadas), "conciliacion" (EAD × tasa vs. PE) y, si hace falta, "operaciones".
   - Renovaciones: revisa en el detalle que cada madre cumpla las reglas de emparejamiento, que el patrón coincida con su condición y que la suma de pesos dé el score.
5. **Validación.** Para pérdida esperada: rc_auditoria_perdida vista="backtesting" (fuera de muestra) y, si aplica, "distribucion".
6. **Limitaciones y supuestos** relevantes, tomados de la metodología (no los inventes).

Entrega un informe en español con: **Objetivo**, **Alcance** (corte, ventana, filtros), **Criterios** (metodología aplicada, en pocas líneas), **Evidencia** (tablas breves con su fuente), **Conclusiones** (qué se pudo verificar ✓, qué no cuadra ≠ y su causa probable) y **Limitaciones**. No afirmes nada que las herramientas no hayan devuelto; si algo no se pudo verificar, dilo.`;
      return { messages: [{ role: "user", content: { type: "text", text: texto } }] };
    },
  );
}
