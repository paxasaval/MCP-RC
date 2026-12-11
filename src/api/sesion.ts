// Sesión contra el SSO de IDCE. Dos modos:
//  - RC_API_TOKEN: un JWT fijo (desarrollo; caduca y hay que renovarlo a mano).
//  - RC_SSO_URL + RC_USUARIO + RC_CLAVE: el servidor inicia sesión solo, renueva el
//    JWT antes de que venza y vuelve a iniciar sesión cuando el SSO ya no lo renueva
//    (tope absoluto de sesión). Es el modo de la extensión para usuarios finales.
// La contraseña solo vive en memoria del proceso; nunca se escribe ni se registra en logs.
import { RcError } from "./errores.js";

// Producto RC en el SSO (codigoProducto "RC"). Se puede cambiar con RC_PRODUCTO_ID.
const PRODUCTO_RC_POR_DEFECTO = 3009;
// Renovar si al token le quedan menos de 5 minutos.
const MARGEN_RENOVACION_MS = 5 * 60_000;
const TIMEOUT_SSO_MS = 30_000;

interface Sesion {
  token: string;
  expira: number; // epoch ms
}

let sesion: Sesion | undefined;
let enCurso: Promise<string> | undefined;
let rechazo: RcError | undefined;

/** Fecha de expiración (epoch ms) leída del payload del JWT, sin validar la firma. */
function expiracion(token: string): number {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8")) as { exp?: number };
    return payload.exp ? payload.exp * 1000 : Date.now() + 60 * 60_000;
  } catch {
    return Date.now() + 60 * 60_000;
  }
}

function configSso() {
  if (process.env.RC_ERROR_CONFIG) throw new RcError(process.env.RC_ERROR_CONFIG);
  const url = process.env.RC_SSO_URL?.replace(/\/+$/, "");
  const usuario = process.env.RC_USUARIO?.trim();
  const clave = process.env.RC_CLAVE;
  const institucion = Number(process.env.RC_INSTITUCION_ID);
  const producto = Number(process.env.RC_PRODUCTO_ID || PRODUCTO_RC_POR_DEFECTO);
  if (!url || !usuario || !clave || !institucion) {
    throw new RcError(
      "Falta configurar el acceso a RC: URL del SSO, usuario, contraseña e institución (o RC_API_TOKEN para desarrollo).",
    );
  }
  return { url, usuario, clave, institucion, producto };
}

async function llamarSso(url: string, init: RequestInit): Promise<{ status: number; cuerpo: string }> {
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_SSO_MS) });
    return { status: res.status, cuerpo: await res.text() };
  } catch (e) {
    console.error("[rc] no se pudo contactar al SSO:", e instanceof Error ? e.message : e);
    throw new RcError("No se pudo conectar con el SSO de IDCE. Revisa la URL del SSO y que estés en la red de la cooperativa.", "RED_SSO");
  }
}

/** Mensaje del cuerpo de error del SSO: texto plano o { message }. */
function mensajeSso(cuerpo: string): string {
  try {
    const j = JSON.parse(cuerpo) as { message?: string; title?: string } | string;
    if (typeof j === "string") return j;
    return j.message ?? j.title ?? cuerpo;
  } catch {
    return cuerpo;
  }
}

async function login(): Promise<Sesion> {
  const c = configSso();
  const qs = new URLSearchParams({ username: c.usuario, InstitucionID: String(c.institucion), ProductoID: String(c.producto) });
  // El SSO recibe la contraseña como un string JSON en el cuerpo.
  const { status, cuerpo } = await llamarSso(`${c.url}/Usuario/LoginUsuario?${qs}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(c.clave),
  });

  if (status === 200) {
    const r = JSON.parse(cuerpo) as { token?: string; msgInfo?: string };
    if (!r.token) throw new RcError("El SSO no devolvió un token de sesión.");
    if (r.msgInfo && /expirar/i.test(r.msgInfo)) console.error(`[rc] aviso del SSO: ${r.msgInfo}`);
    console.error(`[rc] sesión iniciada en el SSO como ${c.usuario}`);
    return { token: r.token, expira: expiracion(r.token) };
  }
  console.error(`[rc] login rechazado por el SSO (HTTP ${status})`);
  if (status >= 500) throw new RcError(`El SSO rechazó el inicio de sesión: ${mensajeSso(cuerpo)}`, "RECHAZO_SSO");
  // 4xx: el SSO rechazó estas credenciales. Se recuerda el rechazo para no reintentar con
  // las mismas en cada herramienta: el SSO bloquea al usuario tras varios intentos fallidos.
  rechazo =
    status === 401
      ? new RcError(
          "Usuario o contraseña incorrectos en el SSO. No se volverá a intentar para no bloquear tu usuario: corrige las credenciales (en la extensión o volviendo a ejecutar el instalador) y reinicia Claude o Cursor.",
          "CREDENCIALES",
        )
      : status === 403
        ? new RcError(`El usuario no tiene acceso a Riesgo Crediticio: ${mensajeSso(cuerpo)}`, "SIN_ACCESO")
        : status === 426
          ? new RcError("Debes cambiar tu contraseña en el SSO de IDCE antes de usar RC desde Claude.", "CAMBIAR_CLAVE")
          : new RcError(`El SSO rechazó el inicio de sesión: ${mensajeSso(cuerpo)}`, "RECHAZO_SSO");
  throw rechazo;
}

/** Inicia sesión con la configuración actual sin guardar la sesión (lo usa el instalador). */
export async function probarCredenciales(): Promise<void> {
  await login();
}

/** Pide al SSO un JWT con más vigencia. Devuelve undefined si ya no se puede renovar. */
async function renovar(actual: Sesion): Promise<Sesion | undefined> {
  const { url } = configSso();
  const { status, cuerpo } = await llamarSso(`${url}/Usuario/RenovarJWT`, {
    method: "POST",
    headers: { Authorization: `Bearer ${actual.token}`, Accept: "application/json" },
  });
  if (status !== 200) {
    // 403 = tope de sesión alcanzado; 401 = token vencido o permisos cambiados.
    console.error(`[rc] el SSO no renovó la sesión (HTTP ${status}); se inicia sesión de nuevo`);
    return undefined;
  }
  const r = JSON.parse(cuerpo) as { token?: string };
  return r.token ? { token: r.token, expira: expiracion(r.token) } : undefined;
}

async function obtenerSesion(): Promise<string> {
  // Las credenciales solo cambian reiniciando el proceso: tras un rechazo no se reintenta.
  if (rechazo) throw rechazo;
  const ahora = Date.now();
  if (sesion && sesion.expira - ahora > MARGEN_RENOVACION_MS) return sesion.token;
  if (sesion && sesion.expira > ahora) sesion = (await renovar(sesion)) ?? (await login());
  else sesion = await login();
  return sesion.token;
}

/** Token vigente para llamar a la API de RC. */
export async function obtenerToken(): Promise<string> {
  const fijo = process.env.RC_API_TOKEN;
  if (fijo) return fijo;
  // Una sola renovación/login a la vez aunque Claude lance varias herramientas en paralelo.
  enCurso ??= obtenerSesion().finally(() => {
    enCurso = undefined;
  });
  return enCurso;
}

/** La API rechazó el token (p. ej. revocado): se descarta para iniciar sesión de nuevo. */
export function invalidarSesion(): boolean {
  if (process.env.RC_API_TOKEN || !sesion) return false;
  sesion = undefined;
  return true;
}
