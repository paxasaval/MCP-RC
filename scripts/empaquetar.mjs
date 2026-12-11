// Genera la extensión de Claude Desktop (.mcpb).
// 1) Junta el servidor y sus dependencias en un único archivo con esbuild.
// 2) Lo copia junto al manifest en extension/ y empaqueta con la CLI oficial de mcpb.
// Uso: pnpm empaquetar  → dist-ext/RC-Riesgo-Crediticio.mcpb
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";

const manifest = JSON.parse(readFileSync("extension/manifest.json", "utf8"));

await build({
  entryPoints: ["src/index.ts"],
  outfile: "extension/server/index.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node18",
  minify: false,
  legalComments: "none",
  // Algunas dependencias usan require() dentro del bundle ESM.
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
console.log("servidor empaquetado en extension/server/index.mjs");

mkdirSync("dist-ext", { recursive: true });
const salida = "dist-ext/RC-Riesgo-Crediticio.mcpb";
// La CLI de mcpb se descarga con pnpm dlx; shell:true para resolver pnpm.cmd en Windows.
execFileSync("pnpm", ["dlx", "@anthropic-ai/mcpb", "pack", "extension", salida], { stdio: "inherit", shell: true });
console.log(`\nListo: ${salida} (versión ${manifest.version})`);
