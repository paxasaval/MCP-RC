# Pendientes detectados en la API de RC

Hallazgos de la integración del servidor MCP, probando contra la API local (`http://localhost:5000/api`) el 2026-10-16. El MCP ya los compensa, pero conviene corregirlos en el backend.

| # | Endpoint | Hallazgo | Cómo lo compensa el MCP |
|---|---|---|---|
| 1 | `HistoricoCartera/GetFechaCorte` | Tardó 43 s en la primera llamada; solo devuelve ~44 filas | Caché de 10 min y timeout de 120 s |
| 2 | `Cosecha/GetCosechas` | Una llamada sin filtros tardó 109 s; las siguientes, ~2 s | Timeout de 120 s |
| 3 | `MoraPorSegmentacion/GetMoraPorSegmento` y `GetMoraHistoricaPorSegmento` | Devolvieron 500 de forma intermitente mientras corría otra consulta pesada | Mensaje legible; reintentar |
| 4 | `HistoricoCartera/GetDimensionalOficinaDestino`, `GetDestinoContableOficina`, `GetDimensionalOrigenDestino`, `GetDimensionalProducto` | La morosidad del primer nivel viene como fracción (0.1076) y la del segundo nivel (`data`) en porcentaje (10.76) | Detecta la escala en cada nivel y la normaliza a % |
| 5 | `HistoricoCartera/GetSummaryMorosidad` y `MoraPorSegmentacion/GetMoraHistoricaPorSegmento` | `operaciones` contiene las operaciones en mora, no el total; el nombre confunde | Se etiqueta como "operaciones en mora" |
| 6 | `HistoricoCartera/*` | `fechaCorte` viene como texto `MM/dd/yyyy HH:mm:ss`, que depende de la cultura del servidor | Se calcula la fecha desde `fechaCorteID` (días desde 1950-01-01) |
| 7 | Dimensionales (`tipoMorosidad`) | Significado no documentado; el front envía 0 | Se envía 0 |
| 8 | Varios (`GetFechaCorte`, `GetAllOficinas`) | El 2026-10-22 hubo 500 "Error en el nivel del transporte" de SQL Server y respuestas de 36–100 s mientras la BD estaba inestable | Mensaje legible; reintentar |
| 9 | `Recuperacion/GetRecuperacionHistorica` | Campo `provicion` con errata, siempre 0, y `costoPorRiesgos` en vez del `costoPorRiesgo` del DTO del front | Se lee `costoPorRiesgos`; no se muestra la provisión |
| 10 | `Perdida/GetCalculoUltimo`, `ResultadoEjercicio/GetFechasB11` | Las fechas vienen como texto `MM/dd/yyyy` | Se normalizan a ISO |
| 11 | `ResultadoEjercicio/GetResultadoEjercicio` | Las líneas de ratio (ICC anualizado, cobertura) vienen en `valor` mezcladas con montos en USD | Se detectan por nombre y se muestran como ratio |
| 12 | `AnalisisEficienciaScore/GetAnalisisEficienciaScore` | Esta institución devuelve 0 clientes en cualquier rango (no tiene scores de originación cargados) | Mensaje que lo explica |
| 13 | `Perdida/GetOficinaPerdida`, `GetDestinoProductoPerdida` | No reciben corte: siempre devuelven el último cálculo | Se avisa en la descripción y en la respuesta |
| 14 | `PronosticoMora/*` | Solo devuelve los meses pronosticados, sin historia | La herramienta remite a `rc_resumen_morosidad` para la historia |
| 15 | SSO `POST /api/Usuario/LoginUsuario` | Con un usuario inexistente devuelve 500 "Ocurrió un error inesperado" en vez del 400 "No existe el usuario" previsto. `ObtenerInformacionConexion(user, …)` se llama antes de comprobar `user == null` (`UsuarioServicio.cs`, línea 294) | El MCP muestra el mensaje del SSO tal cual |

## Metodología y auditoría (revisión del código en la BD, 2026-10-23)

Hallazgos de leer los SP y vistas en `idce_creditrisk_milagrosa` para escribir `docs/metodologias/`.

| # | Objeto | Hallazgo | Pedido |
|---|---|---|---|
| 16 | `RenovacionEncubierta_ScoreParam` | Existe `sp_RenovacionEncubierta_ScoreParam` (pesos activos), pero la API no lo expone. El MCP solo ve los pesos de los indicadores que se activaron en cada caso | Exponer un GET de solo lectura con pesos y umbrales de banda (incluido el historial `Activo = 0` con su fecha) |
| 17 | SP de PE y renovaciones | La metodología del MCP se verificó contra la versión de Milagrosa. Otra cooperativa puede tener otra versión | Un GET de "versión de metodología" con `modify_date` (o hash) de `sp_pe2`, `sp_perdida`, `vwPeParametro`, `sp_peExploracion`, `sp_perdidaDetalle` y `vw_RenovacionEncubierta_Caso`, para que el MCP avise si no coincide |
| 18 | `sp_perdida` opción `BT` (`GetBackTesting`) | Compara meses dentro del periodo de calibración: no es una validación | Retirarlo o convertirlo en backtesting fuera de muestra |
| 19 | `sp_modeloPE` | Vacía `PeCalificacionPerc` pero no `PeCalificacion`. Si el bootstrap de R falla, la distribución (`DPD`) mezcla iteraciones viejas con EAD nuevos | Vaciar también `PeCalificacion` al recalibrar |
| 20 | `vw_RenovacionEncubierta_Caso` | Umbrales fijos en el código: 550 días de anticipación (P75 de Milagrosa) y destinos contables 9–12 para "declarada contable" | Parametrizarlos por cooperativa en `_ScoreParam` |
| 21 | `sp_perdida` (SPE/PPE) frente a `sp_perdidaDetalle` | El detalle excluye `FormaCancelacionID IS NOT NULL` y el resumen no; los totales pueden diferir | Unificar el criterio |
| 22 | `sp_morosidadAjustada` (SM) frente a `sp_man_historicoCartera` | La mora ajustada del resumen divide por `saldo + castigado`; una opción de `sp_man_historicoCartera` divide solo por `saldo` | Unificar la fórmula y documentar qué pantalla usa cada una |
| 23 | Mora en morosidad frente a cosechas | Morosidad usa `DiasMora >= umbral`; los límites de cosechas usan `DiasMora > umbral` | Confirmar si es intencional |
| 24 | `PronosticoMora`, `RiesgoTemprano`, `Recuperacion`, matriz de `GetCosechas` (`sp_cosechas2`, `ParaCosecha*`) | Sin verificar todavía; el MCP no les atribuye metodología | Revisión en la siguiente iteración |
