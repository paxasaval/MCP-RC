// Cliente de prueba: hace lo mismo que Claude al conectarse al servidor.
// Uso: pnpm probar  (requiere .env con RC_API_URL y RC_API_TOKEN)
//      pnpm probar rc_cosechas rc_desembolsos   → solo esas herramientas
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const transport = new StdioClientTransport({ command: "node", args: ["dist/index.js"] });
const client = new Client({ name: "cliente-prueba", version: "0.0.1" });
await client.connect(transport);

const { tools } = await client.listTools();
console.log("Herramientas expuestas:", tools.map((t) => t.name));

const casos = [
  ["ping", { mensaje: "hola RC" }],
  // Fase 0
  ["rc_fechas_corte", {}],
  ["rc_catalogos", { tipo: "oficina" }],
  // Fase 1
  ["rc_resumen_morosidad", {}],
  ["rc_morosidad_por_dimension", { dimension: "oficina", top: 10 }],
  ["rc_mora_por_segmento", { segmento: "genero" }],
  ["rc_cosechas", {}],
  ["rc_matriz_transicion", {}],
  // Fase 2
  ["rc_perdida_esperada", {}],
  ["rc_perdida_por_dimension", { dimension: "destino_contable" }],
  ["rc_recuperacion", {}],
  ["rc_desembolsos", { por: "oficina" }],
  ["rc_cuadre_cartera", {}],
  ["rc_resultado_ejercicio", {}],
  // Fase 3
  ["rc_pronostico_mora", {}],
  ["rc_riesgo_temprano", {}],
  ["rc_perfil_cosecha", { perfil: "genero", cohorte: "2025-08" }],
  ["rc_limites_riesgo", {}],
  ["rc_eficiencia_score", {}],
  ["rc_renovaciones_encubiertas", {}],
  // Metodología y auditoría
  ["rc_metodologia", { tema: "indice" }],
  ["rc_auditoria_perdida", { vista: "modelo" }],
  ["rc_auditoria_perdida", { vista: "exploracion" }],
  ["rc_auditoria_perdida", { vista: "conciliacion" }],
  ["rc_auditoria_perdida", { vista: "backtesting" }],
  ["rc_auditoria_perdida", { vista: "distribucion" }],
  ["rc_auditoria_perdida", { vista: "operaciones", top: 10 }],
  ["rc_renovaciones_encubiertas", { vista: "patrones" }],
];

const filtro = process.argv.slice(2);
for (const [name, args] of casos.filter(([n]) => filtro.length === 0 || filtro.includes(n))) {
  const inicio = Date.now();
  // Timeout amplio: algunos endpoints de RC tardan más que el minuto por defecto del SDK.
  const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 600_000 });
  console.log(`\n===== ${name} ${JSON.stringify(args)}${r.isError ? "  [ERROR]" : ""} (${((Date.now() - inicio) / 1000).toFixed(1)} s)`);
  console.log(r.content[0].text);
}

await client.close();
