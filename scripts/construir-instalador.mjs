// Compila el instalador de Windows con Inno Setup a partir de build/rc-mcp.exe.
// Uso: pnpm instalador -- --cooperativa COCA --api http://... --sso http://... --institucion 12019
// Sin argumentos usa los valores por defecto de extension/manifest.json.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const manifest = JSON.parse(readFileSync("extension/manifest.json", "utf8"));
const arg = (nombre, porDefecto) => {
  const i = process.argv.indexOf(`--${nombre}`);
  return i >= 0 ? process.argv[i + 1] : porDefecto;
};

const valores = {
  AppVersion: manifest.version,
  Cooperativa: arg("cooperativa", "Generico"),
  ApiUrl: arg("api", manifest.user_config.api_url.default),
  SsoUrl: arg("sso", manifest.user_config.sso_url.default),
  Institucion: arg("institucion", String(manifest.user_config.institucion_id.default)),
};

const candidatos = [
  process.env.ISCC,
  join(process.env.LOCALAPPDATA ?? "", "Programs", "Inno Setup 6", "ISCC.exe"),
  "C:/Program Files (x86)/Inno Setup 6/ISCC.exe",
  "C:/Program Files/Inno Setup 6/ISCC.exe",
].filter(Boolean);
const iscc = candidatos.find((c) => existsSync(c));
if (!iscc) throw new Error("No se encontró Inno Setup 6 (ISCC.exe). Instálalo con: winget install JRSoftware.InnoSetup");
if (!existsSync("build/rc-mcp.exe")) throw new Error("Falta build/rc-mcp.exe: ejecuta antes pnpm exe");

execFileSync(iscc, [...Object.entries(valores).map(([k, v]) => `/D${k}=${v}`), "instalador/rc-mcp.iss"], { stdio: "inherit" });
console.log(`\nListo: dist-instalador/RC-IA-Instalador-${valores.Cooperativa}-${valores.AppVersion}.exe`);
console.log(valores);
