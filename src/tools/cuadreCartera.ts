import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { rcGet } from "../api/rcClient.js";
import { resolverCorteB11 } from "../api/resolvers.js";
import { manejar, num, pct, tabla, usd } from "../utils/formato.js";

interface Cuadre {
  tipoCarteraNombre: string;
  numeroOperaciones: number;
  totalB11: number;
  totalBandasC02: number;
  totalSaldoC02: number;
  diffInternoC02: number;
  diffB11vsBandas: number;
  diffB11vsSaldoC02: number;
}
interface ProvisionPF {
  provisionConstituidaC02: number;
  provisionEspecificaB11: number;
  diferencia: number;
  diferenciaRelativa: number | null;
}

// Diferencias de hasta un centavo se consideran cuadradas (misma tolerancia que el frontend).
const TOLERANCIA = 0.01;
const marca = (d: number) => (Math.abs(d) <= TOLERANCIA ? "✓" : usd(d));

export function register(server: McpServer) {
  server.registerTool(
    "rc_cuadre_cartera",
    {
      title: "Cuadre de cartera con contabilidad",
      description:
        "Concilia la cartera reportada (estructura C02 a la SEPS) con el balance contable B11 en un corte, por tipo de cartera: " +
        "saldo contable B11, total de bandas y saldo C02 (USD) y sus diferencias (✓ = cuadra). Añade el cuadre de la provisión " +
        "(constituida en C02 contra la específica en B11). Úsala para '¿cuadra la cartera con contabilidad?'. " +
        "Solo hay datos en los meses con balance B11 cargado.",
      inputSchema: {
        periodo: z.string().optional().describe('Mes "YYYY-MM" con balance B11. Por defecto el último B11 cargado.'),
      },
    },
    manejar(async ({ periodo }) => {
      const corte = await resolverCorteB11(periodo);
      const [filas, prov] = await Promise.all([
        rcGet<Cuadre[]>("Cuadre/GetCuadre", { fechaID: corte.id }),
        rcGet<ProvisionPF | null>("Cuadre/GetCuadreProvisionPF", { fechaID: corte.id }),
      ]);
      if (!filas?.length) return `Sin datos de cuadre para ${corte.fecha}.`;

      const descuadres = filas.filter((f) => [f.diffInternoC02, f.diffB11vsBandas, f.diffB11vsSaldoC02].some((d) => Math.abs(d) > TOLERANCIA));
      const partes = [
        `## Cuadre de cartera al ${corte.fecha}`,
        descuadres.length === 0
          ? "La cartera cuadra con contabilidad en todos los tipos de cartera."
          : `Hay diferencias en ${descuadres.length} de ${filas.length} tipos de cartera: ${descuadres.map((d) => d.tipoCarteraNombre).join(", ")}.`,
        "",
        tabla(filas, [
          { titulo: "Tipo de cartera", valor: (f) => f.tipoCarteraNombre },
          { titulo: "Ops", valor: (f) => num(f.numeroOperaciones) },
          { titulo: "Saldo B11", valor: (f) => usd(f.totalB11) },
          { titulo: "Bandas C02", valor: (f) => usd(f.totalBandasC02) },
          { titulo: "Saldo C02", valor: (f) => usd(f.totalSaldoC02) },
          { titulo: "Dif. interna C02", valor: (f) => marca(f.diffInternoC02) },
          { titulo: "B11 − bandas", valor: (f) => marca(f.diffB11vsBandas) },
          { titulo: "B11 − saldo C02", valor: (f) => marca(f.diffB11vsSaldoC02) },
        ]),
      ];
      if (prov) {
        partes.push(
          "",
          "### Provisión",
          `- Constituida (C02): ${usd(prov.provisionConstituidaC02)} · Específica (B11): ${usd(prov.provisionEspecificaB11)}`,
          `- Diferencia: ${marca(prov.diferencia)}${prov.diferenciaRelativa !== null ? ` (${pct(prov.diferenciaRelativa)})` : ""}`,
        );
      }
      return partes.join("\n");
    }),
  );
}
