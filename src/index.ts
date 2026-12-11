import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { ejecutarCli } from "./instalado/cli.js";
import { cargarConfigInstalada } from "./instalado/config.js";
import * as auditarResultado from "./prompts/auditarResultado.js";
import * as informeMensual from "./prompts/informeMensual.js";
import * as glosario from "./resources/glosario.js";
import { registrarHerramientas } from "./tools/index.js";

// Carga .env de la raíz del proyecto si existe (desarrollo). Se resuelve desde este
// archivo porque Claude puede lanzar el proceso con otro directorio de trabajo. En el
// ejecutable único (CommonJS) import.meta.url no existe y no hay .env.
const urlModulo: string | undefined = import.meta.url;
if (urlModulo) {
  const env = fileURLToPath(new URL("../.env", urlModulo));
  if (existsSync(env)) process.loadEnvFile(env);
}

async function servidor() {
  // Instalación con el .exe: credenciales en config.json junto al ejecutable.
  await cargarConfigInstalada();

  // El servidor se presenta ante Claude con este nombre y versión.
  const server = new McpServer({
    name: "rc-riesgo-crediticio",
    version: "0.4.1",
  });

  // Herramienta de prueba: confirma que Claude puede llamar al servidor.
  // La descripción es lo que Claude lee para decidir cuándo usarla.
  server.registerTool(
    "ping",
    {
      title: "Probar conexión con RC",
      description: "Verifica que el servidor MCP de Riesgo Crediticio responde. Devuelve el mensaje recibido y la hora del servidor.",
      inputSchema: {
        mensaje: z.string().describe("Texto cualquiera que el servidor devolverá"),
      },
    },
    async ({ mensaje }) => ({
      content: [
        {
          type: "text",
          text: `RC responde: "${mensaje}" (hora del servidor: ${new Date().toISOString()})`,
        },
      ],
    }),
  );

  registrarHerramientas(server);
  glosario.register(server);
  informeMensual.register(server);
  auditarResultado.register(server);

  // stdio: Claude lanza este proceso y se comunica por stdin/stdout.
  // Por eso los logs van a stderr; escribir en stdout rompería el protocolo.
  await server.connect(new StdioServerTransport());
  console.error("Servidor MCP de RC iniciado (stdio)");
}

async function main() {
  // Con subcomando (configurar, registrar…) actúa como herramienta del instalador.
  const codigo = await ejecutarCli(process.argv.slice(2));
  if (codigo !== undefined) process.exit(codigo);
  await servidor();
}

main().catch((e) => {
  console.error("[rc] error fatal:", e);
  process.exit(1);
});
