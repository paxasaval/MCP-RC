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
