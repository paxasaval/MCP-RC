// Cliente HTTP de la API .NET de RC.
// Reenvía el token del cliente (la API filtra por institución a partir del JWT)
// y traduce los errores HTTP a mensajes legibles para Claude.

export class RcError extends Error {}

type Valor = string | number | boolean | undefined | null;

// Igual que el frontend (120 s): algunos endpoints, como GetFechaCorte, tardan decenas de segundos.
const TIMEOUT_POR_DEFECTO_MS = 120_000;

function config() {
  const url = process.env.RC_API_URL?.replace(/\/+$/, "");
  const token = process.env.RC_API_TOKEN;
  if (!url || !token) {
    throw new RcError(
      "Falta configurar RC_API_URL y/o RC_API_TOKEN (archivo .env o variables de entorno del servidor MCP).",
    );
  }
  return { url, token };
}

/**
 * GET a la API de RC. Los parámetros vacíos (undefined, null o "") no se envían.
 * Los arrays se envían como claves repetidas (?a=1&a=2).
 */
export async function rcGet<T>(
  endpoint: string,
  params: Record<string, Valor | Valor[]> = {},
  timeoutMs = TIMEOUT_POR_DEFECTO_MS,
): Promise<T> {
  const { url, token } = config();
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
    throw new RcError(`No se pudo conectar con la API de RC (${endpoint}). Revisa RC_API_URL y la red.`);
  }

  const cuerpo = await res.text();
  if (!res.ok) {
    console.error(`[rc] HTTP ${res.status} en ${endpoint}: ${cuerpo.slice(0, 300)}`);
    if (res.status === 401 || res.status === 403) {
      throw new RcError(`Sin permiso para este módulo en RC (HTTP ${res.status}). El token puede haber expirado.`);
    }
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
