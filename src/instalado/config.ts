// Configuración del servidor instalado con el .exe: config.json junto a rc-mcp.exe,
// con la contraseña cifrada por DPAPI. Se carga en las mismas variables RC_* que usan
// el .env de desarrollo y la extensión .mcpb, así el resto del servidor no cambia.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { cifrar, descifrar } from "./dpapi.js";

export interface ConfigInstalada {
  apiUrl: string;
  ssoUrl: string;
  institucionId: number;
  productoId?: number;
  usuario: string;
  claveCifrada: string;
}

/** config.json vive junto al ejecutable (carpeta de instalación del usuario). */
export const rutaConfig = () => process.env.RC_CONFIG ?? join(dirname(process.execPath), "config.json");

export async function guardarConfig(datos: Omit<ConfigInstalada, "claveCifrada"> & { clave: string }, ruta = rutaConfig()) {
  const { clave, ...resto } = datos;
  const config: ConfigInstalada = { ...resto, claveCifrada: await cifrar(clave) };
  writeFileSync(ruta, JSON.stringify(config, null, 2), "utf8");
  return ruta;
}

/**
 * Si no hay configuración por variables de entorno y existe config.json, la carga.
 * Un fallo al descifrar se guarda en RC_ERROR_CONFIG para mostrarlo al usar una herramienta.
 */
export async function cargarConfigInstalada(): Promise<void> {
  if (process.env.RC_API_URL || process.env.RC_API_TOKEN) return;
  const ruta = rutaConfig();
  if (!existsSync(ruta)) return;
  try {
    const c = JSON.parse(readFileSync(ruta, "utf8")) as ConfigInstalada;
    process.env.RC_API_URL = c.apiUrl;
    process.env.RC_SSO_URL = c.ssoUrl;
    process.env.RC_INSTITUCION_ID = String(c.institucionId);
    if (c.productoId) process.env.RC_PRODUCTO_ID = String(c.productoId);
    process.env.RC_USUARIO = c.usuario;
    process.env.RC_CLAVE = await descifrar(c.claveCifrada);
  } catch (e) {
    console.error("[rc] no se pudo leer la configuración instalada:", e instanceof Error ? e.message : e);
    process.env.RC_ERROR_CONFIG =
      "No se pudo leer la configuración guardada de RC (la contraseña solo puede descifrarla el mismo usuario de Windows que instaló). Vuelve a ejecutar el instalador.";
  }
}
