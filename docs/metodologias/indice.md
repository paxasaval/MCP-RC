# Índice de metodologías de RC

> Las metodologías se escribieron leyendo el **código que ejecuta el cálculo** (procedimientos y vistas de la base de datos, y el script R del bootstrap), no la documentación funcional. Cada tema indica contra qué objetos y en qué fecha se verificó.
> Se verificaron con la base de Milagrosa. Otra cooperativa puede tener otra versión de esos objetos.
> Ninguna metodología reemplaza el criterio del analista: describe cómo se calcula, no si el resultado es correcto para tu institución.

| Tema | Herramientas relacionadas | Profundidad |
|---|---|---|
| `perdida_esperada` | rc_perdida_esperada, rc_perdida_por_dimension, rc_auditoria_perdida | Completa, con evidencia en vivo |
| `renovaciones_encubiertas` | rc_renovaciones_encubiertas (vistas detalle y patrones) | Completa, con desglose por caso |
| `morosidad` | rc_resumen_morosidad | Fórmulas del resumen |
| `cosechas` | rc_cosechas, rc_limites_riesgo | Prevalencia y límites LI/LS |
| `matriz_transicion` | rc_matriz_transicion | Construcción y lecturas |
| `eficiencia_score` | rc_eficiencia_score | Bueno/malo, deciles, KS y Gini |

**Sin metodología verificada todavía:**
- **Pronóstico de mora** (`rc_pronostico_mora`).
- **Riesgo temprano** (`rc_riesgo_temprano`).
- **Recuperación** (`rc_recuperacion`).
- **Desembolsos, cuadre y resultado del ejercicio.** Estas herramientas leen totales contables o de colocación sin modelo estadístico.

Úsalas, pero sin afirmar cómo se calculan internamente.
