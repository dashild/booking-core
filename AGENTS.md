## Lectura obligatoria antes de trabajar

**Antes de inspeccionar código, planificar, delegar o modificar cualquier archivo, todo agente principal o subagente debe leer `DEVELOPMENT_RULES.md` y este `AGENTS.md`.** Después debe consultar el estado de Git, `TODO.md`, `docs/roadmap.md`, `docs/scope-1.0.md` y los ADR relacionados con su tarea, y confirmar su ámbito antes de modificar código.

`DEVELOPMENT_RULES.md` es el reglamento permanente obligatorio de organización, protocolo de inicio, estrategia Git (`main`/`develop`/`feature/*`/`fix/*`), delegación, definición de terminado, seguridad/arquitectura, calidad, alcance, documentación y versionado. Los subagentes deben recibir en su prompt la orden explícita de leerlo. Cualquier contradicción se comunica a Jaime antes de actuar. Los estados de tareas viven en `TODO.md` y las decisiones arquitectónicas en los ADR; no se duplican aquí.

## Skills disponibles y uso recomendado

Las skills son herramientas de consulta; prevalecen `DEVELOPMENT_RULES.md`, los ADR y las reglas del proyecto. Antes de trabajar, comprueba si la tarea corresponde a una skill disponible y cárgala:

- **graphify:** usar el grafo (`graphify-out/graph.json`) antes de búsquedas amplias; `graphify def/callers/callees/outline/query` para preguntas de código.
- **prisma-client-api:** consultar al escribir o revisar consultas Prisma 7, filtros, relaciones, transacciones y SQL crudo.
- **postgresql-table-design:** consultar al diseñar o revisar esquema, tipos, constraints, índices y rendimiento PostgreSQL.
- **vercel-react-best-practices:** consultar en componentes/páginas Next.js/React, data fetching, bundle y rendimiento.
- **unslop:** usar al pulir o revisar interfaces para evitar apariencia genérica de UI generada por IA.
- **modern-web-guidance:** consultar antes de HTML/CSS/JS de cliente y APIs web modernas.
- **security-audit:** usar en revisiones de seguridad, autorización, privacidad y vulnerabilidades.

## Booking Core

- Usa Porto para inspeccionar y restaurar dependencias (`porto doctor`, `porto install --js --locked`); usa pnpm para ejecutar scripts.
- Lerd solo provee PostgreSQL. No reinicies ni reprovisiones el servicio compartido. Usa `booking_core_testing` para pruebas con escritura.
- Dashild es el panel: registra recursos mediante su CLI y aplica las políticas en el servidor. Conserva los cambios upstream fuera de esta aplicación. Darío es el único autorizado para modificar Dashild; no crees forks ni parches locales.
- Mantén un esquema Prisma y un historial de migraciones. Antes de 1.0 se permite consolidar migraciones aprobadas; a partir de la primera versión comercial las migraciones publicadas se conservan y evolucionan de forma controlada. Verifica los cambios con `pnpm dashild doctor`, `pnpm lint`, `pnpm typecheck` y los smoke tests de Node y el despliegue de Netlify.
- Git: trabaja siempre en una rama temporal `feature/*` o `fix/*` desde `develop` actualizado; Jaime revisa, aprueba e integra en `develop` y elimina la rama. No toques `main`, no hagas force push y no modifiques tags históricos (`v0.1.0` intacto).

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

Rules:
- When graphify-out/graph.json exists, use the graph before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. For a precise structural lookup, run a terse `file:line` command — `graphify def NAME`, `graphify callers NAME` / `graphify callees NAME` (add `--depth 3` for callers of callers), `graphify chain FROM TO`, `graphify importers FILE`, `graphify tests NAME`, or `graphify outline FILE`; `callers` already cross-checks with rg, so do not grep again to confirm. Use `graphify query "<question>"` for a broad question about how a feature spans files. Read raw files only for the lines these commands point to. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. When the answer is under a Markdown heading, `graphify section "<heading>"` prints that section's text, so the .md need not be opened. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- Dirty graphify-out/ files are expected after hooks or incremental updates; dirty graph files are not a reason to skip graphify. Only skip graphify if the task is about stale or incorrect graph output, or the user explicitly says not to use it.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.

<!-- dashild:skill:begin -->
## Dashild

This app uses Dashild for its admin panel. Read the Dashild skill before
changing resources, policies, actions, or the Prisma schema:

- `.claude/skills/dashild/SKILL.md`
- `.opencode/skills/dashild/SKILL.md`

Verify every change with `pnpm dashild doctor` and `pnpm build`.
<!-- dashild:skill:end -->
