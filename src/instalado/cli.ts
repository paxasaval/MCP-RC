// Subcomandos que usa el instalador de Windows (rc-mcp.exe <subcomando>).
// Sin subcomando, rc-mcp.exe arranca el servidor MCP por stdio.
//
//   configurar --entrada <archivo> --salida <archivo> [--solo-probar]
//       Lee la conexión y las credenciales, inicia sesión en el SSO y comprueba la API.
//       Sin --solo-probar guarda config.json (contraseña cifrada con DPAPI).
//       El archivo de entrada se borra en cuanto se lee.
//   registrar --claude --cursor      Agrega el servidor a la configuración de esas apps.
//   desregistrar                     Lo quita de todas.
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { RcError, type CodigoError } from "../api/errores.js";
import { rcGet } from "../api/rcClient.js";
import { probarCredenciales } from "../api/sesion.js";
import { desregistrar, registrar, type Cliente } from "./clientes.js";
import { guardarConfig } from "./config.js";

// Códigos de salida que interpreta el script de Inno Setup.
const SALIDA: Record<CodigoError | "OK" | "ENTRADA" | "OTRO", number> = {
  OK: 0,
  ENTRADA: 1,
  CREDENCIALES: 10,
  SIN_ACCESO: 11,
  CAMBIAR_CLAVE: 12,
  RECHAZO_SSO: 13,
  RED_SSO: 20,
  RED_API: 21,
  OTRO: 30,
};

const opcion = (args: string[], nombre: string) => {
  const i = args.indexOf(nombre);
  return i >= 0 ? args[i + 1] : undefined;
};

async function configurar(args: string[]): Promise<number> {
  const entrada = opcion(args, "--entrada");
  const salida = opcion(args, "--salida");
  const informar = (codigo: keyof typeof SALIDA, mensaje: string) => {
    if (salida) writeFileSync(salida, mensaje, "utf8");
    else console.log(mensaje);
    return SALIDA[codigo];
  };
  if (!entrada) return informar("ENTRADA", "Falta --entrada.");

  // Formato de líneas: URL API, URL SSO, institución, usuario y contraseña (la última línea completa).
  let lineas: string[];
  try {
    lineas = readFileSync(entrada, "utf8").replace(/^﻿/, "").split(/\r?\n/);
  } finally {
    rmSync(entrada, { force: true });
  }
  const [apiUrl, ssoUrl, institucion, usuario] = lineas.map((l) => l.trim());
  const clave = lineas.slice(4).join("\n").replace(/\r?\n$/, "");
  if (!apiUrl || !ssoUrl || !Number(institucion) || !usuario || !clave) {
    return informar("ENTRADA", "Completa la URL de la API, la URL del SSO, la institución, el usuario y la contraseña.");
  }

  Object.assign(process.env, {
    RC_API_TOKEN: "",
    RC_API_URL: apiUrl,
    RC_SSO_URL: ssoUrl,
    RC_INSTITUCION_ID: institucion,
    RC_USUARIO: usuario,
    RC_CLAVE: clave,
  });
  try {
    await probarCredenciales();
    // Comprueba también que la URL de la API responda con el token obtenido.
    await rcGet("Oficina/GetAllOficinas", {}, 60_000);
    if (!args.includes("--solo-probar")) {
      const ruta = await guardarConfig({ apiUrl, ssoUrl, institucionId: Number(institucion), usuario, clave });
      return informar("OK", `Configuración guardada en ${ruta}`);
    }
    return informar("OK", "Conexión y credenciales correctas.");
  } catch (e) {
    if (e instanceof RcError) return informar(e.codigo ?? "OTRO", e.message);
    return informar("OTRO", `Error inesperado: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** Ejecuta un subcomando. Devuelve undefined si no hay subcomando (modo servidor). */
export async function ejecutarCli(args: string[]): Promise<number | undefined> {
  switch (args[0]) {
    case "configurar":
      return configurar(args);
    case "registrar": {
      const clientes = (["claude", "cursor"] as Cliente[]).filter((c) => args.includes(`--${c}`));
      for (const c of clientes) for (const archivo of registrar(c)) console.log(`registrado en ${archivo}`);
      return 0;
    }
    case "desregistrar":
      for (const c of ["claude", "cursor"] as Cliente[]) for (const archivo of desregistrar(c)) console.log(`quitado de ${archivo}`);
      return 0;
    default:
      return undefined;
  }
}
