# MCP-RC: servidor MCP de Riesgo Crediticio

Permite que Claude consulte en lenguaje natural la cartera de crédito de una institución en RC: morosidad, cosechas, matriz de transición, pérdida esperada, recuperación, desembolsos y analítica de riesgo.

El servidor es **solo lectura**. Usa la API .NET de RC, la misma que el frontend, y reenvía el token del usuario, así que cada institución ve solo sus datos.

## Qué expone

**Herramientas** (Claude decide cuándo usarlas):

| Fase | Herramienta | Para qué |
|---|---|---|
| Base | `rc_fechas_corte` | Meses de cartera disponibles |
| Base | `rc_catalogos` | Nombres válidos de oficinas, productos, asesores… |
| Cartera | `rc_resumen_morosidad` | Mora normal y ajustada de un corte y su evolución |
| Cartera | `rc_morosidad_por_dimension` | Ranking de mora por oficina, destino, origen o producto |
| Cartera | `rc_mora_por_segmento` | Mora por perfil del socio o del crédito (19 segmentos) |
| Cartera | `rc_cosechas` | Matriz de cosechas por madurez |
| Cartera | `rc_matriz_transicion` | Migración entre calificaciones A1…E |
| Pérdida | `rc_perdida_esperada` | PE, PD, LGD, P95/P99 y cobertura de provisión |
| Pérdida | `rc_perdida_por_dimension` | Dónde se concentra la pérdida esperada |
| Pérdida | `rc_recuperacion` | Recuperación histórica, por calificación o por dimensión |
| Colocación | `rc_desembolsos` | Desembolsos por periodo, oficina u oficial |
| Contable | `rc_cuadre_cartera` | Cuadre C02 contra B11 |
| Contable | `rc_resultado_ejercicio` | Estado de resultados e ICC |
| Analítica | `rc_pronostico_mora` | Proyección de mora |
| Analítica | `rc_riesgo_temprano` | Alertas de cosechas recientes contra el apetito |
| Analítica | `rc_perfil_cosecha` | Perfil del socio dentro de una cosecha |
| Analítica | `rc_limites_riesgo` | Mora actual contra los límites aprobados |
| Analítica | `rc_eficiencia_score` | KS y Gini del score de originación |
| Analítica | `rc_renovaciones_encubiertas` | KPIs, listado y detalle de casos |

**Recurso** `rc://glosario`: definiciones de los indicadores (morosidad ajustada, calificaciones, PD/LGD…).

**Prompt** `informe_mensual_cartera`: guía a Claude para armar el informe mensual encadenando las herramientas.

## Requisitos

- Node.js 22 o superior.
- pnpm.
- Acceso a la API de RC y un JWT válido del SSO.

## Instalación

```bash
pnpm install
```

```bash
pnpm build
```

## Configuración

Copia `.env.example` como `.env` y completa:

```
RC_API_URL=http://localhost:5000/api
RC_API_TOKEN=eyJ...
```

- **`RC_API_URL`**: URL base de la API, sin barra final.
- **`RC_API_TOKEN`**: el JWT del SSO de un usuario de la institución. Para obtenerlo:
  1. Inicia sesión en el frontend de RC.
  2. Abre las herramientas del navegador (F12) → Application → Cookies.
  3. Copia el valor de `authToken`.
- **El token caduca** (aprox. una hora). Cuando las herramientas respondan "Sin permiso para este módulo en RC (HTTP 401)", renueva el token en `.env` y reinicia el servidor desde Claude.
- `.env` está en `.gitignore`: **no lo subas al repositorio ni compartas el token**.

El servidor lee `.env` de la raíz del proyecto aunque Claude lo lance desde otra carpeta. También puedes pasar las variables desde la configuración del cliente (ver abajo); las de `.env` no reemplazan a las ya definidas.

## Conectarlo a Claude Desktop

1. Compila el proyecto con `pnpm build`.
2. Abre el archivo de configuración:
   - Windows: `%APPDATA%\Claude\claude_desktop_config.json`
   - macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
3. Agrega el servidor con la **ruta absoluta** a `dist/index.js`:

```json
{
  "mcpServers": {
    "rc-riesgo-crediticio": {
      "command": "node",
      "args": ["C:\\Users\\<usuario>\\Documents\\Proyectos\\RIESGO CREDITICIO - RC\\MCP-RC\\dist\\index.js"]
    }
  }
}
```

   Si prefieres no usar `.env`, añade `"env": { "RC_API_URL": "...", "RC_API_TOKEN": "..." }` dentro del servidor.

4. Reinicia Claude Desktop. Las herramientas aparecen en el menú de herramientas y el prompt en el menú "+" → *informe_mensual_cartera*.

## Conectarlo a Claude Code

Desde la carpeta del proyecto:

```bash
claude mcp add rc-riesgo-crediticio -- node "C:\Users\<usuario>\Documents\Proyectos\RIESGO CREDITICIO - RC\MCP-RC\dist\index.js"
```

- Añade `--scope user` para tenerlo en todos tus proyectos, o `--scope project` para compartirlo con el equipo vía `.mcp.json` (sin el token).
- Comprueba la conexión con `claude mcp list`. Dentro de una sesión, `/mcp` muestra el estado.
- El prompt se invoca como `/mcp__rc-riesgo-crediticio__informe_mensual_cartera 2026-08`.

## Probar sin Claude

| Comando | Qué hace |
|---|---|
| `pnpm probar` | Compila y llama a todas las herramientas contra la API real |
| `pnpm probar rc_cosechas rc_desembolsos` | Solo esas herramientas |
| `pnpm inspector` | Abre el MCP Inspector para probar a mano descripciones y parámetros |
| `pnpm dev` | Ejecuta el servidor sin compilar (con `tsx`) |

## Cómo está organizado

```
src/
  index.ts              crea el servidor, registra todo y conecta stdio
  api/rcClient.ts       fetch a la API con el token, timeouts y errores legibles
  api/resolvers.ts      "YYYY-MM" → fechaCorteID, nombre → ID (con caché de 10 min)
  tools/<nombre>.ts     una herramienta por archivo
  tools/comunes.ts      parámetros compartidos (periodo, días de mora, filtros)
  resources/glosario.ts recurso rc://glosario
  prompts/informeMensual.ts
  utils/formato.ts      tablas markdown, USD, %, recorte a 50 filas
docs/
  prompt-herramientas.md  especificación original
  pendientes-backend.md   incidencias de la API detectadas en la integración
```

### Reglas que siguen todas las herramientas

- **Solo lectura**: no se exponen cargas, calibraciones, `Insert*`, `Update*`, `Delete*` ni derivaciones.
- **IDs ocultos**: reciben meses `YYYY-MM` y nombres legibles, y los traducen a IDs internos.
- **Respuestas compactas**: tablas markdown de 50 filas como máximo, indicando las omitidas.
- **Errores legibles**: los errores vuelven con `isError: true` y el proceso no se cae. Los mensajes son:
  - 401/403 → sin permiso;
  - 404 → sin datos;
  - 5xx → la API falló.
- **Identificación del socio enmascarada** (`09******78`).
- **Logs solo a stderr**: en stdio, escribir en stdout rompe el protocolo.

## Fuera de alcance por ahora

- El transporte HTTP remoto con OAuth contra el SSO.
- Despliegue, Docker y CI.
