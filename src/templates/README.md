# Plantillas de BookingCore

Contrato y registro de plantillas sectoriales (ADR-003, `BC-TPL-01`). Una
plantilla define composición pública, tema permitido, assets base, SEO y copy
por defecto; **nunca** contiene reglas de negocio, validaciones críticas,
precios, ocupación ni Server Actions.

## Estructura

```
src/templates/
  types.ts                  # TemplateDefinition, TemplateTheme, assets, features…
  registry.ts               # registro, validación, resolveTemplateSlug, getActiveTemplate
  norte-barberia/manifest.ts
  centro-estetica/manifest.ts
```

- Los textos ES/EN viven en una única fuente de verdad:
  `src/messages/{es,en}.json`, bajo `templates.<slug>` (`copyNamespace` del
  manifest). La paridad ES/EN la cubren `tests/unit/i18n.test.ts` y
  `tests/unit/templates.test.ts`.
- Los assets propios viven en `public/images/<plantilla>/`; Centro de estética
  usa SVG/WebP propios creados para BookingCore en `public/images/estetica/`
  (ilustraciones SVG/WebP propias declaradas por BookingCore). Norte Barbería
  usa ilustraciones SVG/WebP/JPG propias en `public/images/barber/`
  (`hero.svg`, `chair.svg`, `fade.svg`, `beard.svg`, `beard-tall.svg`,
  `tools.svg`, `cut.svg`, `barber.svg`, `shave.svg`, `og.svg`, `logo.svg` y
  derivados; sin stock de terceros) declaradas propias por BookingCore.
  En ambos casos la autoría/cesión formal por Daljomar y la revisión legal
  siguen pendientes (`BC-LIC-01`); ver `docs/asset-provenance.md`.

## Contrato (`TemplateDefinition`)

| Campo | Descripción |
| --- | --- |
| `slug` | Identificador único, `^[a-z0-9]+(?:-[a-z0-9]+)*$` (igual que el CHECK de `BusinessSettings.templateSlug`). |
| `version` | Semver `x.y.z` de la plantilla. |
| `locales` | Locales soportados, siempre `["es", "en"]`. |
| `theme` | Solo tokens permitidos: `primary`, `accent`, `background`, `surface`, `text`, `muted`, `danger`, `success`, `warning`, `info` (hex `#rrggbb`) y `font` (fuente local ya servida). Los estados se validan con contraste AA en ambos temas. |
| `publicLayout` | `classic` (display Bebas Neue) o `editorial` (display Manrope). |
| `heroVariant` | `full-bleed` (imagen a sangre) o `split` (dos columnas). |
| `galleryVariant` | `grid` o `collage`. |
| `assets` | `logo`, `hero` (con `srcSet`/`sizes` opcionales), `gallery[]`, `og`, `philosophy[]`, `location[]` y `credit` opcional (`href` + `labelKey`). Todas las rutas son locales (`/images/...`). |
| `seoType` | `HairSalon` o `BeautySalon` para el JSON-LD `@type`. |
| `seedKey` | Clave del seed demo asociado (`norte-barberia`, `centro-estetica`). |
| `features` | Capacidades declarativas: `sharedResources`, `groupSessions`. |
| `copyNamespace` | `templates.<slug>`; el landing resuelve su copy con `next-intl` desde ahí. |

Los tokens de tema se inyectan como variables CSS `--tpl-*` desde
`templateThemeStyle()` (`src/lib/template.ts`) en `<html>` y en el wrapper
público. `--tpl-on-primary` / `--tpl-on-accent` se derivan por contraste WCAG
del color correspondiente. Los tokens de estado viven en `TemplateTheme`
(`danger`, `success`, `warning`, `info`) porque cada plantilla debe declarar
colores accesibles sobre su propio fondo; sus variantes `-bg` (mezcla 12% con
`surface`) y `-border` (color base, ≥3:1 UI) se derivan en `globals.css` como
`--tpl-<estado>-bg` / `--tpl-<estado>-border`. El área cliente y las rutas
públicas compartidas sí consumen `--tpl-*`; el panel Dashild conserva sus
tokens semánticos propios.

## Selección de la plantilla activa

`getActiveTemplate()` (Server Components / metadata) resuelve en este orden:

1. `process.env.TEMPLATE_SLUG`, validado contra el registro. Si el formato o
   el slug no son válidos se registra un aviso (`console.warn`) y se continúa.
2. `BusinessSettings.templateSlug` (si existe en la BD).
3. `norte-barberia` por defecto.

`resolveTemplateSlug({ envSlug, settingSlug, warn })` implementa la prioridad
de forma pura (sin BD) para pruebas y diagnóstico.

### Seleccionar Centro de estética

```bash
TEMPLATE_SLUG=centro-estetica
```

En una instalación existente, cambiar la plantilla **no es automático**: los
textos, servicios, personal, horarios y assets de negocio viven en BD y
`BusinessSettings.templateSlug` debe actualizarse mediante una operación o
migración explícita (coordinada con el seed/migración de la instalación). El
landing, el layout, el tema, los assets por defecto, el SEO y el copy de la
nueva plantilla se aplican en cuanto la selección queda fijada.

## Añadir una plantilla

1. Crear `src/templates/<slug>/manifest.ts` (y `index.ts`) que exporte un
   `TemplateDefinition` con `copyNamespace: "templates.<slug>"`.
2. Añadir sus assets propios (con licencia/procedencia documentada) en
   `public/images/<slug>/`.
3. Añadir `templates.<slug>.*` en `src/messages/es.json` y
   `src/messages/en.json` con las claves de landing, días, footer y alts de
   todos los assets (paridad ES/EN).
4. Registrar el manifest en `src/templates/registry.ts`
   (`REGISTERED_TEMPLATES`). El registro se valida al cargar el módulo.
5. Ampliar `tests/unit/templates.test.ts` si la plantilla añade variantes o
   features nuevas y verificar `pnpm typecheck`, `pnpm lint` y tests unitarios.
6. No duplicar rutas, Server Actions ni reglas de dominio; las rutas
   compartidas (`/reservar`, `/cuenta`, `/reservar/confirmacion`, `/dashboard`)
   viven en core.
