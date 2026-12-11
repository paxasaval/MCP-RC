// Convierte docs/metodologias/*.md en un módulo TypeScript para que los textos
// viajen dentro del servidor (dist y extensión .mcpb) sin leer archivos en tiempo
// de ejecución. Lo ejecutan build, dev, probar, inspector y empaquetar.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const dir = "docs/metodologias";
const textos = Object.fromEntries(
  readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => [f.replace(/\.md$/, ""), readFileSync(`${dir}/${f}`, "utf8").replace(/\r\n/g, "\n")]),
);
writeFileSync(
  "src/metodologias/textos.ts",
  `// GENERADO por scripts/generar-metodologias.mjs desde docs/metodologias. No editar a mano.\nexport const TEXTOS: Record<string, string> = ${JSON.stringify(textos, null, 2)};\n`,
);
console.error(`metodologías generadas: ${Object.keys(textos).join(", ")}`);
