// Registro del servidor en las apps de IA del usuario (Claude Desktop, Cursor).
// Fusiona la entrada en su archivo de configuración sin tocar los demás servidores
// y deja una copia .bak la primera vez.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const NOMBRE = "rc-riesgo-crediticio";
export type Cliente = "claude" | "cursor";

const appData = () => process.env.APPDATA ?? join(process.env.USERPROFILE ?? "", "AppData", "Roaming");
const localAppData = () => process.env.LOCALAPPDATA ?? join(process.env.USERPROFILE ?? "", "AppData", "Local");

/**
 * Archivos de configuración de cada app. Claude Desktop cambió de ubicación según la versión:
 *  - versiones actuales: %LOCALAPPDATA%\Claude-Data\claude_<id>\ (la que abre Configuración → Desarrollador);
 *  - instalador clásico: %APPDATA%\Claude\;
 *  - Microsoft Store antigua: la copia virtualizada en Packages\Claude_<id>\LocalCache\Roaming\Claude\.
 * Se escribe en todas las que existan para cubrir cualquier versión.
 */
export function archivosDe(cliente: Cliente): string[] {
  if (cliente === "cursor") return [join(process.env.USERPROFILE ?? "", ".cursor", "mcp.json")];
  const rutas: string[] = [];
  const datos = join(localAppData(), "Claude-Data");
  if (existsSync(datos)) {
    for (const d of readdirSync(datos, { withFileTypes: true }).filter((e) => e.isDirectory() && /^claude/i.test(e.name))) {
      rutas.push(join(datos, d.name, "claude_desktop_config.json"));
    }
  }
  rutas.push(join(appData(), "Claude", "claude_desktop_config.json"));
  const paquetes = join(localAppData(), "Packages");
  if (existsSync(paquetes)) {
    for (const p of readdirSync(paquetes).filter((n) => n.startsWith("Claude_"))) {
      rutas.push(join(paquetes, p, "LocalCache", "Roaming", "Claude", "claude_desktop_config.json"));
    }
  }
  return rutas;
}

function leer(archivo: string): { mcpServers?: Record<string, unknown> } & Record<string, unknown> {
  if (!existsSync(archivo)) return {};
  const texto = readFileSync(archivo, "utf8").replace(/^﻿/, "").trim();
  return texto ? JSON.parse(texto) : {};
}

function escribir(archivo: string, config: Record<string, unknown>) {
  if (existsSync(archivo) && !existsSync(`${archivo}.bak`)) copyFileSync(archivo, `${archivo}.bak`);
  mkdirSync(dirname(archivo), { recursive: true });
  writeFileSync(archivo, JSON.stringify(config, null, 2) + "\n", "utf8");
}

/** Barras normales: algunas apps rompen las rutas de Windows con barras invertidas al lanzar el proceso. */
const rutaEjecutable = () => process.execPath.replace(/\\/g, "/");

export function registrar(cliente: Cliente): string[] {
  const hechos: string[] = [];
  for (const archivo of archivosDe(cliente)) {
    const config = leer(archivo);
    config.mcpServers = { ...(config.mcpServers ?? {}), [NOMBRE]: { command: rutaEjecutable(), args: [] } };
    escribir(archivo, config);
    hechos.push(archivo);
  }
  return hechos;
}

export function desregistrar(cliente: Cliente): string[] {
  const hechos: string[] = [];
  for (const archivo of archivosDe(cliente)) {
    if (!existsSync(archivo)) continue;
    const config = leer(archivo);
    if (!config.mcpServers || !(NOMBRE in config.mcpServers)) continue;
    delete config.mcpServers[NOMBRE];
    escribir(archivo, config);
    hechos.push(archivo);
  }
  return hechos;
}
