import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { RcError } from "../api/errores.js";
import { TEXTOS } from "../metodologias/textos.js";
import { manejar } from "../utils/formato.js";

export const TEMAS = [
  "indice",
  "perdida_esperada",
  "renovaciones_encubiertas",
  "morosidad",
  "cosechas",
  "matriz_transicion",
  "eficiencia_score",
] as const;

/** Títulos de sección (## …) de un documento. */
const secciones = (texto: string) => [...texto.matchAll(/^## (.+)$/gm)].map((m) => m[1].trim());

const normalizar = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Cabecera del documento (título y bloque de verificación) + la sección pedida. */
function extraerSeccion(texto: string, seccion: string): string {
  const cabecera = texto.split(/^## /m)[0].trim();
  const bloques = texto.split(/^(?=## )/m).slice(1);
  const buscada = normalizar(seccion);
  const bloque = bloques.find((b) => normalizar(b.split("\n")[0].replace(/^## /, "")).includes(buscada));
  if (!bloque) {
    throw new RcError(`No existe la sección "${seccion}". Secciones disponibles: ${secciones(texto).join(" · ")}.`);
  }
  return `${cabecera}\n\n${bloque.trim()}`;
}

export function register(server: McpServer) {
  server.registerTool(
    "rc_metodologia",
    {
      title: "Metodología de cálculo de RC",
      description:
        "Explica CÓMO calcula RC sus indicadores, según el código que ejecuta el cálculo (procedimientos de la base y script de " +
        "simulación), con fórmulas, reglas, exclusiones y limitaciones. Úsala cuando el usuario pregunte cómo se obtuvo un " +
        "resultado, qué significa un indicador o para auditar una cifra. Temas: pérdida esperada (PD, LGD, bootstrap, P95/P99, " +
        "backtesting), renovaciones encubiertas (detección, patrones, score), morosidad, cosechas, matriz de transición y " +
        "eficiencia del score. Empieza por tema='indice' si no sabes cuál aplica. Para la evidencia con datos en vivo usa " +
        "rc_auditoria_perdida o rc_renovaciones_encubiertas con vista='detalle'.",
      inputSchema: {
        tema: z.enum(TEMAS).describe("Metodología a consultar. 'indice' lista los temas y lo que aún no está documentado."),
        seccion: z
          .string()
          .optional()
          .describe("Devuelve solo esa sección del tema (por ejemplo 'Bootstrap', 'Default', 'Score'). Sin valor, el documento completo."),
      },
    },
    manejar(async ({ tema, seccion }) => {
      const texto = TEXTOS[tema];
      if (!texto) throw new RcError(`Metodología "${tema}" no disponible en esta versión del servidor.`);
      if (seccion) return extraerSeccion(texto, seccion);
      const lista = secciones(texto);
      return lista.length ? `${texto}\n\n---\nSecciones: ${lista.join(" · ")}` : texto;
    }),
  );

  // Los mismos textos como recursos, para los clientes que permiten adjuntarlos.
  for (const tema of TEMAS) {
    server.registerResource(
      `metodologia-${tema}`,
      `rc://metodologia/${tema}`,
      {
        title: `Metodología RC: ${tema.replace(/_/g, " ")}`,
        description: "Metodología de cálculo verificada contra el código de RC.",
        mimeType: "text/markdown",
      },
      async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: TEXTOS[tema] ?? "" }] }),
    );
  }
}
