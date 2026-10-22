import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { catalogo, type ItemCatalogo } from "../api/resolvers.js";
import { manejar, tabla } from "../utils/formato.js";

// Columna adicional útil por catálogo (los IDs no se muestran).
const DETALLE: Record<string, (f: ItemCatalogo["fila"]) => string> = {
  oficina: (f) => String(f.descripcion ?? ""),
  producto: (f) => String(f.descripcion ?? ""),
  destino_contable: (f) => String(f.descripcion ?? ""),
  origen: (f) => `SEPS ${f.codigoSEPS ?? ""}`,
  calificacion: (f) => String(f.descripcion ?? ""),
  tipo_credito: (f) => `SEPS ${f.codigoSEPS ?? ""}`,
};

export function register(server: McpServer) {
  server.registerTool(
    "rc_catalogos",
    {
      title: "Catálogos de RC",
      description:
        "Devuelve los valores válidos de un catálogo de la institución (oficinas, productos, destinos contables, " +
        "orígenes, asesores, calificaciones, canales, tipos de crédito). Úsala para conocer los nombres exactos " +
        "que aceptan los filtros de las demás herramientas rc_*.",
      inputSchema: {
        tipo: z
          .enum(["oficina", "producto", "destino_contable", "origen", "asesor", "calificacion", "canal", "tipo_credito"])
          .describe("Catálogo a listar."),
        buscar: z.string().optional().describe("Texto para filtrar por nombre (sin distinguir mayúsculas ni tildes)."),
      },
    },
    manejar(async ({ tipo, buscar }) => {
      let items = await catalogo(tipo);
      if (buscar) {
        const n = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
        items = items.filter((i) => n(i.nombre).includes(n(buscar)));
      }
      items.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
      const detalle = DETALLE[tipo];
      const columnas = [{ titulo: "Nombre", valor: (i: ItemCatalogo) => i.nombre }];
      if (detalle) columnas.push({ titulo: "Detalle", valor: (i) => detalle(i.fila) });
      return `Catálogo ${tipo}: ${items.length} valores.\n\n${tabla(items, columnas, 100)}`;
    }),
  );
}
