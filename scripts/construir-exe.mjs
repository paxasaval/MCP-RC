// Genera build/rc-mcp.exe: el servidor y todas sus dependencias dentro de un único
// ejecutable de Windows (Node "Single Executable Application"). El usuario final no
// necesita Node instalado.
// Uso: pnpm exe
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";

mkdirSync("build", { recursive: true });

// 1. Un solo archivo CommonJS (SEA no admite módulos ES ni require de paquetes externos).
await build({
  entryPoints: ["src/index.ts"],
  outfile: "build/rc-mcp.cjs",
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  legalComments: "none",
  // En el ejecutable no hay .env de desarrollo (ver src/index.ts).
  define: { "import.meta.url": "undefined" },
  logLevel: "warning",
});

// 2. Blob de la aplicación.
writeFileSync(
  "build/sea-config.json",
  JSON.stringify({ main: "build/rc-mcp.cjs", output: "build/sea-prep.blob", disableExperimentalSEAWarning: true }),
);
execFileSync(process.execPath, ["--experimental-sea-config", "build/sea-config.json"], { stdio: "inherit" });

// 3. Copia del runtime de Node con el blob inyectado.
copyFileSync(process.execPath, "build/rc-mcp.exe");
execFileSync(
  "pnpm",
  ["dlx", "postject", "build/rc-mcp.exe", "NODE_SEA_BLOB", "build/sea-prep.blob", "--sentinel-fuse", "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2"],
  { stdio: "inherit", shell: true },
);
console.log("\nListo: build/rc-mcp.exe");
