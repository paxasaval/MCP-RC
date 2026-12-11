// Cliente HTTP de la API .NET de RC.
// Reenvía el token de la sesión (la API filtra por institución a partir del JWT)
// y traduce los errores HTTP a mensajes legibles para Claude.
import { RcError } from "./errores.js";
import { invalidarSesion, obtenerToken } from "./sesion.js";

export { RcError };

type Valor = string | number | boolean | undefined | null;

// Igual que el frontend (120 s): algunos endpoints, como GetFechaCorte, tardan decenas de segundos.
const TIMEOUT_POR_DEFECTO_MS = 120_000;

function apiUrl() {
  const url = process.env.RC_API_URL?.replace(/\/+$/, "");
  if (!url) throw new RcError("Falta configurar la URL de la API de RC (RC_API_URL).");
  return url;
}

/**
 * GET a la API de RC. Los parámetros vacíos (undefined, null o "") no se envían.
 * Los arrays se envían como claves repetidas (?a=1&a=2).
 * Si la API rechaza el token (401), se inicia sesión de nuevo y se reintenta una vez.
 */
export async function rcGet<T>(
  endpoint: string,
  params: Record<string, Valor | Valor[]> = {},
  timeoutMs = TIMEOUT_POR_DEFECTO_MS,
): Promise<T> {
  try {
    return await rcGetUnaVez<T>(endpoint, params, timeoutMs);
  } catch (e) {
    if (e instanceof TokenRechazado && invalidarSesion()) return rcGetUnaVez<T>(endpoint, params, timeoutMs);
    throw e;
  }
}

class TokenRechazado extends RcError {}

async function rcGetUnaVez<T>(endpoint: string, params: Record<string, Valor | Valor[]>, timeoutMs: number): Promise<T> {
  const url = apiUrl();
  const token = await obtenerToken();
  const query = new URLSearchParams();
  for (const [clave, valor] of Object.entries(params)) {
    for (const v of Array.isArray(valor) ? valor : [valor]) {
      if (v !== undefined && v !== null && v !== "") query.append(clave, String(v));
    }
  }
  const qs = query.toString();
  const destino = `${url}/${endpoint.replace(/^\/+/, "")}${qs ? `?${qs}` : ""}`;

  let res: Response;
  try {
    res = await fetch(destino, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    if (e instanceof Error && e.name === "TimeoutError") {
      throw new RcError(`La API de RC no respondió en ${timeoutMs / 1000} s (${endpoint}).`);
    }
    console.error(`[rc] fallo de red en ${endpoint}:`, e);
    throw new RcError(`No se pudo conectar con la API de RC (${endpoint}). Revisa la URL de la API y la red.`, "RED_API");
  }

  const cuerpo = await res.text();
  if (!res.ok) {
    console.error(`[rc] HTTP ${res.status} en ${endpoint}: ${cuerpo.slice(0, 300)}`);
    if (res.status === 401) {
      throw new TokenRechazado("La sesión en RC no es válida o expiró (HTTP 401). Vuelve a intentarlo; si persiste, revisa el usuario configurado.");
    }
    if (res.status === 403) throw new RcError("Tu usuario no tiene permiso para este módulo en RC (HTTP 403).");
    if (res.status === 404) {
      // Algunos endpoints (p. ej. renovaciones) explican el 404 en un ProblemDetails.
      let detalle = "";
      try {
        const p = JSON.parse(cuerpo) as { detail?: string; message?: string; title?: string };
        detalle = p.detail ?? p.message ?? p.title ?? "";
      } catch {
        /* cuerpo vacío o no JSON */
      }
      throw new RcError(detalle ? `Sin datos: ${detalle}` : "Sin datos para ese periodo.");
    }
    if (res.status >= 500) throw new RcError(`La API de RC falló en ${endpoint} (HTTP ${res.status}).`);
    // 400 y similares: la API suele devolver el motivo en texto plano.
    throw new RcError(`La API de RC rechazó la consulta (HTTP ${res.status}): ${cuerpo.slice(0, 300)}`);
  }

  if (!cuerpo) return null as T;
  try {
    return JSON.parse(cuerpo) as T;
  } catch {
    throw new RcError(`La API de RC devolvió una respuesta no JSON en ${endpoint}.`);
  }
}
