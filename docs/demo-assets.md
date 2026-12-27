# Créditos y licencias de la demo

## Marca de demostración

La demo usa la marca ficticia **Norte Barbería**. Los nombres, teléfonos, correos, direcciones y redes sociales del seed son datos de ejemplo y deben sustituirse por los reales del cliente antes de publicar.

- `public/icon-192.png`, `public/icon-512.png`, `public/icon-maskable-512.png`, `public/favicon.ico` y `src/app/icon.svg`: logotipo original de la plantilla (icono de tijeras sobre fondo oscuro).
- `public/images/barber/og.jpg`: imagen social compuesta para la demo a partir de `hero-1600.webp` y texto de marca.
- `src/app/apple-icon.png`: icono original derivado del SVG.

## Ilustraciones propias de la plantilla

Las imágenes de `public/images/barber/` han sido **sustituidas por ilustraciones SVG propias** generadas para BookingCore y derivados WebP/JPG; **ya no hay stock de Unsplash en el repositorio**:

- Origen y autoría **declarados BookingCore** (proyecto); queda **pendiente confirmación formal de autoría/cesión por Daljomar** y revisión legal antes de comercializar. No se inventa autor individual ni entidad legal.
- SVG fuente propios: `hero.svg`, `chair.svg`, `fade.svg`, `beard.svg`, `beard-tall.svg`, `tools.svg`, `cut.svg`, `barber.svg`, `shave.svg`, `og.svg` y `logo.svg` (este último logotipo original de plantilla).
- Derivados usados por el manifiesto: `hero-800.webp`, `hero-1600.webp`, `barber-1000.webp`, `beard-1000.webp`, `beard-tall-1000.webp` (filosofía), `cut-1000.webp`, `fade-1000.webp`, `shave-1000.webp`, `chair-1000.webp`, `tools-1000.webp` y `og.jpg`.
- Créditos: `src/templates/norte-barberia/manifest.ts` usa `credit: { href: "/creditos", labelKey: "footer.photos" }`; `src/app/creditos/page.tsx` muestra solo recursos propios de plantilla y los textos legales ES/EN ya no mencionan Unsplash.

Para personalizar una instalación real, sustituye estos assets en el panel/`MediaAsset` o actualiza el manifiesto de la plantilla activa y documenta autoría/licencia en `docs/asset-provenance.md`. No uses fotos de stock de terceros sin derecho de redistribución documentado.

> **Nota legal:** ver `BC-LIC-01` en `TODO.md`, `docs/scope-1.0.md`, `docs/asset-provenance.md` y `docs/legal-open-items.md`. Esta nota **no constituye dictamen legal ni certifica cumplimiento**; la confirmación formal de autoría/cesión, la validación legal/DJ y el `LICENSE`/EULA definitivo siguen pendientes (ver `LICENSE-DRAFT.md`, borrador no vinculante).

## Aislamiento de la demo

La demo pública exige `DEMO_MODE=true` **y** coincidencia exacta de host y nombre de base mediante `DEMO_ALLOWED_DB_HOSTS` **y** `DEMO_ALLOWED_DB_NAMES` (fail-closed si falta o no coincide; el hostname solo no basta). Usa una base/rama dedicada con backup previo; nunca la apuntes a una base de cliente. Ver `docs/installation.md` y `docs/security.md`.

## Tipografías

- **Bebas Neue** (`public/fonts/bebas-neue-latin.woff2`): Ryoichi Tsunekawa — SIL Open Font License 1.1.
- **Manrope** (`public/fonts/manrope-latin.woff2`): Mikhail Sharanda — SIL Open Font License 1.1.

Ambas se sirven localmente desde `public/fonts/` y se precargan en la landing.

Para la personalización de tipografía del panel se incluyen también en `public/fonts/panel/` (WOFF2 latino, sin peticiones a Google en tiempo de ejecución), bajo SIL Open Font License 1.1:

- **Inter**, **Roboto**, **Open Sans**, **Lato**, **Montserrat**, **Poppins**, **Raleway**, **Nunito**, **Oswald** y **Playfair Display** (Google Fonts).

## Dependencias principales

- Next.js, React, Prisma: MIT / Apache 2.0 según el proyecto.
- Dashild `0.1.0-alpha.28`: MIT (versión fijada en `package.json` y `THIRD_PARTY_NOTICES.md`).
- CalendarKit Pro `2.0.0`: MIT.
- Better Auth `1.7.32`: MIT (con `@better-auth/passkey` `1.7.32`, MIT).
- `pdf-lib@1.17.1` y `@pdf-lib/fontkit@1.1.1`: MIT (informes PDF); Lato OFL-1.1 embebida.
- Servicios externos: Netlify, Neon y Resend tienen sus propios términos y planes.
- Inventario completo y textos: `THIRD_PARTY_NOTICES.md`, `docs/licenses-inventory.{json,md}` y `licenses/`.
