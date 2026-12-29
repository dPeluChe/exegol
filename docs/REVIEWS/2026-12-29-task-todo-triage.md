# Exegol — Triage de `docs/TASK_TODO.md`, 29 dic 2026

> Base: `main` en `8499c87d`. Revisión de solo lectura del backlog, cruzada con el código, con
> `docs/TASK_COMPLETED/`, `docs/ARCHIVED/`, el PR #726 (T260, auditoría del 25 dic) y los Issues
> #732, #733 y #734. Las features de categoría A se implementaron en PRs aparte (lista abajo).

## Cómo se clasificó

- **A — aplicar ahora**: alcance chico o mediano, especificación clara, sin decisión de producto
  pendiente, riesgo bajo y probable con tests en Linux.
- **B — viable, necesita decisión de Antonio**: cambia comportamiento, toca configuración de la
  persona, es grande (L), depende de otra decisión o necesita validación en vivo antes de elegir.
- **C — descartar, aparcada o ya hecha**: aparcada por Antonio, superada por otra tarea, solo
  verificación en vivo, o ya cubierta por un PR/Issue abierto.

Esfuerzo: XS < S < M < L. Valor: alto / medio / bajo según lo que el backlog mismo registra
(prioridad y uso medido).

## Resumen

| Tarea | Qué pide (pendiente) | Estado en el código | Cat. | Esfuerzo | Razón en una línea |
|---|---|---|---|---|---|
| T257 | Elegir qué CLIs actualizar en el aviso | No hecho | **A** | S | Spec clara, solo renderer → PR |
| T210 | Filtros y orden en la vista Projects | Parcial (tarjetas compactas y búsqueda desde 2026-11-07; filtro del sidebar en #716) | **A** | S | Reutiliza el filtro del sidebar → PR |
| T259 | `browser_screenshot` sin respuesta en 30 s | Sin límite propio en `capturePage` | **A** | S | Límite y reintento defensivos → PR; falta reproducir en vivo |
| T185.21 | Archivar tareas puede sobrescribir `tasks_completed.md` | Confirmado: cualquier error de lectura reescribía el archivo | **A** | XS | Pérdida de datos, arreglo chico → PR |
| T258 (`in_reply_to`) | Guardar `in_reply_to` en `messages` | Solo en memoria y en el encabezado | **A** | S | Migración aditiva → PR |
| T237 (`[Stall]`) | No contar como stall un tramo con suspensión del sistema | Solo ignoraba tramos > 10 s | **A** | S | Diagnóstico, sin cambio de producto → PR |
| T244 | Barras de panel angosto | No hecho | A (siguiente) | S-M | UI clara; conviene validarla a ojo |
| T225 | Company chat: qué hizo cada herramienta | El chat solo guarda nombres | A (siguiente) | S-M | Pedido de Antonio; cuidar no mostrar salidas ni contenido |
| T235 | Detalles de OSC 7501 (`msg`, `error`, `kind=auth`) | El parser Rust ignora `msg` y `error` | A (siguiente) | S | Toca Rust y el módulo nativo no compila en esta caja |
| T242 (avisos ×N, tamaños de archivo) | Ideas chicas | No hecho | A (siguiente) | S | Bajo riesgo, valor bajo |
| T179.3 | Comandos recientes arriba en la paleta | No hecho | A (siguiente) | XS | Pequeño |
| T185.16 | Settings definidos tres veces | Sigue | A (siguiente) | S | Refactor con tests; riesgo de deriva |
| T193.4 | `spawn-helper` sin bit de ejecución | Sin hook `afterPack` | A (siguiente) | XS | Solo verificable en un DMG de macOS |
| T258 (precios GPT-6) | Precio de los GPT-6 de Codex | `gpt-6-*` queda sin precio | B | S | Los ids de Codex (`gpt-6-astra`, `gpt-6-mini`) no coinciden con los de la página oficial |
| T258 (resto) | MCP por proyecto, mensajes juntos, `wake: false`, contexto por sesión | No hecho | B | S-M | Cambia entrega de mensajes y costo; Antonio lo dejó "on record" |
| T256 | Sesiones vivas sin uso | Suspensión a 12 h hecha (#713) | B | S por ítem | "Analizar antes de decidir" |
| T255 | Agentes sin shell interactiva | No hecho | B | M | Cambia el arranque de todos los CLIs; pide verificación en vivo |
| T252 | Puente nativo del MCP | No hecho | B | M | Binario nuevo que firmar en 3 sistemas |
| T253 | Servidores MCP por npx | No hecho | B | S-M | Primero medir |
| T227 | Reinicio: reanudar solo lo visible (C3) | Espera decisión | B | M | Cambia comportamiento |
| T226 | Ollama y búsqueda de proyecto sin uso | Sin UI | B | S | Conectar o quitar |
| T213 | Reestructura y secciones sin uso | Fases 1-6 hechas | B | L | Decidir ocultar o quitar Pipelines, Parallel Runs, QA, Prompts |
| T142 | Token de GitHub para agentes, guardas de merge, comentarios | Parcial | B | M | Decisión de seguridad pendiente (GH_TOKEN a agentes) |
| T173 | Identidad MCP por sesión | opencode y Gemini hechos | B | M | Falta medir Devin y agy en vivo antes de cerrar el hueco |
| T203 | Simulador iOS | PR draft #359 | B | L | API privada, binario de terceros |
| T206 / T207 / T208 | Cliente API, Docker, base de datos | No hecho | B | L / M / L | "Siguiente feature grande" a elegir por Antonio |
| T228 | Views fase 2+ | Fase 1 hecha | B | M por fase | Candidata a siguiente feature grande |
| T230 / T229 | Asistentes, agendas, workers remotos | Análisis | B | ? | No decidido |
| T233 / T234 | Herramientas de terminal, OSC 7577 | No hecho | B | M-L | Guardas y reglas de confianza por decidir |
| T238 | Endurecer CI y releases | Parcial | B | M | Firma de updates y branch protection son del dueño; se cruza con #733/#734 |
| T240 | UI generativa | Piloto hecho | B | M | Antonio tiene que probar la ventana rediseñada |
| T212 | Find de Monaco no cierra con Esc | No reproducido | B | S | Necesita reproducción en la app |
| T218 / T219 | Recuperar tras error de API; sobrevivir update | Parcial | B | M | T219 en espera de Windows |
| T222 / T201 | Voz y dictado | Parcial | B | M | Licencias y elección de motor |
| T224 | Commander | Parcial | B | M | Varias decisiones abiertas |
| T165 / T174 | Mensajería y ideas de competidores | Muchas parciales | B | M | Diseño y decisiones |
| T185.10 | Polls de git y PR | Parcial | B | M | Rendimiento medio-alto, cambia refresco |
| T195 | Build universal | arm64 | B | M | ¿Hay usuarios Intel? |
| T254 / T249 / T217 | Kanvas, LobeHub, colabs | Ideas | B | M | Prioridad baja o medición pendiente |
| T231 / T250 | Navegador de agentes, texto externo | Parcial | B | S-M | Seguridad, pide diseño |
| T260 (PR #726) | Auditoría 25 dic | #728, #729, #730, #731 la atienden | C | — | Ya en PRs abiertos |
| BUG-29 | Tokens por sesión en 0 | Issue #732 | C | — | Ya registrado |
| Dependencias vulnerables | — | Issue #733 | C | — | Ya registrado |
| Bundle, scrollback, caché CI, log-parser | — | Issue #734 | C | — | Ya registrado |
| T239 | Revisión por hunk | Análisis hecho | C | — | Aparcada por Antonio (2026-12-07) |
| Aparcadas | T73, T71, T97, T114, T154, T46, T92, T60, T153, T188, T189, T122, T93, T94, T134-T139, T58 | — | C | — | Aparcadas; no reabrir sin pedido |
| Verify live / plataformas | Listas de verificación | — | C | — | Son verificaciones de Rigo, Neptali o Antonio, no features |

## Categoría A: implementado

| Tarea | PR | Qué hace |
|---|---|---|
| T257 | ver PR de `feat/t257-cli-updates-pick` | Casilla por CLI en el aviso de actualizaciones; solo se actualizan y reinician las marcadas; una CLI desmarcada no se vuelve a ofrecer hasta una versión más nueva; Later igual; botón deshabilitado si no hay ninguna marcada |
| T210 | ver PR de `feat/t210-projects-view-filters` | Filtro (reutiliza `ProjectsFilterMenu` y `passesFilter`), grupo y orden (sidebar, última actividad, nombre) en la vista Projects; las insignias Cmd+n siguen al id del proyecto |
| T259 | ver PR de `fix/t259-browser-screenshot-timeout` | Límite de 12 s (visible) y 22 s (página completa), un reintento ante error de captura, error accionable para el agente |
| T185.21 | ver PR de `fix/t185-tasks-archive-overwrite` | Comprueba `files.exists`; si la lectura falla, aborta; no reescribe `.gitkeep`; muestra errores en toast |
| T258 | ver PR de `feat/t258-store-in-reply-to` | Migración `w3_054` agrega `messages.in_reply_to`; se guarda al encolar |
| T237 | ver PR de `fix/t237-stall-sleep-noise` | Compara reloj de pared con monotónico y escucha `powerMonitor`; un tramo con suspensión no se registra |

Nota de T257: el backlog dice a la vez "the rest stay offered next time" y "a CLI left out is not
asked about again until a newer version". Se siguió la segunda, que es la más específica.

### A siguiente (no implementado en esta ronda)
T244, T225, T235, T242 (avisos repetidos ×N), T179.3, T185.16 y T193.4 son chicas y claras, pero
T244 y T225 necesitan revisión visual, y T235 y T193.4 tocan Rust o el empaquetado de macOS, que no
se pueden validar en esta caja.

## Categoría B: propuestas y decisión pedida

1. **T258 precios GPT-6.** La página oficial de precios de OpenAI (leída 2026-12-29) lista
   `gpt-6.3-astra` (8 / 40 USD por 1M, contexto corto), `gpt-6.2-sol` (2 / 10), `gpt-6.1-terra`
   (1 / 5) y `gpt-6-luna` (0.10 / 0.50). El test de `model-lists` muestra que Codex usa
   `gpt-6-astra` y `gpt-6-mini`. **Decidir**: confirmar con una sesión real de Codex qué ids
   escribe en sus logs y a qué modelo oficial corresponde cada uno antes de poner precios. Mientras
   tanto, "sin precio" es más honesto que un precio equivocado.
2. **T258 mensajes.** Entregar juntos los mensajes en espera y `wake: false`. **Decidir** si se
   acepta que las respuestas se intercalen distinto y quién puede mandar sin despertar.
3. **T256.** Mostrar en Monitor > Resources las sesiones vivas sin uso, con Suspender. Es de bajo
   riesgo y solo muestra; detectar procesos huérfanos con ppid 1 es aparte. **Decidir** si se
   construye la vista.
4. **T255.** Capturar el entorno de login una vez y arrancar la CLI sin shell interactiva, con
   respaldo a `-ic`. Ahorra ~0.4-2.5 s por arranque y los zsh huérfanos de powerlevel10k.
   **Decidir** después de probar con cada CLI y en Linux.
5. **T252.** Puente nativo en Rust para el MCP (~0.5 GB menos con 30 sesiones). **Decidir** si vale
   el costo de firmar y empaquetar un binario más en tres sistemas.
6. **T226.** **Decidir** conectar la búsqueda de proyecto (notas, paleta) o quitar `search`,
   `indexer`, el bloque de Ollama y el chequeo del Doctor.
7. **T213.** **Decidir** ocultar (S, reversible) o quitar (M) Pipelines, Parallel Runs, QA Tests y
   Prompts, que tenían 0 filas.
8. **T227 C3.** **Decidir** si un reinicio reanuda solo lo visible, lo fijado y el Commander.
9. **T142.** **Decidir** si los agentes reciben el token guardado como `GH_TOKEN`.
10. **Siguiente feature grande.** El orden sugerido por el revisor: T228 fase 2, T207 Docker, T208
    SQLite de solo lectura, T230 UI de agendas, T203 simulador (draft #359), T206 cliente API.
    **Decidir** cuál va primero.
11. **T240.** Antonio prueba la ventana rediseñada y el tipo tabla antes de seguir.
12. **T212.** Reproducir en la app el widget de búsqueda que no cierra con Esc.
13. **T238.** Firma de metadatos de actualización y protección de rama: pasos del dueño.
14. **T195.** Build universal solo si hay Mac Intel que atender.

## Categoría C
- T260 y los Issues #732, #733, #734 ya están registrados; #728-#731 atienden parte de T260.
- T239 aparcada por Antonio.
- Ideas aparcadas (lista de `TASK_TODO.md`): no reabrir sin pedido.
- Las listas "Verify live" y de plataformas son verificaciones, no features.

## Investigación externa
- Precios GPT-6: <https://developers.openai.com/api/docs/pricing> (2026-12-29).
- El propio backlog ya resume cómo lo hacen herramientas parecidas (Orca, Rex, Athas, Kanvas,
  LobeHub, gentle-shell-gpui) en `docs/RESEARCH/`; no se encontró nada que cambie la clasificación.

## Lo que no se pudo validar
- Nada se ejecutó en la app: la caja es Linux sin pantalla ni macOS. La UI de T257 y T210, el
  comportamiento real de `capturePage` en paneles ocultos (T259) y la suspensión real del sistema
  (T237) quedan para probar en el Mac de Antonio.
- El módulo nativo de Rust no compila en esta caja (falta `pkg-config`); los tests de JS corren sin él.
