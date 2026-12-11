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

## Para usuarios finales: instalador de Windows (Claude Desktop y Cursor)

Un único `RC-IA-Instalador-<cooperativa>-<versión>.exe`, sin necesidad de Node ni de permisos de administrador:

1. El usuario ejecuta el instalador.
2. **Conexión:** URL de la API, URL del SSO e institución, ya prellenadas para su cooperativa.
3. **Credenciales:** usuario y contraseña del SSO. Se **validan contra el SSO** al pulsar Siguiente, con mensajes claros si la contraseña es incorrecta, si falta el perfil de RC, si hay que cambiar la clave o si no hay red.
4. **Aplicaciones:** Claude Desktop y/o Cursor; las que estén instaladas aparecen ya marcadas.
5. Al terminar: cerrar Claude por completo (clic derecho en el icono junto al reloj → Salir) y abrirlo de nuevo.

| Qué hace | Dónde |
|---|---|
| Instala `rc-mcp.exe` (servidor + Node en un solo archivo) | `%LOCALAPPDATA%\IDCE\RC-MCP\` |
| Guarda la conexión y la contraseña cifrada con **DPAPI** (solo ese usuario de Windows puede descifrarla) | `config.json` en la misma carpeta |
| Registra el servidor sin tocar los demás (deja `.bak`) | Claude: `%APPDATA%\Claude\claude_desktop_config.json` (y la ruta virtualizada de la versión Microsoft Store); Cursor: `%USERPROFILE%\.cursor\mcp.json` |
| Desinstalar (Configuración de Windows → Aplicaciones) | Quita el registro de las dos apps y borra `config.json` |

**Cambiar contraseña o conexión:** volver a ejecutar el instalador. Recuerda los datos anteriores, salvo la contraseña.

**Generar el instalador** (IDCE). Requiere Inno Setup 6 (`winget install JRSoftware.InnoSetup`):

```bash
pnpm instalador -- --cooperativa COCA --api http://192.168.1.5:98/api --sso http://192.168.1.5:92/api --institucion 12019
```

Resultado: `dist-instalador/RC-IA-Instalador-COCA-<versión>.exe`.
- `pnpm exe` genera solo `build/rc-mcp.exe` (Node SEA + esbuild).
- `rc-mcp.exe` también acepta los subcomandos que usa el instalador: `configurar`, `registrar --claude --cursor` y `desregistrar`.

**Pendiente:** firmar el `.exe` con un certificado de firma de código. Sin firma, Windows SmartScreen muestra "Windows protegió su PC" y hay que pulsar *Más información → Ejecutar de todas formas*.

## Para usuarios finales: extensión de Claude Desktop

Los usuarios de las cooperativas no instalan el proyecto. Reciben un único archivo `RC-Riesgo-Crediticio.mcpb`:

1. Instalar [Claude Desktop](https://claude.ai/download) e iniciar sesión.
2. Hacer doble clic en `RC-Riesgo-Crediticio.mcpb`. Si no se abre, ir a Claude Desktop → **Configuración → Extensiones** y arrastrar el archivo a esa pantalla.
3. Pulsar **Instalar** y completar el formulario:
   - **Usuario** y **Contraseña** del SSO de IDCE (la contraseña se guarda cifrada en el equipo);
   - **URL de la API de RC**, **URL del SSO** y **Código de institución** (vienen prellenados; los entrega IDCE).
4. Activar la extensión y preguntar, por ejemplo: *"¿Cómo cerró la mora el último mes?"*

El servidor inicia sesión solo con esas credenciales, renueva el token antes de que venza (2 h) y vuelve a iniciar sesión cuando el SSO alcanza su tope de sesión (8 h). No necesita Node instalado: Claude Desktop trae su propio runtime para las extensiones. El equipo tiene que estar en la red de la cooperativa, porque la API y el SSO se publican por HTTP interno.

**Generar el `.mcpb`** (IDCE). Para otra cooperativa, cambia los valores `default` de `api_url`, `sso_url` e `institucion_id` en [extension/manifest.json](extension/manifest.json) y sube `version`. Después:

```bash
pnpm empaquetar
```

El archivo queda en `dist-ext/RC-Riesgo-Crediticio.mcpb`. El script junta el servidor y sus dependencias en un solo archivo con esbuild y empaqueta con la CLI oficial `@anthropic-ai/mcpb`.

### Modos de autenticación del servidor

| Variables | Uso |
|---|---|
| `RC_API_URL` + `RC_SSO_URL` + `RC_USUARIO` + `RC_CLAVE` + `RC_INSTITUCION_ID` (y opcional `RC_PRODUCTO_ID`, por defecto 3009 = RC) | Login automático contra el SSO. Es lo que usa la extensión |
| `RC_API_URL` + `RC_API_TOKEN` | Un JWT fijo, para desarrollo. Tiene prioridad si está definido |

Usa la IP del servidor en las URL, no `localhost`: en Windows, Node intenta IPv6 con `localhost` y el IIS no responde por ahí.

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
      "args": ["C:/Users/<usuario>/Documents/Proyectos/RIESGO CREDITICIO - RC/MCP-RC/dist/index.js"]
    }
  }
}
```

   En Windows usa `"command": "node"` y la ruta con barras normales (`/`). Una ruta como `C:\Program Files\nodejs\node.exe` o con barras invertidas puede romperse al lanzar el proceso ("no se reconoce como un comando" o `MODULE_NOT_FOUND`).

   Si prefieres no usar `.env`, añade `"env": { "RC_API_URL": "...", "RC_API_TOKEN": "..." }` dentro del servidor.

4. Reinicia Claude Desktop. Las herramientas aparecen en el menú de herramientas y el prompt en el menú "+" → *informe_mensual_cartera*.

## Conectarlo a Claude Code

Desde la carpeta del proyecto:

```bash
claude mcp add rc-riesgo-crediticio -- node "C:/Users/<usuario>/Documents/Proyectos/RIESGO CREDITICIO - RC/MCP-RC/dist/index.js"
```

- Añade `--scope user` para tenerlo en todos tus proyectos, o `--scope project` para compartirlo con el equipo vía `.mcp.json` (sin el token).
- Comprueba la conexión con `claude mcp list`. Dentro de una sesión, `/mcp` muestra el estado.
- El prompt se invoca como `/mcp__rc-riesgo-crediticio__informe_mensual_cartera 2026-08`.

## Conectarlo a Cursor

Agrega el servidor en `~/.cursor/mcp.json` (global) o en `.cursor/mcp.json` del proyecto, junto a los que ya tengas:

```json
{
  "mcpServers": {
    "rc-riesgo-crediticio": {
      "command": "node",
      "args": ["C:/Users/<usuario>/Documents/Proyectos/RIESGO CREDITICIO - RC/MCP-RC/dist/index.js"]
    }
  }
}
```

Luego, en Cursor: **Settings → MCP**. El servidor debe aparecer con punto verde y 20 herramientas. Úsalo desde el chat en modo **Agent**.

## Conector de claude.ai (web)

Los conectores personalizados de claude.ai necesitan un servidor **remoto por HTTPS** (Streamable HTTP con OAuth). Este servidor hoy solo habla stdio, así que funciona en Claude Desktop, Claude Code y Cursor, pero no como conector web. El transporte HTTP es la siguiente fase.

## Metodología y auditoría

Para que el usuario pueda ver **cómo se produjo** un resultado, y no solo el resultado:

| Pieza | Para qué |
|---|---|
| `rc_metodologia` (+ recursos `rc://metodologia/{tema}`) | Explica las fórmulas, reglas, exclusiones y limitaciones de cada cálculo. Temas: pérdida esperada, renovaciones encubiertas, morosidad, cosechas, matriz de transición y eficiencia del score |
| `rc_auditoria_perdida` | Evidencia en vivo de la PE: modelo vigente, parámetros por calificación, PD/LGD recalculadas desde el panel, backtesting fuera de muestra, distribución bootstrap, conciliación EAD × tasa y operaciones con mayor riesgo P99 |
| `rc_renovaciones_encubiertas vista=detalle` | Recorrido auditable de un caso: parámetros de la corrida, emparejamiento de cada madre, patrón evaluado y desglose del score |
| Pie **Trazabilidad** | Al final de las respuestas de PE y renovaciones: fuente, modelo o parámetros, y cómo auditar |
| Prompt `auditar_resultado` | Guía a Claude para armar un informe de auditoría de una cifra |

Reglas de mantenimiento de las metodologías:

- **De dónde sale el contenido:** los textos de [docs/metodologias/](docs/metodologias/) se escribieron **leyendo el código que ejecuta el cálculo** (SP, vistas y script R), no la documentación funcional. Cada documento cita el objeto y la fecha de modificación contra la que se verificó.
- **Si cambia un SP:** actualiza el documento, su versión y su fecha, y recompila (`pnpm build`). `scripts/generar-metodologias.mjs` incrusta los textos en el servidor y en el `.mcpb`.
- **Sin valores vigentes en los documentos:** no se escriben ventanas, pesos ni fechas de calibración, porque cambian por cooperativa. Se consultan en vivo.
- **Estado de revisión:** cada documento declara si ya lo revisó el área de riesgo.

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
