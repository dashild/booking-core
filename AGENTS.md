## Booking Core

- Usa Porto para inspeccionar y restaurar dependencias (`porto doctor`, `porto install --js --locked`); usa pnpm para ejecutar scripts.
- Lerd solo provee PostgreSQL. No reinicies ni reprovisiones el servicio compartido. Usa `booking_core_testing` para pruebas con escritura.
- Dashild es el panel: registra recursos mediante su CLI y aplica las políticas en el servidor. Conserva los cambios upstream fuera de esta aplicación.
- Mantén un esquema Prisma y un historial de migraciones. Verifica los cambios con `pnpm dashild doctor`, `pnpm lint`, `pnpm typecheck` y los smoke tests de Node y el despliegue de Netlify.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
