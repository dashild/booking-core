# Créditos y licencias de la demo

## Marca de demostración

La demo usa la marca ficticia **Norte Barbería**. Los nombres, teléfonos, correos, direcciones y redes sociales del seed son datos de ejemplo y deben sustituirse por los reales del cliente antes de publicar.

- `public/icon-192.png`, `public/icon-512.png`, `public/icon-maskable-512.png`, `public/favicon.ico` y `src/app/icon.svg`: logotipo original de la plantilla (icono de tijeras sobre fondo oscuro).
- `public/images/barber/og.jpg`: imagen social compuesta para la demo a partir de `hero-1600.webp` y texto de marca.
- `src/app/apple-icon.png`: icono original derivado del SVG.

## Fotografías

Las fotografías de `public/images/barber/` son recursos de stock de **Unsplash**:

- Licencia: [Unsplash License](https://unsplash.com/license) — uso comercial gratuito, sin atribución obligatoria.
- No representan al equipo ni a clientes reales. En la landing, el bloque de equipo usa monogramas cuando no hay `photoUrl` propio, precisamente para no presentar stock como empleados.
- Archivos y uso:
  - `hero-1600.webp`, `hero-800.webp`: portada y bloque de ubicación.
  - `barber-1000.webp`: equipo/galería.
  - `beard-1000.webp`: bloque de filosofía.
  - `cut-1000.webp`, `fade-1000.webp`, `shave-1000.webp`, `chair-1000.webp`, `tools-1000.webp`: galería y filosofía.

Para vender la plantilla a un negocio real, sustitúyelas por fotos propias del local y del equipo manteniendo los mismos nombres o actualizando las rutas en `src/templates/norte-barberia/manifest.ts` (y en el manifiesto de la plantilla activa si aplica).

> **Nota de auditoría (BookingCore 1.0):** para la plantilla comercial/distribución licenciada, las fotos de stock de Unsplash deben sustituirse por fotografías propias, encargadas o con licencia explícita de redistribución dentro de una plantilla; documentar autoría/licencia. Ver `BC-LIC-01` en `TODO.md`, `docs/scope-1.0.md` y `docs/asset-provenance.md`. Esta nota **no constituye dictamen legal ni certifica cumplimiento**; la revisión legal/DJ y el `LICENSE`/EULA definitivos siguen pendientes (ver `LICENSE-DRAFT.md`, borrador no vinculante).

## Tipografías

- **Bebas Neue** (`public/fonts/bebas-neue-latin.woff2`): Ryoichi Tsunekawa — SIL Open Font License 1.1.
- **Manrope** (`public/fonts/manrope-latin.woff2`): Mikhail Sharanda — SIL Open Font License 1.1.

Ambas se sirven localmente desde `public/fonts/` y se precargan en la landing.

Para la personalización de tipografía del panel se incluyen también en `public/fonts/panel/` (WOFF2 latino, sin peticiones a Google en tiempo de ejecución), bajo SIL Open Font License 1.1:

- **Inter**, **Roboto**, **Open Sans**, **Lato**, **Montserrat**, **Poppins**, **Raleway**, **Nunito**, **Oswald** y **Playfair Display** (Google Fonts).

## Dependencias principales

- Next.js, React, Prisma: MIT / Apache 2.0 según el proyecto.
- Dashild `0.1.0-alpha.27`: MIT (versión fijada en `package.json` y `THIRD_PARTY_NOTICES.md`).
- CalendarKit Pro `2.0.0`: MIT.
- Better Auth `1.7.32`: MIT (con `@better-auth/passkey` `1.7.32`, MIT).
- Servicios externos: Netlify, Neon y Resend tienen sus propios términos y planes.
