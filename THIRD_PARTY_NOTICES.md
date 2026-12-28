# THIRD_PARTY_NOTICES — BookingCore

> **ESTADO: BORRADOR GENERADO PARA REVISIÓN LEGAL/DJ (`BC-LIC-01`).** Este archivo recopila el inventario de licencias de terceros a partir de `pnpm-lock.yaml`, `package.json` y `node_modules`, los avisos de copyright/atribución declarados por cada paquete (sin inventar titulares), los textos estándar completos de MIT, ISC, Apache-2.0 y OFL-1.1, y enlaces/avisos de licencias en revisión. No constituye dictamen legal ni certifica cumplimiento. El `LICENSE`/EULA definitivo, la validación legal de avisos y textos, y los assets pendientes (estado de sustitución de imágenes Norte Barbería y autoría/cesión de assets propios) siguen requiriendo revisión legal y aprobación de Daljomar antes de distribuir o comercializar BookingCore.

- **Documento:** `THIRD_PARTY_NOTICES.md` (generado por `scripts/licenses-inventory.ts`; no editar a mano: regenerar con el comando indicado).
- **Generado (referencia):** 2026-12-28T13:18:06+01:00
- **Comando de regeneración:** `pnpm exec tsx scripts/licenses-inventory.ts`
- **Inventario completo (JSON/Markdown):** `docs/licenses-inventory.json`, `docs/licenses-inventory.md`.
- **Borrador de licencia/EULA propia:** `LICENSE-DRAFT.md` (no vinculante, pendiente de validación legal y aprobación de Daljomar; BookingCore no es open source salvo decisión expresa del titular).
- **Procedencia de assets y fuentes:** `docs/asset-provenance.md` y `docs/demo-assets.md`; **pendientes legales abiertos:** `docs/legal-open-items.md`.
- **Textos de licencia:** `licenses/MIT.txt`, `licenses/ISC.txt`, `licenses/Apache-2.0.txt`, `licenses/OFL-1.1.txt`; avisos de fuentes: `licenses/FONT-NOTICES.md`; índice: `licenses/README.md`.

## Resumen del inventario

- Dependencias de producción (runtime): **467** (22 directas, 445 transitivas).
- Dependencias de desarrollo: **383** (15 directas, 368 transitivas; herramientas de build/pruebas no incluidas como runtime).
- Clasificación runtime: 465 permisivas, 2 en revisión, 0 bloqueadas, 0 desconocidas.
- Clasificación desarrollo: 378 permisivas, 5 en revisión, 0 bloqueadas, 0 desconocidas.

### Licencias presentes

| Licencia | Runtime | Desarrollo | Total |
|---|---:|---:|---:|
| MIT | 390 | 306 | 696 |
| Apache-2.0 | 21 | 38 | 59 |
| ISC | 29 | 19 | 48 |
| BSD-2-Clause | 4 | 8 | 12 |
| BSD-3-Clause | 10 | 2 | 12 |
| BlueOak-1.0.0 | 4 | 0 | 4 |
| MPL-2.0 | 0 | 4 | 4 |
| 0BSD | 2 | 0 | 2 |
| Unlicense | 0 | 2 | 2 |
| (MIT AND Zlib) | 1 | 0 | 1 |
| (MIT OR CC0-1.0) | 1 | 0 | 1 |
| Apache-2.0 AND MIT | 1 | 0 | 1 |
| CC-BY-4.0 | 1 | 0 | 1 |
| CC0-1.0 | 0 | 1 | 1 |
| EPL-2.0 | 0 | 1 | 1 |
| LGPL-3.0-or-later | 1 | 0 | 1 |
| MIT and ISC | 0 | 1 | 1 |
| MIT AND ISC AND BSD-3-Clause | 1 | 0 | 1 |
| MIT-0 | 1 | 0 | 1 |
| Python-2.0 | 0 | 1 | 1 |

## Hallazgos que requieren revisión legal/DJ

| Estado | Paquete | Versión | Licencia | Ámbito | Motivo |
|---|---|---|---|---|---|
| review | @img/sharp-libvips-linux-x64 | 1.3.5 | LGPL-3.0-or-later | runtime (transitive-runtime) | Licencia con obligaciones de copyleft débil/atribución: revisar distribución y avisos |
| review | caniuse-lite | 1.0.30001834 | CC-BY-4.0 | runtime (transitive-runtime) | Licencia con obligaciones de copyleft débil/atribución: revisar distribución y avisos |
| review | @axe-core/playwright | 4.14.1 | MPL-2.0 | development (direct-dev) | Licencia con obligaciones de copyleft débil/atribución: revisar distribución y avisos |
| review | axe-core | 4.14.1 | MPL-2.0 | development (transitive-dev) | Licencia con obligaciones de copyleft débil/atribución: revisar distribución y avisos |
| review | elkjs | 0.11.1 | EPL-2.0 | development (transitive-dev) | Licencia con obligaciones de copyleft débil/atribución: revisar distribución y avisos |
| review | lightningcss | 1.32.0 | MPL-2.0 | development (transitive-dev) | Licencia con obligaciones de copyleft débil/atribución: revisar distribución y avisos |
| review | lightningcss-linux-x64-gnu | 1.32.0 | MPL-2.0 | development (transitive-dev) | Licencia con obligaciones de copyleft débil/atribución: revisar distribución y avisos |

**Notas de revisión:**
- `LGPL-3.0-or-later` detectado en dependencia nativa opcional (`@img/sharp-libvips-linux-x64`, cadena de `sharp` usada por Next.js para optimización de imágenes). Confirmar si se distribuye el binario y obligaciones LGPL (avisos, código fuente/binario, reemplazo); considerar desactivar optimización de imágenes o excluir el binario si no se considera aceptable.
- `MPL-2.0` en herramientas de desarrollo (`axe-core`, `@axe-core/playwright`, `lightningcss`): permisiva a nivel de archivo; conservar avisos si se redistribuye el paquete tal cual y no mezclar código propio en esos archivos.
- `CC-BY-4.0` en datos de `caniuse-lite` (pertenece a la cadena de build de Next.js): requiere atribución si se redistribuye ese dataset; verificar si queda incluido en el artefacto distribuido.
- `EPL-2.0` detectado (p. ej. `elkjs` en desarrollo): revisar si se usa solo en build/pruebas y conservar avisos aplicables.

## Componentes destacados

### Framework, panel y dominio

| Paquete | Versión | Licencia declarada | Ámbito | Autor / Repositorio |
|---|---|---|---|---|
| @better-auth/passkey | 1.7.32 | MIT | direct-runtime | https://github.com/better-auth/better-auth |
| @dashild/admin | 0.1.0-alpha.29 | MIT | direct-runtime | Daljomar Morillo — https://github.com/dashild/dashild |
| @dashild/core | 0.1.0-alpha.29 | MIT | direct-runtime | Daljomar Morillo — https://github.com/dashild/dashild |
| @prisma/adapter-pg | 7.10.1 | Apache-2.0 | direct-runtime | Tom Houlé <houle@prisma.io> — https://github.com/prisma/orm |
| @prisma/client | 7.10.1 | Apache-2.0 | direct-runtime | Tim Suchanek <suchanek@prisma.io> — https://github.com/prisma/orm |
| better-auth | 1.7.32 | MIT | direct-runtime | https://github.com/better-auth/better-auth |
| calendarkit-pro | 2.0.0 | MIT | direct-runtime | CalendarKit Team — https://github.com/Zesor/calendarkit-pro |
| next | 16.5.2 | MIT | direct-runtime | vercel/next.js |
| next-intl | 4.17.5 | MIT | direct-runtime | Jan Amann <jan@amann.work> — https://github.com/amannn/next-intl |
| nodemailer | 11.2.0 | MIT-0 | direct-runtime | Andris Reinman — https://github.com/nodemailer/nodemailer |
| react | 19.3.1 | MIT | direct-runtime | https://github.com/react/react |
| react-dom | 19.3.1 | MIT | direct-runtime | https://github.com/react/react |
| @dashild/cli | 0.1.0-alpha.29 | MIT | direct-dev | Daljomar Morillo — https://github.com/dashild/dashild |
| @dashild/prisma | 0.1.0-alpha.29 | MIT | direct-dev | Daljomar Morillo — https://github.com/dashild/dashild |
| prisma | 7.10.1 | Apache-2.0 | direct-dev | Tim Suchanek <suchanek@prisma.io> — https://github.com/prisma/orm |

- **Dashild** (`@dashild/core`, `@dashild/admin`, `@dashild/cli`, `@dashild/prisma`) `0.1.0-alpha.27`: MIT; copyright 2026 Daljomar Morillo (archivo `LICENSE` observado en node_modules).
- **CalendarKit Pro** `calendarkit-pro@2.0.0`: MIT; copyright 2024 Zesor (archivo `LICENSE` observado en node_modules; repositorio declarado `https://github.com/Zesor/calendarkit-pro`).
- **Better Auth** `better-auth@1.7.32` y `@better-auth/passkey@1.7.32`: MIT.
- **next-intl** `4.17.5`: MIT.
- **Nodemailer** `11.2.0`: `package.json` declara `MIT-0`; el archivo `LICENSE` observado en node_modules muestra texto estilo MIT (Copyright 2011-2023 Andris Reinman). Se registra la licencia declarada y se marca la discrepancia para revisión legal.
- **Prisma** (`prisma`, `@prisma/client`, `@prisma/adapter-pg`) `7.10.1`: Apache-2.0.
- **Next.js** `16.5.2`, **React**/**React DOM** `19.3.1`: MIT.

### Fuentes OFL servidas localmente

| Fuente | Autoría / diseñadores | Archivos | Licencia | Copyright / aviso |
|---|---|---|---|---|
| Bebas Neue | Ryoichi Tsunekawa | public/fonts/bebas-neue-latin.woff2 | SIL Open Font License 1.1 (OFL-1.1) | Copyright 2019 The Bebas Neue Project Authors |
| Manrope | Mikhail Sharanda | public/fonts/manrope-latin.woff2 | SIL Open Font License 1.1 (OFL-1.1) | Copyright 2019 The Manrope Project Authors |
| Inter | Rasmus Andersson | public/fonts/panel/inter-latin-400-700.woff2 | SIL Open Font License 1.1 (OFL-1.1) | Copyright 2016 The Inter Project Authors |
| Roboto | Christian Robertson, ParaType, Font Bureau | public/fonts/panel/roboto-latin-400-700.woff2 | SIL Open Font License 1.1 (OFL-1.1) | Copyright 2011 The Roboto Project Authors |
| Open Sans | Steve Matteson | public/fonts/panel/open-sans-latin-400-700.woff2 | SIL Open Font License 1.1 (OFL-1.1) | Copyright 2020 The Open Sans Project Authors |
| Lato | Łukasz Dziedzic | public/fonts/panel/lato-latin-400.woff2, public/fonts/panel/lato-latin-700.woff2 | SIL Open Font License 1.1 (OFL-1.1) | Copyright (c) 2011-2015 by tyPoland Lukasz Dziedzic (http://www.typoland.com/), Reserved Font Name "Lato" |
| Montserrat | Julieta Ulanovsky, Sol Matas, Juan Pablo del Peral, Jacques Le Bailly | public/fonts/panel/montserrat-latin-400-700.woff2 | SIL Open Font License 1.1 (OFL-1.1) | Copyright 2011 The Montserrat Project Authors |
| Poppins | Indian Type Foundry, Jonny Pinhorn, Ninad Kale | public/fonts/panel/poppins-latin-400.woff2, public/fonts/panel/poppins-latin-700.woff2 | SIL Open Font License 1.1 (OFL-1.1) | Copyright 2020 The Poppins Project Authors |
| Raleway | Matt McInerney, Pablo Impallari, Rodrigo Fuenzalida | public/fonts/panel/raleway-latin-400-700.woff2 | SIL Open Font License 1.1 (OFL-1.1) | Copyright 2010 The Raleway Project Authors (impallari@gmail.com), Reserved Font Name "Raleway" |
| Nunito | Vernon Adams, Cyreal, Jacques Le Bailly | public/fonts/panel/nunito-latin-400-700.woff2 | SIL Open Font License 1.1 (OFL-1.1) | Copyright 2014 The Nunito Project Authors |
| Oswald | Vernon Adams, Kalapi Gajjar, Cyreal | public/fonts/panel/oswald-latin-400-700.woff2 | SIL Open Font License 1.1 (OFL-1.1) | Copyright 2016 The Oswald Project Authors |
| Playfair Display | Claus Eggers Sørensen | public/fonts/panel/playfair-display-latin-400-700.woff2 | SIL Open Font License 1.1 (OFL-1.1) | Copyright 2017 The Playfair Display Project Authors, Reserved Font Name "Playfair Display" |

- Metadatos verificados contra `google/fonts` (carpeta `ofl/<familia>/METADATA.pb`) el 2026-12-27; las 12 familias declaran `license: OFL`.
- **Texto OFL-1.1 completo** incluido más abajo y en `licenses/OFL-1.1.txt`; avisos de fuentes también en `licenses/FONT-NOTICES.md`. **Pendiente legal/DJ:** validar la inclusión y acompañar las fuentes con este aviso y licencia en el paquete de distribución.
- **Lato, Raleway y Playfair Display** declaran Reserved Font Names; no renombrar ficheros modificados con esos nombres sin revisar OFL.

### Assets y plantillas

- Logotipo/iconos/favicon originales de BookingCore (ver `docs/asset-provenance.md`); autoría/cesión formal pendiente de confirmación por Daljomar.
- Imágenes de `public/images/barber/`: estado de sustitución del stock Unsplash original y criterios en `docs/asset-provenance.md`; **pendientes de confirmación formal de autoría/cesión por Daljomar** (`BC-LIC-01`). Si la sustitución observada no se consolida, el stock Unsplash original sigue pendiente de sustitución.
- Segunda plantilla Centro de estética (`public/images/estetica/`): original declarado para BookingCore; autoría/cesión pendiente de confirmación formal de Daljomar (ver `docs/asset-provenance.md`).

## Dependencias directas de producción

| Paquete | Versión | Licencia | Estado | Autor / Repositorio |
|---|---|---|---|---|
| @better-auth/passkey | 1.7.32 | MIT | permissive | https://github.com/better-auth/better-auth |
| @dashild/admin | 0.1.0-alpha.29 | MIT | permissive | Daljomar Morillo — https://github.com/dashild/dashild |
| @dashild/core | 0.1.0-alpha.29 | MIT | permissive | Daljomar Morillo — https://github.com/dashild/dashild |
| @js-temporal/polyfill | 0.5.1 | ISC | permissive | Philipp Dunkel <pip@pipobscure.com> — https://github.com/js-temporal/temporal-polyfill |
| @pdf-lib/fontkit | 1.1.1 | MIT | permissive | Andrew Dillon <andrew.dillon.j@gmail.com> — git://github.com/Hopding/fontkit |
| @prisma/adapter-pg | 7.10.1 | Apache-2.0 | permissive | Tom Houlé <houle@prisma.io> — https://github.com/prisma/orm |
| @prisma/client | 7.10.1 | Apache-2.0 | permissive | Tim Suchanek <suchanek@prisma.io> — https://github.com/prisma/orm |
| better-auth | 1.7.32 | MIT | permissive | https://github.com/better-auth/better-auth |
| calendarkit-pro | 2.0.0 | MIT | permissive | CalendarKit Team — https://github.com/Zesor/calendarkit-pro |
| date-fns | 4.4.0 | MIT | permissive | https://github.com/date-fns/date-fns |
| lucide-react | 1.93.0 | ISC | permissive | Eric Fennis — https://github.com/lucide-icons/lucide |
| next | 16.5.2 | MIT | permissive | vercel/next.js |
| next-intl | 4.17.5 | MIT | permissive | Jan Amann <jan@amann.work> — https://github.com/amannn/next-intl |
| nodemailer | 11.2.0 | MIT-0 | permissive | Andris Reinman — https://github.com/nodemailer/nodemailer |
| pdf-lib | 1.17.1 | MIT | permissive | Andrew Dillon <andrew.dillon.j@gmail.com> — https://github.com/Hopding/pdf-lib |
| pg | 8.23.1 | MIT | permissive | Brian Carlson <brian.m.carlson@gmail.com> — git://github.com/brianc/node-postgres |
| react | 19.3.1 | MIT | permissive | https://github.com/react/react |
| react-dom | 19.3.1 | MIT | permissive | https://github.com/react/react |
| shadcn | 4.24.1 | MIT | permissive | shadcn — https://github.com/shadcn-ui/ui |
| sonner | 2.0.8 | MIT | permissive | Emil Kowalski <e@emilkowal.ski> — https://github.com/emilkowalski/sonner |
| tw-animate-css | 1.5.0 | MIT | permissive | Luca Bosin — Wombosvideo/tw-animate-css |
| zod | 4.6.7 | MIT | permissive | Colin McDonnell <zod@colinhacks.com> — https://github.com/colinhacks/zod |

## Dependencias directas de desarrollo

Solo herramientas de build, tipado, lint y pruebas; no forman parte del runtime de producción, aunque algunas pueden intervenir en el build.

| Paquete | Versión | Licencia | Estado | Autor / Repositorio |
|---|---|---|---|---|
| @axe-core/playwright | 4.14.1 | MPL-2.0 | review | https://github.com/dequelabs/axe-core-npm |
| @dashild/cli | 0.1.0-alpha.29 | MIT | permissive | Daljomar Morillo — https://github.com/dashild/dashild |
| @dashild/prisma | 0.1.0-alpha.29 | MIT | permissive | Daljomar Morillo — https://github.com/dashild/dashild |
| @playwright/test | 1.66.0 | Apache-2.0 | permissive | Microsoft Corporation — https://github.com/microsoft/playwright |
| @tailwindcss/postcss | 4.3.3 | MIT | permissive | https://github.com/tailwindlabs/tailwindcss |
| @types/nodemailer | 8.0.2 | MIT | permissive | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/react | 19.3.4 | MIT | permissive | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/react-dom | 19.3.0 | MIT | permissive | https://github.com/DefinitelyTyped/DefinitelyTyped |
| dotenv | 18.0.10 | BSD-2-Clause | permissive | git://github.com/motdotla/dotenv |
| eslint | 9.39.5 | MIT | permissive | Nicholas C. Zakas <nicholas+npm@nczconsulting.com> — eslint/eslint |
| eslint-config-next | 16.5.2 | MIT | permissive | vercel/next.js |
| prisma | 7.10.1 | Apache-2.0 | permissive | Tim Suchanek <suchanek@prisma.io> — https://github.com/prisma/orm |
| tailwindcss | 4.3.3 | MIT | permissive | https://github.com/tailwindlabs/tailwindcss |
| tsx | 4.23.16 | MIT | permissive | Hiroki Osame <hiroki.osame@gmail.com> — privatenumber/tsx |
| typescript | 5.9.3 | Apache-2.0 | permissive | Microsoft Corp. — https://github.com/microsoft/TypeScript |

## Dependencias transitivas de producción (runtime)

| Paquete | Versión | Licencia | Autor / Repositorio |
|---|---|---|---|
| @babel/code-frame | 7.29.20 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/compat-data | 7.29.17 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/core | 7.29.20 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/generator | 7.29.20 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-annotate-as-pure | 7.29.17 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-compilation-targets | 7.29.17 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-create-class-features-plugin | 7.29.20 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-globals | 7.29.17 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-member-expression-to-functions | 7.29.18 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-module-imports | 7.29.17 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-module-transforms | 7.29.20 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-optimise-call-expression | 7.29.17 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-plugin-utils | 7.29.17 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-replace-supers | 7.29.17 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-skip-transparent-expression-wrappers | 7.29.17 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-string-parser | 7.29.20 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-validator-identifier | 7.29.20 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-validator-option | 7.29.17 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helpers | 7.29.20 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/parser | 7.29.20 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/plugin-syntax-jsx | 7.29.17 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/plugin-syntax-typescript | 7.29.17 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/plugin-transform-modules-commonjs | 7.29.17 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/plugin-transform-typescript | 7.29.20 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/preset-typescript | 7.29.17 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/template | 7.29.17 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/traverse | 7.29.20 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/types | 7.29.20 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @better-auth/core | 1.7.32 | MIT | https://github.com/better-auth/better-auth |
| @better-auth/drizzle-adapter | 1.7.32 | MIT | https://github.com/better-auth/better-auth |
| @better-auth/kysely-adapter | 1.7.32 | MIT | https://github.com/better-auth/better-auth |
| @better-auth/memory-adapter | 1.7.32 | MIT | https://github.com/better-auth/better-auth |
| @better-auth/mongo-adapter | 1.7.32 | MIT | https://github.com/better-auth/better-auth |
| @better-auth/prisma-adapter | 1.7.32 | MIT | https://github.com/better-auth/better-auth |
| @better-auth/telemetry | 1.7.32 | MIT | https://github.com/better-auth/better-auth |
| @better-auth/utils | 0.5.3 | MIT | Bereket Engida — https://github.com/better-auth/utils |
| @better-fetch/fetch | 1.3.3 | MIT | https://github.com/better-auth/better-fetch |
| @dnd-kit/accessibility | 3.1.1 | MIT | Claudéric Demers — https://github.com/clauderic/dnd-kit |
| @dnd-kit/core | 6.3.1 | MIT | Claudéric Demers — https://github.com/clauderic/dnd-kit |
| @dnd-kit/utilities | 3.2.2 | MIT | Claudéric Demers — https://github.com/clauderic/dnd-kit |
| @dotenvx/dotenvx | 1.75.1 | BSD-3-Clause | @motdotla — https://github.com/dotenvx/dotenvx |
| @dotenvx/primitives | 0.8.0 | BSD-3-Clause | @motdotla — https://github.com/dotenvx/dotenvx |
| @eloqnt/config | 0.1.2 | MIT | https://github.com/amannn/next-intl |
| @eloqnt/extractor | 0.1.2 | MIT | https://github.com/amannn/next-intl |
| @eloqnt/format-json | 0.1.2 | MIT | https://github.com/amannn/next-intl |
| @eloqnt/format-po | 0.1.3 | MIT | https://github.com/amannn/next-intl |
| @eloqnt/icu-minify | 4.16.1 | MIT | Jan Amann <jan@amann.work> — https://github.com/amannn/next-intl |
| @eloqnt/messages | 0.1.0 | MIT | https://github.com/amannn/next-intl |
| @eloqnt/po-parser | 2.2.1 | MIT | https://github.com/amannn/next-intl |
| @eloqnt/swc-plugin-extractor | 4.15.3 | MIT | Jan Amann <jan@amann.work> — https://github.com/amannn/next-intl |
| @floating-ui/core | 1.8.0 | MIT | atomiks — https://github.com/floating-ui/floating-ui |
| @floating-ui/dom | 1.8.0 | MIT | atomiks — https://github.com/floating-ui/floating-ui |
| @floating-ui/react-dom | 2.1.9 | MIT | atomiks — https://github.com/floating-ui/floating-ui |
| @floating-ui/utils | 0.2.12 | MIT | atomiks — https://github.com/floating-ui/floating-ui |
| @formatjs/fast-memoize | 3.1.8 | MIT | Long Ho <holevietlong@gmail.com> — formatjs/formatjs |
| @formatjs/icu-messageformat-parser | 3.5.23 | MIT | https://github.com/formatjs/formatjs |
| @formatjs/icu-skeleton-parser | 2.1.13 | MIT | https://github.com/formatjs/formatjs |
| @formatjs/intl-localematcher | 0.10.4 | MIT | Long Ho <holevietlong@gmail.com> — formatjs/formatjs |
| @hexagon/base64 | 1.1.28 | MIT | Hexagon <github.com/hexagon> — https://github.com/hexagon/base64 |
| @hookform/resolvers | 7.0.21 | MIT | bluebill1049 <bluebill1049@hotmail.com> — https://github.com/react-hook-form/resolvers |
| @img/colour | 1.1.0 | MIT | https://github.com/lovell/colour |
| @img/sharp-libvips-linux-x64 | 1.3.5 | LGPL-3.0-or-later | Lovell Fuller <npm@lovell.info> — https://github.com/lovell/sharp-libvips |
| @img/sharp-linux-x64 | 0.35.6 | Apache-2.0 | Lovell Fuller <npm@lovell.info> — https://github.com/lovell/sharp |
| @isaacs/nonrecursive-glob-match | 1.1.0 | BlueOak-1.0.0 | — |
| @jridgewell/gen-mapping | 0.3.13 | MIT | Justin Ridgewell <justin@ridgewell.name> — https://github.com/jridgewell/sourcemaps |
| @jridgewell/remapping | 2.3.5 | MIT | Justin Ridgewell <justin@ridgewell.name> — https://github.com/jridgewell/sourcemaps |
| @jridgewell/resolve-uri | 3.1.3 | MIT | Justin Ridgewell <justin@ridgewell.name> — https://github.com/jridgewell/resolve-uri |
| @jridgewell/sourcemap-codec | 1.6.0 | MIT | Justin Ridgewell <justin@ridgewell.name> — https://github.com/jridgewell/sourcemaps |
| @jridgewell/trace-mapping | 0.3.31 | MIT | Justin Ridgewell <justin@ridgewell.name> — https://github.com/jridgewell/sourcemaps |
| @levischuck/tiny-cbor | 0.2.13 | MIT | https://github.com/LeviSchuck/tiny-cbor |
| @modelcontextprotocol/core | 2.5.0 | Apache-2.0 | Anthropic, PBC (https://anthropic.com) — https://github.com/modelcontextprotocol/typescript-sdk |
| @modelcontextprotocol/server | 2.5.0 | Apache-2.0 | Anthropic, PBC (https://anthropic.com) — https://github.com/modelcontextprotocol/typescript-sdk |
| @next/env | 16.5.2 | MIT | Next.js Team <support@vercel.com> — https://github.com/vercel/next.js |
| @next/safe-image-optimization | 0.0.5 | MIT | https://github.com/vercel-labs/next-safe-image-optimization |
| @next/safe-image-optimization-linux-x64-gnu | 0.0.5 | MIT | https://github.com/vercel-labs/next-safe-image-optimization |
| @next/swc-linux-x64-gnu | 16.5.2 | MIT | https://github.com/vercel/next.js |
| @noble/ciphers | 2.5.0 | MIT | Paul Miller (https://paulmillr.com) — https://github.com/paulmillr/noble-ciphers |
| @noble/hashes | 2.5.0 | MIT | Paul Miller (https://paulmillr.com) — https://github.com/paulmillr/noble-hashes |
| @nodelib/fs.scandir | 2.1.5 | MIT | https://github.com/nodelib/nodelib/tree/master/packages/fs/fs.scandir |
| @nodelib/fs.stat | 2.0.5 | MIT | https://github.com/nodelib/nodelib/tree/master/packages/fs/fs.stat |
| @nodelib/fs.walk | 1.2.8 | MIT | https://github.com/nodelib/nodelib/tree/master/packages/fs/fs.walk |
| @opentelemetry/api | 1.9.1 | Apache-2.0 | OpenTelemetry Authors — open-telemetry/opentelemetry-js |
| @parcel/watcher | 2.6.0 | MIT | https://github.com/parcel-bundler/watcher |
| @parcel/watcher-linux-x64-glibc | 2.6.0 | MIT | https://github.com/parcel-bundler/watcher |
| @pdf-lib/standard-fonts | 1.0.0 | MIT | Andrew Dillon <andrew.dillon.j@gmail.com> — https://github.com/Hopding/standard-fonts |
| @pdf-lib/upng | 1.0.1 | MIT | photopea (https://github.com/photopea) — https://github.com/Hopding/upng |
| @peculiar/asn1-android | 2.11.1 | MIT | PeculiarVentures, LLC — https://github.com/PeculiarVentures/asn1-schema |
| @peculiar/asn1-cms | 2.11.1 | MIT | PeculiarVentures, LLC — https://github.com/PeculiarVentures/asn1-schema |
| @peculiar/asn1-csr | 2.11.1 | MIT | PeculiarVentures, LLC — https://github.com/PeculiarVentures/asn1-schema |
| @peculiar/asn1-ecc | 2.11.1 | MIT | PeculiarVentures, LLC — https://github.com/PeculiarVentures/asn1-schema |
| @peculiar/asn1-pfx | 2.11.1 | MIT | PeculiarVentures, LLC — https://github.com/PeculiarVentures/asn1-schema |
| @peculiar/asn1-pkcs8 | 2.11.1 | MIT | PeculiarVentures, LLC — https://github.com/PeculiarVentures/asn1-schema |
| @peculiar/asn1-pkcs9 | 2.11.1 | MIT | PeculiarVentures, LLC — https://github.com/PeculiarVentures/asn1-schema |
| @peculiar/asn1-rsa | 2.11.1 | MIT | PeculiarVentures, LLC — https://github.com/PeculiarVentures/asn1-schema |
| @peculiar/asn1-schema | 2.11.1 | MIT | PeculiarVentures, LLC — https://github.com/PeculiarVentures/asn1-schema |
| @peculiar/asn1-x509 | 2.11.1 | MIT | PeculiarVentures, LLC — https://github.com/PeculiarVentures/asn1-schema |
| @peculiar/asn1-x509-attr | 2.11.1 | MIT | PeculiarVentures, LLC — https://github.com/PeculiarVentures/asn1-schema |
| @peculiar/utils | 2.0.3 | MIT | PeculiarVentures — https://github.com/PeculiarVentures/pvtsutils |
| @peculiar/x509 | 1.14.3 | MIT | Peculiar Ventures LLC — https://github.com/PeculiarVentures/x509 |
| @prisma/client-runtime-utils | 7.10.1 | Apache-2.0 | https://github.com/prisma/orm |
| @prisma/debug | 7.10.1 | Apache-2.0 | Tim Suchanek <suchanek@prisma.io> — https://github.com/prisma/orm |
| @prisma/driver-adapter-utils | 7.10.1 | Apache-2.0 | Alberto Schiabel <schiabel@prisma.io> — https://github.com/prisma/orm |
| @radix-ui/react-accessible-icon | 1.2.3 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-accordion | 1.3.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-alert-dialog | 1.2.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-arrow | 1.1.20 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-aspect-ratio | 1.2.3 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-avatar | 1.3.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-checkbox | 1.4.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-collapsible | 1.2.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-collection | 1.2.3 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-compose-refs | 1.1.7 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-context | 1.3.2 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-context-menu | 2.4.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-dialog | 1.3.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-direction | 1.2.2 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-dismissable-layer | 1.2.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-dropdown-menu | 2.2.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-focus-guards | 1.2.2 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-focus-scope | 1.3.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-form | 0.3.3 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-hover-card | 1.2.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-id | 1.1.6 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-label | 2.1.20 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-menu | 2.2.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-menubar | 1.2.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-navigation-menu | 1.4.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-one-time-password-field | 0.2.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-password-toggle-field | 0.2.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-popover | 1.3.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-popper | 1.4.3 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-portal | 1.2.3 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-presence | 1.1.13 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-primitive | 2.2.3 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-progress | 1.2.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-radio-group | 1.5.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-roving-focus | 1.2.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-scroll-area | 1.4.3 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-select | 2.4.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-separator | 1.2.3 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-slider | 1.6.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-slot | 1.5.3 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-switch | 1.4.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-tabs | 1.2.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-toast | 1.3.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-toggle | 1.2.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-toggle-group | 1.2.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-toolbar | 1.2.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-tooltip | 1.4.4 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-use-callback-ref | 1.1.7 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-use-controllable-state | 1.3.3 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-use-effect-event | 0.0.7 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-use-escape-keydown | 1.1.8 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-use-is-hydrated | 0.1.5 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-use-layout-effect | 1.1.6 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-use-previous | 1.1.6 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-use-size | 1.1.7 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-visually-hidden | 1.2.16 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/utils | 0.0.5 | MIT | https://github.com/radix-ui/primitives |
| @reduxjs/toolkit | 2.16.0 | MIT | Mark Erikson <mark@isquaredsoftware.com> — https://github.com/reduxjs/redux-toolkit |
| @schummar/icu-type-parser | 1.21.5 | MIT | Marco Schumacher <marco@schumacher.dev> — schummar/schummar-translate |
| @sec-ant/readable-stream | 0.4.1 | MIT | Ze-Zheng Wu — https://github.com/Sec-ant/readable-stream |
| @shadcn/registry | 0.3.1 | MIT | shadcn — https://github.com/shadcn-ui/ui |
| @simplewebauthn/browser | 13.3.0 | MIT | Matthew Miller <matthew@millerti.me> — https://github.com/MasterKale/SimpleWebAuthn |
| @simplewebauthn/server | 13.3.3 | MIT | Matthew Miller <matthew@millerti.me> — https://github.com/MasterKale/SimpleWebAuthn |
| @sindresorhus/merge-streams | 4.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/merge-streams |
| @standard-schema/spec | 1.1.0 | MIT | Colin McDonnell — https://github.com/standard-schema/standard-schema |
| @standard-schema/utils | 0.3.0 | MIT | Fabian Hiller — https://github.com/standard-schema/standard-schema |
| @swc/core | 1.16.32 | Apache-2.0 | 강동윤 <kdy1997.dev@gmail.com> — https://github.com/swc-project/swc |
| @swc/core-linux-x64-gnu | 1.16.32 | Apache-2.0 AND MIT | 강동윤 <kdy1997.dev@gmail.com> — https://github.com/swc-project/swc |
| @swc/counter | 0.1.3 | Apache-2.0 | 강동윤 <kdy1997.dev@gmail.com> — https://github.com/swc-project/pkgs |
| @swc/helpers | 0.5.24 | Apache-2.0 | 강동윤 <kdy1997.dev@gmail.com> — https://github.com/swc-project/swc |
| @swc/types | 0.1.28 | Apache-2.0 | 강동윤 <kdy1997.dev@gmail.com> — https://github.com/swc-project/swc |
| @tanstack/react-table | 8.21.3 | MIT | Tanner Linsley — https://github.com/TanStack/table |
| @tanstack/table-core | 8.21.3 | MIT | Tanner Linsley — https://github.com/TanStack/table |
| @ts-morph/common | 0.29.1 | MIT | David Sherret — https://github.com/dsherret/ts-morph |
| @types/d3-array | 3.2.2 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-color | 3.1.3 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-ease | 3.0.2 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-interpolate | 3.0.4 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-path | 3.1.1 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-scale | 4.0.9 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-shape | 3.2.0 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-time | 3.0.4 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-timer | 3.0.2 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/node | 22.20.8 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/pg | 8.23.1 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/use-sync-external-store | 0.0.6 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/validate-npm-package-name | 4.0.2 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| ajv | 8.20.0 | MIT | Evgeny Poberezkin — ajv-validator/ajv |
| ajv-formats | 2.1.1 | MIT | Evgeny Poberezkin — https://github.com/ajv-validator/ajv-formats |
| ansi-colors | 4.1.3 | MIT | Brian Woodward (https://github.com/doowb) — doowb/ansi-colors |
| ansi-regex | 5.0.1 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — chalk/ansi-regex |
| ansi-regex | 6.6.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com) — chalk/ansi-regex |
| asn1js | 3.1.0 | BSD-3-Clause | Yury Strozhevsky <yury@strozhevsky.com> — https://github.com/PeculiarVentures/ASN1.js |
| ast-types | 0.16.3 | MIT | Ben Newman <bn@cs.stanford.edu> — https://github.com/benjamn/ast-types |
| atomically | 1.7.0 | MIT | Fabio Spampinato <spampinabio@gmail.com> — https://github.com/fabiospampinato/atomically |
| balanced-match | 4.0.4 | MIT | git://github.com/juliangruber/balanced-match |
| baseline-browser-mapping | 2.11.44 | Apache-2.0 | https://github.com/web-platform-dx/baseline-browser-mapping |
| better-call | 1.4.6 | MIT | https://github.com/better-auth/better-call |
| brace-expansion | 5.1.5 | MIT | https://github.com/juliangruber/brace-expansion |
| braces | 3.0.3 | MIT | Jon Schlinkert (https://github.com/jonschlinkert) — micromatch/braces |
| browserslist | 4.29.6 | MIT | Andrey Sitnik <andrey@sitnik.es> — browserslist/browserslist |
| bundle-name | 4.1.1 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/bundle-name |
| caniuse-lite | 1.0.30001834 | CC-BY-4.0 | Ben Briggs <beneb.info@gmail.com> — browserslist/caniuse-lite |
| chalk | 5.6.2 | MIT | chalk/chalk |
| class-variance-authority | 0.7.1 | Apache-2.0 | Joe Bell (https://joebell.co.uk) — https://github.com/joe-bell/cva |
| cli-cursor | 5.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/cli-cursor |
| cli-spinners | 2.9.2 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/cli-spinners |
| client-only | 0.0.1 | MIT | https://reactjs.org/ |
| clsx | 2.1.1 | MIT | Luke Edwards <luke.edwards05@gmail.com> — lukeed/clsx |
| cn | 0.2.6 | MIT | https://github.com/shadcn-ui/cn |
| cn | 0.5.2 | MIT | https://github.com/shadcn-ui/cn |
| code-block-writer | 13.0.3 | MIT | David Sherret — https://github.com/dsherret/code-block-writer |
| commander | 11.1.0 | MIT | TJ Holowaychuk <tj@vision-media.ca> — https://github.com/tj/commander.js |
| commander | 14.0.3 | MIT | TJ Holowaychuk <tj@vision-media.ca> — https://github.com/tj/commander.js |
| conf | 10.2.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/conf |
| content-type | 2.1.0 | MIT | Douglas Christopher Wilson <doug@somethingdoug.com> — jshttp/content-type |
| convert-source-map | 2.0.0 | MIT | Thorsten Lorenz <thlorenz@gmx.de> — git://github.com/thlorenz/convert-source-map |
| cross-spawn | 7.1.2 | MIT | André Cruz <andre@moxy.studio> — git@github.com:moxystudio/node-cross-spawn |
| d3-array | 3.2.5 | ISC | Mike Bostock — https://github.com/d3/d3-array |
| d3-color | 3.1.1 | ISC | Mike Bostock — https://github.com/d3/d3-color |
| d3-ease | 3.0.2 | BSD-3-Clause | Mike Bostock — https://github.com/d3/d3-ease |
| d3-format | 3.1.3 | ISC | Mike Bostock — https://github.com/d3/d3-format |
| d3-interpolate | 3.0.2 | ISC | Mike Bostock — https://github.com/d3/d3-interpolate |
| d3-path | 3.1.1 | ISC | Mike Bostock — https://github.com/d3/d3-path |
| d3-scale | 4.0.3 | ISC | Mike Bostock — https://github.com/d3/d3-scale |
| d3-shape | 3.2.1 | ISC | Mike Bostock — https://github.com/d3/d3-shape |
| d3-time | 3.1.1 | ISC | Mike Bostock — https://github.com/d3/d3-time |
| d3-time-format | 4.1.1 | ISC | Mike Bostock — https://github.com/d3/d3-time-format |
| d3-timer | 3.0.2 | ISC | Mike Bostock — https://github.com/d3/d3-timer |
| debounce-fn | 4.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/debounce-fn |
| debug | 4.4.3 | MIT | Josh Junon (https://github.com/qix-) — git://github.com/debug-js/debug |
| decimal.js-light | 2.5.1 | MIT | Michael Mclaughlin <M8ch88l@gmail.com> — https://github.com/MikeMcl/decimal.js-light |
| dedent | 1.7.2 | MIT | Desmond Brand <dmnd@desmondbrand.com> — https://github.com/dmnd/dedent |
| deepmerge | 4.3.1 | MIT | git://github.com/TehShrike/deepmerge |
| default-browser | 5.5.1 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/default-browser |
| default-browser-id | 5.0.1 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/default-browser-id |
| define-lazy-prop | 2.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/define-lazy-prop |
| define-lazy-prop | 3.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/define-lazy-prop |
| defu | 6.1.7 | MIT | unjs/defu |
| detect-libc | 2.1.2 | Apache-2.0 | Lovell Fuller <npm@lovell.info> — git://github.com/lovell/detect-libc |
| detect-node-es | 1.1.0 | MIT | Ilya Kantor — https://github.com/thekashey/detect-node |
| diff | 8.0.4 | BSD-3-Clause | https://github.com/kpdecker/jsdiff |
| dot-prop | 6.0.1 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/dot-prop |
| dotenv | 17.4.2 | BSD-2-Clause | git://github.com/motdotla/dotenv |
| electron-to-chromium | 1.5.508 | ISC | Kilian Valkhof — https://github.com/Kilian/electron-to-chromium |
| emoji-regex | 10.6.0 | MIT | Mathias Bynens — https://github.com/mathiasbynens/emoji-regex |
| enquirer | 2.4.1 | MIT | Jon Schlinkert (https://github.com/jonschlinkert) — enquirer/enquirer |
| env-paths | 2.2.1 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/env-paths |
| es-toolkit | 1.54.0 | MIT | https://github.com/toss/es-toolkit |
| escalade | 3.2.0 | MIT | Luke Edwards <luke.edwards05@gmail.com> — lukeed/escalade |
| esprima | 4.0.1 | BSD-2-Clause | Ariya Hidayat <ariya.hidayat@gmail.com> — https://github.com/jquery/esprima |
| eventemitter3 | 5.0.4 | MIT | Arnout Kazemier — git://github.com/primus/eventemitter3 |
| execa | 5.1.1 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/execa |
| execa | 9.6.1 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/execa |
| fast-deep-equal | 3.1.3 | MIT | Evgeny Poberezkin — https://github.com/epoberezkin/fast-deep-equal |
| fast-glob | 3.3.3 | MIT | Denis Malinochkin — mrmlnc/fast-glob |
| fast-uri | 3.1.9 | BSD-3-Clause | Vincent Le Goff <vince.legoff@gmail.com> (https://github.com/zekth) — https://github.com/fastify/fast-uri |
| fastq | 1.20.5 | ISC | Matteo Collina <hello@matteocollina.com> — https://github.com/mcollina/fastq |
| fdir | 6.5.0 | MIT | thecodrr <thecodrr@protonmail.com> — https://github.com/thecodrr/fdir |
| figures | 6.1.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/figures |
| fill-range | 7.1.1 | MIT | Jon Schlinkert (https://github.com/jonschlinkert) — jonschlinkert/fill-range |
| find-up | 3.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/find-up |
| fs-extra | 11.4.1 | MIT | JP Richardson <jprichardson@gmail.com> — https://github.com/jprichardson/node-fs-extra |
| fuzzysort | 3.1.0 | MIT | farzher — https://github.com/farzher/fuzzysort |
| gensync | 1.0.0-beta.2 | MIT | Logan Smyth <loganfsmyth@gmail.com> — https://github.com/loganfsmyth/gensync |
| get-east-asian-width | 1.7.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/get-east-asian-width |
| get-nonce | 1.0.1 | MIT | Anton Korzunov <thekashey@gmail.com> — git@github.com:theKashey/get-nonce |
| get-own-enumerable-keys | 1.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/get-own-enumerable-keys |
| get-stream | 6.0.1 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/get-stream |
| get-stream | 9.0.1 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/get-stream |
| glob-parent | 5.1.2 | ISC | Gulp Team <team@gulpjs.com> (https://gulpjs.com/) — gulpjs/glob-parent |
| graceful-fs | 4.2.12 | BlueOak-1.0.0 | https://github.com/isaacs/node-graceful-fs |
| human-signals | 2.1.0 | Apache-2.0 | ehmicky <ehmicky@gmail.com> (https://github.com/ehmicky) — ehmicky/human-signals |
| human-signals | 8.0.1 | Apache-2.0 | ehmicky <ehmicky@gmail.com> (https://github.com/ehmicky) — https://github.com/ehmicky/human-signals |
| ignore | 5.3.2 | MIT | kael — git@github.com:kaelzhang/node-ignore |
| immer | 11.2.14 | MIT | Michel Weststrate <info@michel.codes> — https://github.com/immerjs/immer |
| internmap | 2.0.3 | ISC | Mike Bostock — https://github.com/mbostock/internmap |
| intl-messageformat | 12.2.2 | BSD-3-Clause | Eric Ferraiuolo <eferraiuolo@gmail.com> — git@github.com:formatjs/formatjs |
| ip-address | 10.7.7 | MIT | Beau Gunderson <beau@beaugunderson.com> (https://beaugunderson.com/) — https://github.com/beaugunderson/ip-address |
| is-docker | 2.2.1 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-docker |
| is-docker | 3.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-docker |
| is-extglob | 2.1.1 | MIT | Jon Schlinkert (https://github.com/jonschlinkert) — jonschlinkert/is-extglob |
| is-glob | 4.0.3 | MIT | Jon Schlinkert (https://github.com/jonschlinkert) — micromatch/is-glob |
| is-in-ssh | 1.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-in-ssh |
| is-inside-container | 1.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-inside-container |
| is-interactive | 2.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-interactive |
| is-number | 7.0.0 | MIT | Jon Schlinkert (https://github.com/jonschlinkert) — jonschlinkert/is-number |
| is-obj | 2.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-obj |
| is-obj | 3.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-obj |
| is-plain-obj | 4.1.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-plain-obj |
| is-regexp | 3.1.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-regexp |
| is-stream | 2.0.1 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-stream |
| is-stream | 4.0.1 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-stream |
| is-unicode-supported | 1.3.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-unicode-supported |
| is-unicode-supported | 2.1.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-unicode-supported |
| is-wsl | 2.2.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-wsl |
| is-wsl | 3.1.1 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-wsl |
| isexe | 2.0.0 | ISC | Isaac Z. Schlueter <i@izs.me> (http://blog.izs.me/) — https://github.com/isaacs/isexe |
| isexe | 3.1.5 | BlueOak-1.0.0 | Isaac Z. Schlueter <i@izs.me> (http://blog.izs.me/) — https://github.com/isaacs/isexe |
| jose | 6.3.1 | MIT | Filip Skokan <panva.ip@gmail.com> — panva/jose |
| js-tokens | 4.0.0 | MIT | Simon Lydell — lydell/js-tokens |
| jsbi | 4.3.2 | Apache-2.0 | GoogleChromeLabs/jsbi |
| jsesc | 3.1.0 | MIT | Mathias Bynens — https://github.com/mathiasbynens/jsesc |
| json-schema-traverse | 1.0.0 | MIT | Evgeny Poberezkin — https://github.com/epoberezkin/json-schema-traverse |
| json-schema-typed | 7.0.3 | BSD-2-Clause | https://github.com/typeslick/json-schema-typed |
| json5 | 2.2.3 | MIT | Aseem Kishore <aseem.kishore@gmail.com> — https://github.com/json5/json5 |
| jsonfile | 6.2.1 | MIT | JP Richardson <jprichardson@gmail.com> — git@github.com:jprichardson/node-jsonfile |
| kleur | 3.0.3 | MIT | Luke Edwards <luke.edwards05@gmail.com> — lukeed/kleur |
| kleur | 4.1.5 | MIT | Luke Edwards <luke.edwards05@gmail.com> — lukeed/kleur |
| kysely | 0.29.9 | MIT | Sami Koskimäki <sami@jakso.me> — https://github.com/kysely-org/kysely |
| libphonenumber-js | 1.13.19 | MIT | catamphetamine <purecatamphetamine@gmail.com> — https://gitlab.com/catamphetamine/libphonenumber-js |
| locate-path | 3.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/locate-path |
| log-symbols | 6.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/log-symbols |
| lru-cache | 5.1.1 | ISC | Isaac Z. Schlueter <i@izs.me> — git://github.com/isaacs/node-lru-cache |
| merge-stream | 2.0.0 | MIT | Stephen Sugden <me@stephensugden.com> — grncdr/merge-stream |
| merge2 | 1.4.1 | MIT | git@github.com:teambition/merge2 |
| micromatch | 4.0.8 | MIT | Jon Schlinkert (https://github.com/jonschlinkert) — micromatch/micromatch |
| mimic-fn | 2.1.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/mimic-fn |
| mimic-fn | 3.1.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/mimic-fn |
| mimic-function | 5.0.1 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/mimic-function |
| minimatch | 11.0.13 | BlueOak-1.0.0 | Isaac Z. Schlueter <i@izs.me> (http://blog.izs.me) — ssh://git@github.com/isaacs/minimatch |
| minimist | 1.2.8 | MIT | James Halliday <mail@substack.net> — git://github.com/minimistjs/minimist |
| ms | 2.1.3 | MIT | vercel/ms |
| nanoid | 3.3.20 | MIT | Andrey Sitnik <andrey@sitnik.ru> — ai/nanoid |
| nanostores | 1.5.5 | MIT | Andrey Sitnik <andrey@sitnik.es> — nanostores/nanostores |
| negotiator | 1.1.0 | MIT | jshttp/negotiator |
| node-addon-api | 7.1.1 | MIT | git://github.com/nodejs/node-addon-api |
| node-releases | 2.0.69 | MIT | Sergey Rubanov <chi187@gmail.com> — https://github.com/chicoxyzzy/node-releases |
| npm-run-path | 4.0.1 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/npm-run-path |
| npm-run-path | 6.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/npm-run-path |
| object-treeify | 1.1.33 | MIT | Lukas Siemon — https://github.com/blackflux/object-treeify |
| onetime | 5.1.2 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/onetime |
| onetime | 7.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/onetime |
| open | 11.0.4 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/open |
| open | 8.4.2 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/open |
| ora | 8.2.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/ora |
| p-limit | 2.3.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/p-limit |
| p-locate | 3.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/p-locate |
| p-try | 2.2.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/p-try |
| pako | 1.0.11 | (MIT AND Zlib) | nodeca/pako |
| parse-ms | 4.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/parse-ms |
| path-browserify | 1.0.1 | MIT | James Halliday <mail@substack.net> — git://github.com/browserify/path-browserify |
| path-exists | 3.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/path-exists |
| path-key | 3.1.1 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/path-key |
| path-key | 4.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/path-key |
| pg-cloudflare | 1.4.1 | MIT | git://github.com/brianc/node-postgres |
| pg-connection-string | 2.14.1 | MIT | Blaine Bublitz <blaine@iceddev.com> (http://iceddev.com/) — git://github.com/brianc/node-postgres |
| pg-int8 | 1.0.1 | ISC | https://github.com/charmander/pg-int8 |
| pg-pool | 3.14.0 | MIT | Brian M. Carlson — git://github.com/brianc/node-postgres |
| pg-protocol | 1.16.1 | MIT | git://github.com/brianc/node-postgres |
| pg-types | 2.2.0 | MIT | Brian M. Carlson — git://github.com/brianc/node-pg-types |
| pgpass | 1.0.5 | MIT | Hannes Hörl <hannes.hoerl+pgpass@snowreporter.com> — https://github.com/hoegaarden/pgpass |
| picocolors | 1.1.1 | ISC | Alexey Raspopov — alexeyraspopov/picocolors |
| picomatch | 2.3.2 | MIT | Jon Schlinkert (https://github.com/jonschlinkert) — micromatch/picomatch |
| picomatch | 4.0.7 | MIT | Jon Schlinkert (https://github.com/jonschlinkert) — micromatch/picomatch |
| pkg-up | 3.1.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/pkg-up |
| postcss | 8.5.23 | MIT | Andrey Sitnik <andrey@sitnik.es> — postcss/postcss |
| postcss | 8.5.35 | MIT | Andrey Sitnik <andrey@sitnik.es> — postcss/postcss |
| postcss-selector-parser | 7.2.1 | MIT | https://github.com/postcss/postcss-selector-parser |
| postgres-array | 2.0.0 | MIT | Ben Drucker <bvdrucker@gmail.com> — bendrucker/postgres-array |
| postgres-array | 3.0.4 | MIT | Ben Drucker <bvdrucker@gmail.com> — bendrucker/postgres-array |
| postgres-bytea | 1.0.1 | MIT | Ben Drucker <bvdrucker@gmail.com> — bendrucker/postgres-bytea |
| postgres-date | 1.0.7 | MIT | Ben Drucker <bvdrucker@gmail.com> — bendrucker/postgres-date |
| postgres-interval | 1.2.0 | MIT | Ben Drucker <bvdrucker@gmail.com> — bendrucker/postgres-interval |
| powershell-utils | 0.2.1 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/powershell-utils |
| pretty-ms | 9.3.1 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/pretty-ms |
| prompts | 2.4.2 | MIT | Terkel Gjervig <terkel@terkel.com> — terkelg/prompts |
| pvtsutils | 1.3.6 | MIT | PeculiarVentures — https://github.com/PeculiarVentures/pvtsutils |
| pvutils | 1.2.0 | MIT | Yury Strozhevsky <yury@strozhevsky.com> — https://github.com/PeculiarVentures/pvutils |
| queue-microtask | 1.2.3 | MIT | Feross Aboukhadijeh <feross@feross.org> — git://github.com/feross/queue-microtask |
| radix-ui | 1.8.4 | MIT | https://github.com/radix-ui/primitives |
| react-hook-form | 7.93.0 | MIT | Beier(Bill) Luo <bluebill1049@hotmail.com> — https://github.com/react-hook-form/react-hook-form |
| react-is | 19.3.1 | MIT | https://github.com/react/react |
| react-redux | 9.3.1 | MIT | Dan Abramov <dan.abramov@me.com> (https://github.com/gaearon) — github:reduxjs/react-redux |
| react-remove-scroll | 2.7.2 | MIT | Anton Korzunov <thekashey@gmail.com> — https://github.com/theKashey/react-remove-scroll |
| react-remove-scroll-bar | 2.3.9 | MIT | Anton Korzunov <thekashey@gmail.com> — https://github.com/theKashey/react-remove-scroll-bar |
| react-style-singleton | 2.2.3 | MIT | Anton Korzunov (thekashey@gmail.com) — https://github.com/theKashey/react-style-singleton |
| recast | 0.23.21 | MIT | Ben Newman <bn@cs.stanford.edu> — git://github.com/benjamn/recast |
| recharts | 3.11.3 | MIT | recharts group — https://github.com/recharts/recharts |
| redux | 5.0.1 | MIT | github:reduxjs/redux |
| redux-thunk | 3.1.0 | MIT | Dan Abramov <dan.abramov@me.com> — github:reduxjs/redux-thunk |
| reflect-metadata | 0.2.2 | Apache-2.0 | Ron Buckton <ron.buckton@microsoft.com> — https://github.com/rbuckton/reflect-metadata |
| require-from-string | 2.0.2 | MIT | Vsevolod Strukchinsky <floatdrop@gmail.com> — floatdrop/require-from-string |
| reselect | 5.2.0 | MIT | https://github.com/reduxjs/reselect |
| restore-cursor | 5.1.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/restore-cursor |
| reusify | 1.1.0 | MIT | Matteo Collina <hello@matteocollina.com> — https://github.com/mcollina/reusify |
| rou3 | 0.9.2 | MIT | h3js/rou3 |
| rrule | 2.8.1 | BSD-3-Clause | Jakub Roztocil, Lars Schöning, and David Golightly — git://github.com/jakubroztocil/rrule |
| run-applescript | 7.1.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/run-applescript |
| run-parallel | 1.2.0 | MIT | Feross Aboukhadijeh <feross@feross.org> — git://github.com/feross/run-parallel |
| scheduler | 0.28.0 | MIT | https://github.com/react/react |
| semver | 6.3.2 | ISC | GitHub Inc. — https://github.com/npm/node-semver |
| semver | 7.8.6 | ISC | GitHub Inc. — https://github.com/npm/node-semver |
| set-cookie-parser | 3.2.3 | MIT | Nathan Friedly — nfriedly/set-cookie-parser |
| sharp | 0.35.6 | Apache-2.0 | Lovell Fuller <npm@lovell.info> — https://github.com/lovell/sharp |
| shebang-command | 2.0.0 | MIT | Kevin Mårtensson <kevinmartensson@gmail.com> — kevva/shebang-command |
| shebang-regex | 3.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/shebang-regex |
| signal-exit | 3.0.7 | ISC | Ben Coe <ben@npmjs.com> — https://github.com/tapjs/signal-exit |
| signal-exit | 4.1.0 | ISC | Ben Coe <ben@npmjs.com> — https://github.com/tapjs/signal-exit |
| sisteransi | 1.0.5 | MIT | Terkel Gjervig <terkel@terkel.com> — https://github.com/terkelg/sisteransi |
| smart-buffer | 4.2.0 | MIT | Josh Glazebrook — https://github.com/JoshGlazebrook/smart-buffer |
| socks | 2.8.11 | MIT | Josh Glazebrook — https://github.com/JoshGlazebrook/socks |
| source-map | 0.6.1 | BSD-3-Clause | Nick Fitzgerald <nfitzgerald@mozilla.com> — http://github.com/mozilla/source-map |
| source-map-js | 1.3.0 | BSD-3-Clause | Valentin 7rulnik Semirulnik <v7rulnik@gmail.com> — 7rulnik/source-map-js |
| split2 | 4.2.0 | ISC | Matteo Collina <hello@matteocollina.com> — https://github.com/mcollina/split2 |
| stdin-discarder | 0.2.2 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/stdin-discarder |
| string-width | 7.2.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/string-width |
| stringify-object | 5.0.0 | BSD-2-Clause | Sindre Sorhus <sindresorhus@gmail.com> — yeoman/stringify-object |
| strip-ansi | 6.0.1 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — chalk/strip-ansi |
| strip-ansi | 7.2.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — chalk/strip-ansi |
| strip-bom | 3.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/strip-bom |
| strip-final-newline | 2.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/strip-final-newline |
| strip-final-newline | 4.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/strip-final-newline |
| styled-jsx | 5.1.6 | MIT | vercel/styled-jsx |
| systeminformation | 5.33.34 | MIT | Sebastian Hildebrandt <hildebrandt@plus-innovations.com> (https://plus-innovations.com) — https://github.com/sebhildebrandt/systeminformation |
| tiny-invariant | 1.3.3 | MIT | Alex Reardon <alexreardon@gmail.com> — https://github.com/alexreardon/tiny-invariant |
| tinyglobby | 0.2.17 | MIT | Superchupu — https://github.com/SuperchupuDev/tinyglobby |
| to-regex-range | 5.0.1 | MIT | Jon Schlinkert (https://github.com/jonschlinkert) — micromatch/to-regex-range |
| ts-morph | 28.0.0 | MIT | David Sherret — https://github.com/dsherret/ts-morph |
| tsconfig-paths | 4.2.0 | MIT | Jonas Kello — https://github.com/dividab/tsconfig-paths |
| tslib | 1.14.1 | 0BSD | Microsoft Corp. — https://github.com/Microsoft/tslib |
| tslib | 2.9.1 | 0BSD | Microsoft Corp. — https://github.com/Microsoft/tslib |
| tsyringe | 4.10.0 | MIT | Steven Hobson-Campbell — https://github.com/Microsoft/tsyringe |
| type-fest | 4.41.0 | (MIT OR CC0-1.0) | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/type-fest |
| undici | 7.30.5 | MIT | https://github.com/nodejs/undici |
| undici-types | 6.21.0 | MIT | https://github.com/nodejs/undici |
| unicorn-magic | 0.3.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/unicorn-magic |
| universalify | 2.0.1 | MIT | Ryan Zimmerman <opensrc@ryanzim.com> — https://github.com/RyanZim/universalify |
| update-browserslist-db | 1.4.0 | MIT | Andrey Sitnik <andrey@sitnik.es> — browserslist/update-db |
| use-callback-ref | 1.3.3 | MIT | theKashey <thekashey@gmail.com> — https://github.com/theKashey/use-callback-ref/ |
| use-intl | 4.16.2 | MIT | Jan Amann <jan@amann.work> — https://github.com/amannn/next-intl |
| use-sidecar | 1.1.3 | MIT | theKashey <thekashey@gmail.com> — https://github.com/theKashey/use-sidecar |
| use-sync-external-store | 1.7.0 | MIT | https://github.com/react/react |
| util-deprecate | 1.0.2 | MIT | Nathan Rajlich <nathan@tootallnate.net> (http://n8.io/) — git://github.com/TooTallNate/util-deprecate |
| validate-npm-package-name | 7.0.2 | ISC | GitHub Inc. — https://github.com/npm/validate-npm-package-name |
| victory-vendor | 38.2.0 | MIT AND ISC AND BSD-3-Clause | Formidable — https://github.com/FormidableLabs/victory |
| which | 2.0.2 | ISC | Isaac Z. Schlueter <i@izs.me> (http://blog.izs.me) — git://github.com/isaacs/node-which |
| which | 4.0.0 | ISC | GitHub Inc. — https://github.com/npm/node-which |
| wsl-utils | 1.0.1 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/wsl-utils |
| xtend | 4.0.2 | MIT | Raynos <raynos2@gmail.com> — git://github.com/Raynos/xtend |
| yallist | 3.1.1 | ISC | Isaac Z. Schlueter <i@izs.me> (http://blog.izs.me/) — https://github.com/isaacs/yallist |
| yocto-spinner | 1.2.2 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/yocto-spinner |
| yoctocolors | 2.2.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/yoctocolors |

## Dependencias transitivas de desarrollo

| Paquete | Versión | Licencia | Autor / Repositorio |
|---|---|---|---|
| @alloc/quick-lru | 5.3.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — https://github.com/aleclarson/quick-lru |
| @babel/helper-string-parser | 8.1.8 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-validator-identifier | 8.1.8 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/parser | 8.1.8 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/types | 8.1.8 | MIT | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @electric-sql/pglite | 0.4.3 | Apache-2.0 | Electric DB Limited — https://github.com/electric-sql/pglite |
| @electric-sql/pglite-socket | 0.1.3 | Apache-2.0 | Electric DB Limited — https://github.com/electric-sql/pglite |
| @electric-sql/pglite-tools | 0.3.3 | Apache-2.0 | Electric DB Limited — https://github.com/electric-sql/pglite |
| @esbuild/linux-x64 | 0.28.2 | MIT | https://github.com/evanw/esbuild |
| @eslint-community/eslint-utils | 4.10.1 | MIT | Toru Nagashima — https://github.com/eslint-community/eslint-utils |
| @eslint-community/eslint-utils | 4.9.1 | MIT | Toru Nagashima — https://github.com/eslint-community/eslint-utils |
| @eslint-community/regexpp | 4.12.4 | MIT | Toru Nagashima — https://github.com/eslint-community/regexpp |
| @eslint/config-array | 0.21.2 | Apache-2.0 | Nicholas C. Zakas — https://github.com/eslint/rewrite |
| @eslint/config-helpers | 0.4.2 | Apache-2.0 | https://github.com/eslint/rewrite |
| @eslint/core | 0.17.0 | Apache-2.0 | Nicholas C. Zakas — https://github.com/eslint/rewrite |
| @eslint/eslintrc | 3.3.7 | MIT | Nicholas C. Zakas — eslint/eslintrc |
| @eslint/js | 9.39.5 | MIT | https://github.com/eslint/eslint |
| @eslint/object-schema | 2.1.7 | Apache-2.0 | Nicholas C. Zakas — https://github.com/eslint/rewrite |
| @eslint/plugin-kit | 0.4.1 | Apache-2.0 | Nicholas C. Zakas — https://github.com/eslint/rewrite |
| @humanfs/core | 0.19.2 | Apache-2.0 | Nicholas C. Zakas — https://github.com/humanwhocodes/humanfs |
| @humanfs/node | 0.16.8 | Apache-2.0 | Nicholas C. Zakas — https://github.com/humanwhocodes/humanfs |
| @humanfs/types | 0.15.0 | Apache-2.0 | Nicholas C. Zakas — https://github.com/humanwhocodes/humanfs |
| @humanwhocodes/module-importer | 1.0.1 | Apache-2.0 | Nicholas C. Zaks — https://github.com/humanwhocodes/module-importer |
| @humanwhocodes/retry | 0.4.3 | Apache-2.0 | Nicholas C. Zaks — https://github.com/humanwhocodes/retry |
| @next/eslint-plugin-next | 16.5.2 | MIT | vercel/next.js |
| @nolyfill/is-core-module | 1.0.39 | MIT | https://github.com/SukkaW/nolyfill |
| @prisma/config | 7.10.1 | Apache-2.0 | Alberto Schiabel <schiabel@prisma.io> — https://github.com/prisma/orm |
| @prisma/debug | 7.2.0 | Apache-2.0 | Tim Suchanek <suchanek@prisma.io> — https://github.com/prisma/prisma |
| @prisma/dev | 0.24.17 | ISC | Igal Klebanov <igalklebanov@gmail.com> (https://github.com/igalklebanov) — — |
| @prisma/dmmf | 7.10.1 | Apache-2.0 | https://github.com/prisma/orm |
| @prisma/engines | 7.10.1 | Apache-2.0 | Tim Suchanek <suchanek@prisma.io> — https://github.com/prisma/orm |
| @prisma/engines-version | 8.1.0-1.d1b3f377ca835d73fd50954a5e22128b9ebdd6b8 | Apache-2.0 | Tim Suchanek <suchanek@prisma.io> — https://github.com/prisma/engines-wrapper |
| @prisma/fetch-engine | 7.10.1 | Apache-2.0 | Tim Suchanek <suchanek@prisma.io> — https://github.com/prisma/orm |
| @prisma/generator | 7.10.1 | Apache-2.0 | https://github.com/prisma/orm |
| @prisma/generator-helper | 7.10.1 | Apache-2.0 | Tim Suchanek <suchanek@prisma.io> — https://github.com/prisma/orm |
| @prisma/get-platform | 7.10.1 | Apache-2.0 | Tim Suchanek <suchanek@prisma.io> — https://github.com/prisma/orm |
| @prisma/get-platform | 7.2.0 | Apache-2.0 | Tim Suchanek <suchanek@prisma.io> — https://github.com/prisma/prisma |
| @prisma/query-plan-executor | 7.2.0 | Apache-2.0 | https://github.com/prisma/prisma |
| @prisma/streams-local | 0.1.11 | Apache-2.0 | https://github.com/prisma/streams |
| @prisma/studio-core | 0.33.0 | Apache-2.0 | https://github.com/prisma/studio |
| @radix-ui/primitive | 1.1.3 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-compose-refs | 1.1.2 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-primitive | 2.1.3 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-slot | 1.2.3 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-toggle | 1.1.10 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-use-controllable-state | 1.2.2 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-use-effect-event | 0.0.2 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-use-layout-effect | 1.1.1 | MIT | https://github.com/radix-ui/primitives |
| @rtsao/scc | 1.1.0 | MIT | rtsao/scc |
| @tailwindcss/node | 4.3.3 | MIT | https://github.com/tailwindlabs/tailwindcss |
| @tailwindcss/oxide | 4.3.3 | MIT | https://github.com/tailwindlabs/tailwindcss |
| @tailwindcss/oxide-linux-x64-gnu | 4.3.3 | MIT | https://github.com/tailwindlabs/tailwindcss |
| @types/d3-array | 3.0.3 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-color | 3.1.0 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-delaunay | 6.0.1 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-format | 3.0.1 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-geo | 3.1.0 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-interpolate | 3.0.1 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-scale | 4.0.2 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-shape | 3.1.7 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-time | 3.0.0 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-time-format | 2.1.0 | MIT | https://www.github.com/DefinitelyTyped/DefinitelyTyped |
| @types/estree | 1.0.11 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/geojson | 7946.0.16 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/json-schema | 7.0.15 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/json5 | 0.0.29 | MIT | Jason Swearingen <https://jasonswearingen.github.io> — https://www.github.com/DefinitelyTyped/DefinitelyTyped |
| @types/lodash | 4.17.28 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @typescript-eslint/eslint-plugin | 8.76.0 | MIT | https://github.com/typescript-eslint/typescript-eslint |
| @typescript-eslint/parser | 8.76.0 | MIT | https://github.com/typescript-eslint/typescript-eslint |
| @typescript-eslint/project-service | 8.76.0 | MIT | https://github.com/typescript-eslint/typescript-eslint |
| @typescript-eslint/scope-manager | 8.76.0 | MIT | https://github.com/typescript-eslint/typescript-eslint |
| @typescript-eslint/tsconfig-utils | 8.76.0 | MIT | https://github.com/typescript-eslint/typescript-eslint |
| @typescript-eslint/type-utils | 8.76.0 | MIT | https://github.com/typescript-eslint/typescript-eslint |
| @typescript-eslint/types | 8.76.0 | MIT | https://github.com/typescript-eslint/typescript-eslint |
| @typescript-eslint/typescript-estree | 8.76.0 | MIT | https://github.com/typescript-eslint/typescript-eslint |
| @typescript-eslint/utils | 8.76.0 | MIT | https://github.com/typescript-eslint/typescript-eslint |
| @typescript-eslint/visitor-keys | 8.76.0 | MIT | https://github.com/typescript-eslint/typescript-eslint |
| @unrs/resolver-binding-linux-x64-gnu | 1.13.0 | MIT | https://github.com/unrs/unrs-resolver |
| @visx/curve | 4.0.1-alpha.0 | MIT | @hshoff — https://github.com/airbnb/visx |
| @visx/event | 4.0.1-alpha.0 | MIT | @hshoff — https://github.com/airbnb/visx |
| @visx/grid | 4.0.1-alpha.0 | MIT | @hshoff — https://github.com/airbnb/visx |
| @visx/group | 4.0.1-alpha.0 | MIT | @hshoff — https://github.com/airbnb/visx |
| @visx/point | 4.0.1-alpha.0 | MIT | @hshoff — https://github.com/airbnb/visx |
| @visx/responsive | 4.0.1-alpha.0 | MIT | @hshoff — https://github.com/airbnb/visx |
| @visx/scale | 4.0.1-alpha.0 | MIT | https://github.com/airbnb/visx |
| @visx/shape | 4.0.1-alpha.0 | MIT | @hshoff — https://github.com/airbnb/visx |
| @visx/vendor | 4.0.0-alpha.0 | MIT and ISC | @williaster — https://github.com/airbnb/visx |
| acorn | 8.19.2 | MIT | https://github.com/acornjs/acorn |
| acorn-jsx | 5.3.2 | MIT | https://github.com/acornjs/acorn-jsx |
| ajv | 6.15.0 | MIT | Evgeny Poberezkin — https://github.com/ajv-validator/ajv |
| ansi-styles | 4.3.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — chalk/ansi-styles |
| argparse | 2.0.1 | Python-2.0 | nodeca/argparse |
| aria-query | 5.3.2 | Apache-2.0 | Jesse Beach <splendidnoise@gmail.com> — https://github.com/A11yance/aria-query |
| array-buffer-byte-length | 1.0.2 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/array-buffer-byte-length |
| array-includes | 3.2.1 | MIT | Jordan Harband <ljharb@gmail.com> — git://github.com/es-shims/array-includes |
| array.prototype.findlast | 1.2.5 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/es-shims/Array.prototype.findLast |
| array.prototype.findlastindex | 1.2.6 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/es-shims/Array.prototype.findLastIndex |
| array.prototype.flat | 1.3.3 | MIT | Jordan Harband <ljharb@gmail.com> — git://github.com/es-shims/Array.prototype.flat |
| array.prototype.flatmap | 1.3.3 | MIT | Jordan Harband <ljharb@gmail.com> — git://github.com/es-shims/Array.prototype.flatMap |
| array.prototype.tosorted | 1.1.4 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/es-shims/Array.prototype.toSorted |
| arraybuffer.prototype.slice | 1.0.4 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/es-shims/ArrayBuffer.prototype.slice |
| ast-types-flow | 0.0.8 | MIT | kyldvs — https://github.com/kyldvs/ast-types-flow |
| async-function | 1.0.0 | MIT | Jordan Harbamd <ljharb@gmail.com> — https://github.com/ljharb/async-function |
| available-typed-arrays | 1.0.7 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/available-typed-arrays |
| aws-ssl-profiles | 1.1.2 | MIT | https://github.com/wellwelwel — https://github.com/mysqljs/aws-ssl-profiles |
| axe-core | 4.14.1 | MPL-2.0 | https://github.com/dequelabs/axe-core |
| axobject-query | 4.1.0 | Apache-2.0 | Jesse Beach <splendidnoise@gmail.com> — https://github.com/A11yance/axobject-query |
| balanced-match | 1.0.2 | MIT | Julian Gruber <mail@juliangruber.com> — git://github.com/juliangruber/balanced-match |
| better-result | 2.10.0 | MIT | Dillon Mulroy <dillon.mulroy@gmail.com> (https://github.com/dmmulroy) — https://github.com/dmmulroy/better-result |
| brace-expansion | 1.1.22 | MIT | Julian Gruber <mail@juliangruber.com> — git://github.com/juliangruber/brace-expansion |
| c12 | 3.3.4 | MIT | unjs/c12 |
| call-bind | 1.0.9 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/call-bind |
| call-bind-apply-helpers | 1.0.2 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/call-bind-apply-helpers |
| call-bound | 1.0.4 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/call-bound |
| callsites | 3.1.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/callsites |
| chalk | 4.1.2 | MIT | chalk/chalk |
| chokidar | 5.0.0 | MIT | Paul Miller (https://paulmillr.com) — https://github.com/paulmillr/chokidar |
| classnames | 2.5.1 | MIT | Jed Watson — https://github.com/JedWatson/classnames |
| color-convert | 2.0.1 | MIT | Heather Arthur <fayearthur@gmail.com> — Qix-/color-convert |
| color-name | 1.1.4 | MIT | DY <dfcreative@gmail.com> — git@github.com:colorjs/color-name |
| commander | 15.1.0 | MIT | TJ Holowaychuk <tj@vision-media.ca> — https://github.com/tj/commander.js |
| concat-map | 0.0.1 | MIT | James Halliday <mail@substack.net> — git://github.com/substack/node-concat-map |
| confbox | 0.2.4 | MIT | unjs/confbox |
| confbox | 0.3.2 | MIT | unjs/confbox |
| csstype | 3.2.4 | MIT | Fredrik Nicol <fredrik.nicol@gmail.com> — https://github.com/frenic/csstype |
| d3-array | 3.2.1 | ISC | Mike Bostock — https://github.com/d3/d3-array |
| d3-array | 3.2.4 | ISC | Mike Bostock — https://github.com/d3/d3-array |
| d3-color | 3.1.0 | ISC | Mike Bostock — https://github.com/d3/d3-color |
| d3-delaunay | 6.0.2 | ISC | Mike Bostock — https://github.com/d3/d3-delaunay |
| d3-format | 3.1.0 | ISC | Mike Bostock — https://github.com/d3/d3-format |
| d3-geo | 3.1.0 | ISC | Mike Bostock — https://github.com/d3/d3-geo |
| d3-interpolate | 3.0.1 | ISC | Mike Bostock — https://github.com/d3/d3-interpolate |
| d3-path | 3.1.0 | ISC | Mike Bostock — https://github.com/d3/d3-path |
| d3-scale | 4.0.2 | ISC | Mike Bostock — https://github.com/d3/d3-scale |
| d3-shape | 3.2.0 | ISC | Mike Bostock — https://github.com/d3/d3-shape |
| d3-time | 3.1.0 | ISC | Mike Bostock — https://github.com/d3/d3-time |
| d3-time-format | 4.1.0 | ISC | Mike Bostock — https://github.com/d3/d3-time-format |
| damerau-levenshtein | 1.0.8 | BSD-2-Clause | The Spanish Inquisition — https://github.com/tad-lispy/node-damerau-levenshtein |
| data-view-buffer | 1.0.2 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/data-view-buffer |
| data-view-byte-length | 1.0.2 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/data-view-byte-length |
| data-view-byte-offset | 1.0.1 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/data-view-byte-offset |
| debug | 3.2.7 | MIT | TJ Holowaychuk <tj@vision-media.ca> — git://github.com/visionmedia/debug |
| deep-is | 0.1.4 | MIT | Thorsten Lorenz <thlorenz@gmx.de> — http://github.com/thlorenz/deep-is |
| deepmerge-ts | 8.0.2 | BSD-3-Clause | Rebecca Stevens <rebecca.stevens@outlook.co.nz> — https://github.com/RebeccaStevens/deepmerge-ts |
| define-data-property | 1.1.4 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/define-data-property |
| define-properties | 1.2.1 | MIT | Jordan Harband <ljharb@gmail.com> — git://github.com/ljharb/define-properties |
| delaunator | 5.1.0 | ISC | Vladimir Agafonkin — https://github.com/mapbox/delaunator |
| destr | 2.0.5 | MIT | unjs/destr |
| doctrine | 2.1.0 | Apache-2.0 | eslint/doctrine |
| dunder-proto | 1.0.1 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/es-shims/dunder-proto |
| effect | 3.20.0 | MIT | https://github.com/Effect-TS/effect |
| elkjs | 0.11.1 | EPL-2.0 | Ulf Rüegg <uruurumail@gmail.com> — https://github.com/kieler/elkjs |
| emoji-regex | 9.2.2 | MIT | Mathias Bynens — https://github.com/mathiasbynens/emoji-regex |
| empathic | 2.0.0 | MIT | Luke Edwards <luke.edwards05@gmail.com> — lukeed/empathic |
| enhanced-resolve | 5.27.3 | MIT | Tobias Koppers @sokra — https://github.com/webpack/enhanced-resolve |
| env-paths | 3.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/env-paths |
| es-abstract | 1.24.2 | MIT | Jordan Harband <ljharb@gmail.com> — git://github.com/ljharb/es-abstract |
| es-abstract-get | 1.0.0 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/es-abstract-get |
| es-define-property | 1.0.1 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/es-define-property |
| es-errors | 1.3.0 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/es-errors |
| es-iterator-helpers | 1.4.0 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/es-shims/iterator-helpers |
| es-object-atoms | 1.1.2 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/es-object-atoms |
| es-set-tostringtag | 2.1.0 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/es-shims/es-set-tostringtag |
| es-shim-unscopables | 1.1.0 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/es-shim-unscopables |
| es-to-primitive | 1.3.4 | MIT | Jordan Harband <ljharb@gmail.com> — git://github.com/ljharb/es-to-primitive |
| esbuild | 0.28.2 | MIT | https://github.com/evanw/esbuild |
| escape-string-regexp | 4.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/escape-string-regexp |
| eslint-import-resolver-node | 0.3.10 | MIT | Ben Mosher (me@benmosher.com) — https://github.com/import-js/eslint-plugin-import |
| eslint-import-resolver-typescript | 3.10.1 | ISC | Alex Gorbatchev <alex.gorbatchev@gmail.com> — https://github.com/import-js/eslint-import-resolver-typescript |
| eslint-module-utils | 2.14.0 | MIT | Ben Mosher <me@benmosher.com> — https://github.com/import-js/eslint-plugin-import |
| eslint-plugin-import | 2.32.0 | MIT | Ben Mosher <me@benmosher.com> — https://github.com/import-js/eslint-plugin-import |
| eslint-plugin-jsx-a11y | 6.10.2 | MIT | Ethan Cohen — https://github.com/jsx-eslint/eslint-plugin-jsx-a11y |
| eslint-plugin-react | 7.37.5 | MIT | Yannick Croissant <yannick.croissant+npm@gmail.com> — https://github.com/jsx-eslint/eslint-plugin-react |
| eslint-plugin-react-hooks | 7.1.1 | MIT | https://github.com/facebook/react |
| eslint-scope | 8.4.0 | BSD-2-Clause | https://github.com/eslint/js |
| eslint-visitor-keys | 3.4.3 | Apache-2.0 | Toru Nagashima (https://github.com/mysticatea) — eslint/eslint-visitor-keys |
| eslint-visitor-keys | 4.2.1 | Apache-2.0 | Toru Nagashima (https://github.com/mysticatea) — https://github.com/eslint/js |
| eslint-visitor-keys | 5.0.1 | Apache-2.0 | Toru Nagashima (https://github.com/mysticatea) — https://github.com/eslint/js |
| espree | 10.4.0 | BSD-2-Clause | Nicholas C. Zakas <nicholas+npm@nczconsulting.com> — https://github.com/eslint/js |
| esquery | 1.7.0 | BSD-3-Clause | Joel Feenstra <jrfeenst+esquery@gmail.com> — https://github.com/estools/esquery |
| esrecurse | 4.3.0 | BSD-2-Clause | https://github.com/estools/esrecurse |
| estraverse | 5.3.0 | BSD-2-Clause | http://github.com/estools/estraverse |
| esutils | 2.0.3 | BSD-2-Clause | http://github.com/estools/esutils |
| exsolve | 1.3.1 | MIT | unjs/exsolve |
| fast-check | 3.23.2 | MIT | Nicolas DUBIEN <github@dubien.org> — https://github.com/dubzzz/fast-check |
| fast-decode-uri-component | 1.0.1 | MIT | Tomas Della Vedova - @delvedor (http://delved.org) — https://github.com/delvedor/fast-decode-uri-component |
| fast-glob | 3.3.1 | MIT | Denis Malinochkin — mrmlnc/fast-glob |
| fast-json-stable-stringify | 2.1.0 | MIT | James Halliday <mail@substack.net> — git://github.com/epoberezkin/fast-json-stable-stringify |
| fast-levenshtein | 2.0.6 | MIT | Ramesh Nair <ram@hiddentao.com> (http://www.hiddentao.com/) — https://github.com/hiddentao/fast-levenshtein |
| fast-querystring | 1.1.2 | MIT | Yagiz Nizipli <yagiz@nizipli.com> — https://github.com/anonrig/fast-querystring |
| file-entry-cache | 8.0.0 | MIT | Jared Wray — jaredwray/file-entry-cache |
| find-my-way | 9.7.0 | MIT | Tomas Della Vedova - @delvedor (http://delved.org) — https://github.com/delvedor/find-my-way |
| find-up | 5.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/find-up |
| flat-cache | 4.0.1 | MIT | Jared Wray — jaredwray/flat-cache |
| flatted | 3.6.1 | ISC | Andrea Giammarchi — https://github.com/WebReflection/flatted |
| for-each | 0.3.5 | MIT | Raynos <raynos2@gmail.com> — https://github.com/Raynos/for-each |
| foreground-child | 3.3.1 | ISC | Isaac Z. Schlueter <i@izs.me> (http://blog.izs.me/) — https://github.com/tapjs/foreground-child |
| function-bind | 1.1.2 | MIT | Raynos <raynos2@gmail.com> — https://github.com/Raynos/function-bind |
| function.prototype.name | 1.2.0 | MIT | Jordan Harband <ljharb@gmail.com> — git://github.com/es-shims/Function.prototype.name |
| functions-have-names | 1.2.3 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/functions-have-names |
| generate-function | 2.3.1 | MIT | Mathias Buus — https://github.com/mafintosh/generate-function |
| generator-function | 2.0.1 | MIT | Jordan Harbamd <ljharb@gmail.com> — https://github.com/TimothyGu/generator-function |
| get-intrinsic | 1.3.0 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/get-intrinsic |
| get-port-please | 3.2.0 | MIT | unjs/get-port-please |
| get-proto | 1.0.1 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/get-proto |
| get-symbol-description | 1.1.0 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/get-symbol-description |
| get-tsconfig | 4.14.7 | MIT | Hiroki Osame <hiroki.osame@gmail.com> — privatenumber/get-tsconfig |
| giget | 3.3.2 | MIT | unjs/giget |
| glob-parent | 6.0.2 | ISC | Gulp Team <team@gulpjs.com> (https://gulpjs.com/) — gulpjs/glob-parent |
| globals | 14.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/globals |
| globals | 16.4.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/globals |
| globalthis | 1.0.4 | MIT | Jordan Harband <ljharb@gmail.com> — git://github.com/ljharb/System.global |
| gopd | 1.2.0 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/gopd |
| grammex | 3.1.13 | MIT | github:fabiospampinato/grammex |
| graphmatch | 1.1.1 | MIT | github:fabiospampinato/graphmatch |
| has-bigints | 1.1.0 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/has-bigints |
| has-flag | 4.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/has-flag |
| has-property-descriptors | 1.0.2 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/has-property-descriptors |
| has-proto | 1.2.0 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/has-proto |
| has-symbols | 1.1.0 | MIT | Jordan Harband <ljharb@gmail.com> — git://github.com/inspect-js/has-symbols |
| has-tostringtag | 1.0.2 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/has-tostringtag |
| hasown | 2.0.4 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/hasOwn |
| hermes-estree | 0.25.1 | MIT | git@github.com:facebook/hermes |
| hermes-parser | 0.25.1 | MIT | git@github.com:facebook/hermes |
| iconv-lite | 0.7.3 | MIT | Alexander Shtuchkin <ashtuchkin@gmail.com> — https://github.com/pillarjs/iconv-lite |
| ignore | 7.0.18 | MIT | kael — https://github.com/kaelzhang/node-ignore |
| import-fresh | 3.3.1 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/import-fresh |
| imurmurhash | 0.1.4 | MIT | Jens Taylor <jensyt@gmail.com> — https://github.com/jensyt/imurmurhash-js |
| internal-slot | 1.1.0 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/internal-slot |
| is-array-buffer | 3.0.5 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/is-array-buffer |
| is-async-function | 2.1.1 | MIT | Jordan Harband <ljharb@gmail.com> — git://github.com/inspect-js/is-async-function |
| is-bigint | 1.1.0 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/is-bigint |
| is-boolean-object | 1.2.2 | MIT | Jordan Harband <ljharb@gmail.com> — git://github.com/inspect-js/is-boolean-object |
| is-bun-module | 2.0.0 | MIT | SunsetTechuila <techuila.sunset@gmail.com> — https://github.com/SunsetTechuila/is-bun-module |
| is-callable | 1.2.7 | MIT | Jordan Harband <ljharb@gmail.com> — git://github.com/inspect-js/is-callable |
| is-core-module | 2.19.0 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/is-core-module |
| is-data-view | 1.0.3 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/is-data-view |
| is-date-object | 1.1.0 | MIT | Jordan Harband — git://github.com/inspect-js/is-date-object |
| is-document.all | 1.0.0 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/is-document.all |
| is-finalizationregistry | 1.1.1 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/is-finalizationregistry |
| is-generator-function | 1.1.2 | MIT | Jordan Harband <ljharb@gmail.com> — git://github.com/inspect-js/is-generator-function |
| is-map | 2.0.3 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/is-map |
| is-negative-zero | 2.0.3 | MIT | Jordan Harband <ljharb@gmail.com> — git://github.com/inspect-js/is-negative-zero |
| is-number-object | 1.1.1 | MIT | Jordan Harband <ljharb@gmail.com> — git://github.com/inspect-js/is-number-object |
| is-property | 1.0.2 | MIT | Mikola Lysenko — git://github.com/mikolalysenko/is-property |
| is-regex | 1.2.1 | MIT | Jordan Harband <ljharb@gmail.com> — git://github.com/inspect-js/is-regex |
| is-set | 2.0.3 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/is-set |
| is-shared-array-buffer | 1.0.4 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/is-shared-array-buffer |
| is-string | 1.1.1 | MIT | Jordan Harband <ljharb@gmail.com> — git://github.com/inspect-js/is-string |
| is-symbol | 1.1.1 | MIT | Jordan Harband <ljharb@gmail.com> — git://github.com/inspect-js/is-symbol |
| is-typed-array | 1.1.15 | MIT | Jordan Harband <ljharb@gmail.com> — git://github.com/inspect-js/is-typed-array |
| is-weakmap | 2.0.2 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/is-weakmap |
| is-weakref | 1.1.1 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/is-weakref |
| is-weakset | 2.0.4 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/is-weakset |
| isarray | 2.0.5 | MIT | Julian Gruber <mail@juliangruber.com> — git://github.com/juliangruber/isarray |
| iterator.prototype | 1.1.5 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/Iterator.prototype |
| jiti | 2.7.0 | MIT | unjs/jiti |
| js-yaml | 4.3.3 | MIT | Vladimir Zapparov <dervus.grim@gmail.com> — nodeca/js-yaml |
| json-buffer | 3.0.1 | MIT | Dominic Tarr <dominic.tarr@gmail.com> (http://dominictarr.com) — git://github.com/dominictarr/json-buffer |
| json-schema-traverse | 0.4.1 | MIT | Evgeny Poberezkin — https://github.com/epoberezkin/json-schema-traverse |
| json-stable-stringify-without-jsonify | 1.0.1 | MIT | James Halliday <mail@substack.net> — git://github.com/samn/json-stable-stringify |
| json5 | 1.0.2 | MIT | Aseem Kishore <aseem.kishore@gmail.com> — https://github.com/json5/json5 |
| jsx-ast-utils | 3.3.5 | MIT | Ethan Cohen — https://github.com/jsx-eslint/jsx-ast-utils |
| keyv | 4.5.4 | MIT | Jared Wray <me@jaredwray.com> (http://jaredwray.com) — https://github.com/jaredwray/keyv |
| language-subtag-registry | 0.3.23 | CC0-1.0 | https://github.com/mattcg/language-subtag-registry |
| language-tags | 1.0.9 | MIT | Matthew Caruana Galizia <mattcg@gmail.com> — git://github.com/mattcg/language-tags |
| levn | 0.4.1 | MIT | George Zahariev <z@georgezahariev.com> — git://github.com/gkz/levn |
| lightningcss | 1.32.0 | MPL-2.0 | https://github.com/parcel-bundler/lightningcss |
| lightningcss-linux-x64-gnu | 1.32.0 | MPL-2.0 | https://github.com/parcel-bundler/lightningcss |
| locate-path | 6.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/locate-path |
| lodash | 4.18.1 | MIT | John-David Dalton <john.david.dalton@gmail.com> — lodash/lodash |
| lodash.merge | 4.6.2 | MIT | John-David Dalton <john.david.dalton@gmail.com> — lodash/lodash |
| long | 5.3.2 | Apache-2.0 | Daniel Wirtz <dcode@dcode.io> — https://github.com/dcodeIO/long.js |
| loose-envify | 1.4.0 | MIT | Andres Suarez <zertosh@gmail.com> — git://github.com/zertosh/loose-envify |
| lru.min | 1.1.5 | MIT | https://github.com/wellwelwel — https://github.com/wellwelwel/lru.min |
| magic-string | 0.30.21 | MIT | Rich Harris — https://github.com/Rich-Harris/magic-string |
| math-intrinsics | 1.1.0 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/es-shims/math-intrinsics |
| minimatch | 3.1.5 | ISC | Isaac Z. Schlueter <i@izs.me> (http://blog.izs.me) — git://github.com/isaacs/minimatch |
| mysql2 | 3.27.0 | MIT | Andrey Sidorov <andrey.sidorov@gmail.com> — https://github.com/sidorares/node-mysql2 |
| napi-postinstall | 0.3.8 | MIT | JounQin <admin@1stg.me> (https://www.1stG.me) — https://github.com/un-ts/napi-postinstall |
| natural-compare | 1.4.0 | MIT | Lauri Rooden (https://github.com/litejs/natural-compare-lite) — git://github.com/litejs/natural-compare-lite |
| node-exports-info | 1.6.2 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/node-exports-info |
| object-assign | 4.1.1 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/object-assign |
| object-inspect | 1.14.0 | MIT | James Halliday <mail@substack.net> — ssh://github.com/inspect-js/object-inspect |
| object-keys | 1.1.1 | MIT | Jordan Harband <ljharb@gmail.com> — git://github.com/ljharb/object-keys |
| object.assign | 4.1.7 | MIT | Jordan Harband — git://github.com/ljharb/object.assign |
| object.entries | 1.1.9 | MIT | Jordan Harband — git://github.com/es-shims/Object.entries |
| object.fromentries | 2.0.8 | MIT | Jordan Harband <ljharb@gmail.com> — git://github.com/es-shims/Object.fromEntries |
| object.groupby | 1.0.3 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/es-shims/Object.groupBy |
| object.values | 1.2.1 | MIT | Jordan Harband <ljharb@gmail.com> — git://github.com/es-shims/Object.values |
| ohash | 2.0.12 | MIT | unjs/ohash |
| optionator | 0.9.4 | MIT | George Zahariev <z@georgezahariev.com> — git://github.com/gkz/optionator |
| own-keys | 1.0.2 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/own-keys |
| p-limit | 3.1.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/p-limit |
| p-locate | 5.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/p-locate |
| parent-module | 1.0.1 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/parent-module |
| path-exists | 4.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/path-exists |
| path-parse | 1.0.7 | MIT | Javier Blanco <http://jbgutierrez.info> — https://github.com/jbgutierrez/path-parse |
| pathe | 2.0.3 | MIT | unjs/pathe |
| perfect-debounce | 2.1.0 | MIT | unjs/perfect-debounce |
| pkg-types | 2.4.0 | MIT | unjs/pkg-types |
| playwright | 1.66.0 | Apache-2.0 | Microsoft Corporation — https://github.com/microsoft/playwright |
| playwright-core | 1.66.0 | Apache-2.0 | Microsoft Corporation — https://github.com/microsoft/playwright |
| possible-typed-array-names | 1.1.0 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/possible-typed-array-names |
| postgres | 3.4.7 | Unlicense | Rasmus Porsager <rasmus@porsager.com> (https://www.porsager.com) — porsager/postgres |
| prelude-ls | 1.2.1 | MIT | George Zahariev <z@georgezahariev.com> — git://github.com/gkz/prelude-ls |
| prop-types | 15.8.1 | MIT | facebook/prop-types |
| proper-lockfile | 4.1.2 | MIT | André Cruz <andre@moxy.studio> — git@github.com:moxystudio/node-proper-lockfile |
| punycode | 2.3.1 | MIT | Mathias Bynens — https://github.com/mathiasbynens/punycode.js |
| pure-rand | 6.1.0 | MIT | Nicolas DUBIEN <github@dubien.org> — https://github.com/dubzzz/pure-rand |
| rc9 | 3.1.0 | MIT | unjs/rc9 |
| react-is | 16.13.1 | MIT | https://github.com/facebook/react |
| readdirp | 5.1.1 | MIT | Thorsten Lorenz <thlorenz@gmx.de> (thlorenz.com) — https://github.com/paulmillr/readdirp |
| reflect.getprototypeof | 1.0.10 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/es-shims/Reflect.getPrototypeOf |
| regexp.prototype.flags | 1.5.4 | MIT | Jordan Harband <ljharb@gmail.com> — git://github.com/es-shims/RegExp.prototype.flags |
| remeda | 2.33.4 | MIT | Łukasz Sentkiewicz — https://github.com/remeda/remeda |
| resolve | 2.0.0-next.7 | MIT | James Halliday <mail@substack.net> — ssh://github.com/browserify/resolve |
| resolve-from | 4.0.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/resolve-from |
| resolve-pkg-maps | 1.0.0 | MIT | Hiroki Osame <hiroki.osame@gmail.com> — privatenumber/resolve-pkg-maps |
| ret | 0.5.1 | MIT | fent <fentbox@gmail.com> (https://github.com/fent) — git://github.com/fent/ret.js |
| retry | 0.12.0 | MIT | Tim Koschützki <tim@debuggable.com> (http://debuggable.com/) — git://github.com/tim-kos/node-retry |
| robust-predicates | 3.0.3 | Unlicense | Vladimir Agafonkin — https://github.com/mourner/robust-predicates |
| safe-array-concat | 1.1.4 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/safe-array-concat |
| safe-push-apply | 1.0.0 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/safe-push-apply |
| safe-regex-test | 1.1.0 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/safe-regex-test |
| safe-regex2 | 5.1.2 | MIT | James Halliday <mail@substack.net> — https://github.com/fastify/safe-regex2 |
| safer-buffer | 2.1.2 | MIT | Nikita Skovoroda <chalkerx@gmail.com> — https://github.com/ChALkeR/safer-buffer |
| set-function-length | 1.2.2 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/set-function-length |
| set-function-name | 2.0.2 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/set-function-name |
| set-proto | 1.0.0 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/set-proto |
| side-channel | 1.1.1 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/side-channel |
| side-channel-list | 1.0.1 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/side-channel-list |
| side-channel-map | 1.0.1 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/side-channel-map |
| side-channel-weakmap | 1.0.2 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/side-channel-weakmap |
| sql-escaper | 1.10.5 | MIT | https://github.com/mysqljs — https://github.com/mysqljs/sql-escaper |
| stable-hash | 0.0.5 | MIT | Shu Ding — https://github.com/shuding/stable-hash |
| std-env | 3.10.0 | MIT | unjs/std-env |
| stop-iteration-iterator | 1.1.0 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/stop-iteration-iterator |
| string.prototype.includes | 2.0.1 | MIT | Mathias Bynens — https://github.com/mathiasbynens/String.prototype.includes |
| string.prototype.matchall | 4.1.0 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/es-shims/String.prototype.matchAll |
| string.prototype.repeat | 1.0.0 | MIT | Mathias Bynens — https://github.com/mathiasbynens/String.prototype.repeat |
| string.prototype.trim | 1.2.11 | MIT | Jordan Harband <ljharb@gmail.com> — git://github.com/es-shims/String.prototype.trim |
| string.prototype.trimend | 1.0.10 | MIT | Jordan Harband <ljharb@gmail.com> — git://github.com/es-shims/String.prototype.trimEnd |
| string.prototype.trimstart | 1.0.8 | MIT | Jordan Harband <ljharb@gmail.com> — git://github.com/es-shims/String.prototype.trimStart |
| strip-json-comments | 3.1.1 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/strip-json-comments |
| supports-color | 7.2.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — chalk/supports-color |
| supports-preserve-symlinks-flag | 1.0.0 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/node-supports-preserve-symlinks-flag |
| tapable | 2.3.6 | MIT | Tobias Koppers @sokra — https://github.com/webpack/tapable |
| ts-api-utils | 2.5.0 | MIT | JoshuaKGoldberg <npm@joshuakgoldberg.com> — https://github.com/JoshuaKGoldberg/ts-api-utils |
| tsconfig-paths | 3.15.0 | MIT | Jonas Kello — https://github.com/dividab/tsconfig-paths |
| type-check | 0.4.0 | MIT | George Zahariev <z@georgezahariev.com> — git://github.com/gkz/type-check |
| typed-array-buffer | 1.0.3 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/typed-array-buffer |
| typed-array-byte-length | 1.0.3 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/typed-array-byte-length |
| typed-array-byte-offset | 1.0.5 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/typed-array-byte-offset |
| typed-array-length | 1.0.8 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/typed-array-length |
| typescript-eslint | 8.76.0 | MIT | https://github.com/typescript-eslint/typescript-eslint |
| unbox-primitive | 1.1.0 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/unbox-primitive |
| unrs-resolver | 1.13.0 | MIT | https://github.com/unrs/unrs-resolver |
| uri-js | 4.4.1 | BSD-2-Clause | Gary Court <gary.court@gmail.com> — http://github.com/garycourt/uri-js |
| valibot | 1.4.2 | MIT | Fabian Hiller — https://github.com/open-circle/valibot |
| which-boxed-primitive | 1.1.1 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/which-boxed-primitive |
| which-builtin-type | 1.2.1 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/which-builtin-type |
| which-collection | 1.0.2 | MIT | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/which-collection |
| which-typed-array | 1.1.24 | MIT | Jordan Harband <ljharb@gmail.com> — git://github.com/inspect-js/which-typed-array |
| word-wrap | 1.2.5 | MIT | Jon Schlinkert (https://github.com/jonschlinkert) — jonschlinkert/word-wrap |
| yocto-queue | 0.1.0 | MIT | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/yocto-queue |
| zeptomatch | 2.1.0 | MIT | github:fabiospampinato/zeptomatch |
| zod-validation-error | 4.0.2 | MIT | Dimitrios C. Michalakos <dimitris@jmike.gr> — git://github.com/causaly/zod-validation-error |

## Paquetes del lockfile no instalados en esta plataforma

Entradas del lockfile sin `package.json` en `node_modules` (normalmente binarios opcionales de macOS/Windows/otras arquitecturas). Si se distribuye otra plataforma, regenerar el inventario allí.

| Paquete | Versión | Ámbito |
|---|---|---|
| @emnapi/runtime | 1.11.3 | runtime |
| @img/sharp-darwin-arm64 | 0.35.6 | runtime |
| @img/sharp-darwin-x64 | 0.35.6 | runtime |
| @img/sharp-freebsd-wasm32 | 0.35.6 | runtime |
| @img/sharp-libvips-darwin-arm64 | 1.3.5 | runtime |
| @img/sharp-libvips-darwin-x64 | 1.3.5 | runtime |
| @img/sharp-libvips-linux-arm | 1.3.5 | runtime |
| @img/sharp-libvips-linux-arm64 | 1.3.5 | runtime |
| @img/sharp-libvips-linux-ppc64 | 1.3.5 | runtime |
| @img/sharp-libvips-linux-riscv64 | 1.3.5 | runtime |
| @img/sharp-libvips-linux-s390x | 1.3.5 | runtime |
| @img/sharp-libvips-linuxmusl-arm64 | 1.3.5 | runtime |
| @img/sharp-libvips-linuxmusl-x64 | 1.3.5 | runtime |
| @img/sharp-linux-arm | 0.35.6 | runtime |
| @img/sharp-linux-arm64 | 0.35.6 | runtime |
| @img/sharp-linux-ppc64 | 0.35.6 | runtime |
| @img/sharp-linux-riscv64 | 0.35.6 | runtime |
| @img/sharp-linux-s390x | 0.35.6 | runtime |
| @img/sharp-linuxmusl-arm64 | 0.35.6 | runtime |
| @img/sharp-linuxmusl-x64 | 0.35.6 | runtime |
| @img/sharp-wasm32 | 0.35.6 | runtime |
| @img/sharp-webcontainers-wasm32 | 0.35.6 | runtime |
| @img/sharp-win32-arm64 | 0.35.6 | runtime |
| @img/sharp-win32-ia32 | 0.35.6 | runtime |
| @img/sharp-win32-x64 | 0.35.6 | runtime |
| @next/safe-image-optimization-darwin-arm64 | 0.0.5 | runtime |
| @next/safe-image-optimization-darwin-x64 | 0.0.5 | runtime |
| @next/safe-image-optimization-freebsd-wasm | 0.0.5 | runtime |
| @next/safe-image-optimization-linux-arm64-gnu | 0.0.5 | runtime |
| @next/safe-image-optimization-linux-arm64-musl | 0.0.5 | runtime |
| @next/safe-image-optimization-linux-riscv64-gnu | 0.0.5 | runtime |
| @next/safe-image-optimization-linux-x64-musl | 0.0.5 | runtime |
| @next/safe-image-optimization-webcontainers-wasm | 0.0.5 | runtime |
| @next/safe-image-optimization-win32-arm64-msvc | 0.0.5 | runtime |
| @next/safe-image-optimization-win32-x64-msvc | 0.0.5 | runtime |
| @next/swc-darwin-arm64 | 16.5.2 | runtime |
| @next/swc-darwin-x64 | 16.5.2 | runtime |
| @next/swc-linux-arm64-gnu | 16.5.2 | runtime |
| @next/swc-linux-arm64-musl | 16.5.2 | runtime |
| @next/swc-linux-x64-musl | 16.5.2 | runtime |
| @next/swc-win32-arm64-msvc | 16.5.2 | runtime |
| @next/swc-win32-x64-msvc | 16.5.2 | runtime |
| @parcel/watcher-android-arm64 | 2.6.0 | runtime |
| @parcel/watcher-darwin-arm64 | 2.6.0 | runtime |
| @parcel/watcher-darwin-x64 | 2.6.0 | runtime |
| @parcel/watcher-freebsd-x64 | 2.6.0 | runtime |
| @parcel/watcher-linux-arm-glibc | 2.6.0 | runtime |
| @parcel/watcher-linux-arm-musl | 2.6.0 | runtime |
| @parcel/watcher-linux-arm64-glibc | 2.6.0 | runtime |
| @parcel/watcher-linux-arm64-musl | 2.6.0 | runtime |
| @parcel/watcher-linux-x64-musl | 2.6.0 | runtime |
| @parcel/watcher-win32-arm64 | 2.6.0 | runtime |
| @parcel/watcher-win32-x64 | 2.6.0 | runtime |
| @swc/core-darwin-arm64 | 1.16.32 | runtime |
| @swc/core-darwin-x64 | 1.16.32 | runtime |
| @swc/core-linux-arm-gnueabihf | 1.16.32 | runtime |
| @swc/core-linux-arm64-gnu | 1.16.32 | runtime |
| @swc/core-linux-arm64-musl | 1.16.32 | runtime |
| @swc/core-linux-ppc64-gnu | 1.16.32 | runtime |
| @swc/core-linux-s390x-gnu | 1.16.32 | runtime |
| @swc/core-linux-x64-musl | 1.16.32 | runtime |
| @swc/core-win32-arm64-msvc | 1.16.32 | runtime |
| @swc/core-win32-ia32-msvc | 1.16.32 | runtime |
| @swc/core-win32-x64-msvc | 1.16.32 | runtime |
| @esbuild/aix-ppc64 | 0.28.2 | development |
| @esbuild/android-arm | 0.28.2 | development |
| @esbuild/android-arm64 | 0.28.2 | development |
| @esbuild/android-x64 | 0.28.2 | development |
| @esbuild/darwin-arm64 | 0.28.2 | development |
| @esbuild/darwin-x64 | 0.28.2 | development |
| @esbuild/freebsd-arm64 | 0.28.2 | development |
| @esbuild/freebsd-x64 | 0.28.2 | development |
| @esbuild/linux-arm | 0.28.2 | development |
| @esbuild/linux-arm64 | 0.28.2 | development |
| @esbuild/linux-ia32 | 0.28.2 | development |
| @esbuild/linux-loong64 | 0.28.2 | development |
| @esbuild/linux-mips64el | 0.28.2 | development |
| @esbuild/linux-ppc64 | 0.28.2 | development |
| @esbuild/linux-riscv64 | 0.28.2 | development |
| @esbuild/linux-s390x | 0.28.2 | development |
| @esbuild/netbsd-arm64 | 0.28.2 | development |
| @esbuild/netbsd-x64 | 0.28.2 | development |
| @esbuild/openbsd-arm64 | 0.28.2 | development |
| @esbuild/openbsd-x64 | 0.28.2 | development |
| @esbuild/openharmony-arm64 | 0.28.2 | development |
| @esbuild/sunos-x64 | 0.28.2 | development |
| @esbuild/win32-arm64 | 0.28.2 | development |
| @esbuild/win32-ia32 | 0.28.2 | development |
| @esbuild/win32-x64 | 0.28.2 | development |
| @tailwindcss/oxide-android-arm64 | 4.3.3 | development |
| @tailwindcss/oxide-darwin-arm64 | 4.3.3 | development |
| @tailwindcss/oxide-darwin-x64 | 4.3.3 | development |
| @tailwindcss/oxide-freebsd-x64 | 4.3.3 | development |
| @tailwindcss/oxide-linux-arm-gnueabihf | 4.3.3 | development |
| @tailwindcss/oxide-linux-arm64-gnu | 4.3.3 | development |
| @tailwindcss/oxide-linux-arm64-musl | 4.3.3 | development |
| @tailwindcss/oxide-linux-x64-musl | 4.3.3 | development |
| @tailwindcss/oxide-wasm32-wasi | 4.3.3 | development |
| @tailwindcss/oxide-win32-arm64-msvc | 4.3.3 | development |
| @tailwindcss/oxide-win32-x64-msvc | 4.3.3 | development |
| @unrs/resolver-binding-android-arm-eabi | 1.13.0 | development |
| @unrs/resolver-binding-android-arm64 | 1.13.0 | development |
| @unrs/resolver-binding-darwin-arm64 | 1.13.0 | development |
| @unrs/resolver-binding-darwin-x64 | 1.13.0 | development |
| @unrs/resolver-binding-freebsd-x64 | 1.13.0 | development |
| @unrs/resolver-binding-linux-arm-gnueabihf | 1.13.0 | development |
| @unrs/resolver-binding-linux-arm-musleabihf | 1.13.0 | development |
| @unrs/resolver-binding-linux-arm64-gnu | 1.13.0 | development |
| @unrs/resolver-binding-linux-arm64-musl | 1.13.0 | development |
| @unrs/resolver-binding-linux-loong64-gnu | 1.13.0 | development |
| @unrs/resolver-binding-linux-loong64-musl | 1.13.0 | development |
| @unrs/resolver-binding-linux-ppc64-gnu | 1.13.0 | development |
| @unrs/resolver-binding-linux-riscv64-gnu | 1.13.0 | development |
| @unrs/resolver-binding-linux-riscv64-musl | 1.13.0 | development |
| @unrs/resolver-binding-linux-s390x-gnu | 1.13.0 | development |
| @unrs/resolver-binding-linux-x64-musl | 1.13.0 | development |
| @unrs/resolver-binding-openharmony-arm64 | 1.13.0 | development |
| @unrs/resolver-binding-win32-arm64-msvc | 1.13.0 | development |
| @unrs/resolver-binding-win32-ia32-msvc | 1.13.0 | development |
| @unrs/resolver-binding-win32-x64-msvc | 1.13.0 | development |
| fsevents | 2.3.3 | development |
| lightningcss-android-arm64 | 1.32.0 | development |
| lightningcss-darwin-arm64 | 1.32.0 | development |
| lightningcss-darwin-x64 | 1.32.0 | development |
| lightningcss-freebsd-x64 | 1.32.0 | development |
| lightningcss-linux-arm-gnueabihf | 1.32.0 | development |
| lightningcss-linux-arm64-gnu | 1.32.0 | development |
| lightningcss-linux-arm64-musl | 1.32.0 | development |
| lightningcss-linux-x64-musl | 1.32.0 | development |
| lightningcss-win32-arm64-msvc | 1.32.0 | development |
| lightningcss-win32-x64-msvc | 1.32.0 | development |

## Avisos de copyright y atribución por paquete

Copyright extraído de las líneas `Copyright`/`©` del `LICENSE` del paquete cuando existen; autoría tomada de `author`/`copyright` de `package.json`. No se inventan titulares: si el paquete no declara copyright ni autor, se indica expresamente.

### Runtime

- **@better-auth/passkey@1.7.32** (MIT, direct-runtime): Copyright (LICENSE): `Copyright (c) 2024 - present, Bereket Engida`
- **@dashild/admin@0.1.0-alpha.29** (MIT, direct-runtime): Copyright (LICENSE): `Copyright (c) 2026 Daljomar Morillo`; Autor (package.json): `Daljomar Morillo`
- **@dashild/core@0.1.0-alpha.29** (MIT, direct-runtime): Copyright (LICENSE): `Copyright (c) 2026 Daljomar Morillo`; Autor (package.json): `Daljomar Morillo`
- **@js-temporal/polyfill@0.5.1** (ISC, direct-runtime): Copyright (LICENSE): `Copyright 2017, 2018, 2019, 2020 ECMA International`; Autor (package.json): `Philipp Dunkel <pip@pipobscure.com>`
- **@pdf-lib/fontkit@1.1.1** (MIT, direct-runtime): Autor (package.json): `Andrew Dillon <andrew.dillon.j@gmail.com>`
- **@prisma/adapter-pg@7.10.1** (Apache-2.0, direct-runtime): Autor (package.json): `Tom Houlé <houle@prisma.io>`
- **@prisma/client@7.10.1** (Apache-2.0, direct-runtime): Autor (package.json): `Tim Suchanek <suchanek@prisma.io>`
- **better-auth@1.7.32** (MIT, direct-runtime): Copyright (LICENSE): `Copyright (c) 2024 - present, Bereket Engida`
- **calendarkit-pro@2.0.0** (MIT, direct-runtime): Copyright (LICENSE): `Copyright (c) 2024 Zesor`; Autor (package.json): `CalendarKit Team`
- **date-fns@4.4.0** (MIT, direct-runtime): Copyright (LICENSE): `Copyright (c) 2021 Sasha Koss and Lesha Koss https://kossnocorp.mit-license.org`
- **lucide-react@1.93.0** (ISC, direct-runtime): Copyright (LICENSE): `Copyright (c) 2026 Lucide Icons and Contributors`; `Copyright (c) 2013-present Cole Bemis`; Autor (package.json): `Eric Fennis`
- **next@16.5.2** (MIT, direct-runtime): Copyright (LICENSE): `Copyright (c) 2025 Vercel, Inc.`
- **next-intl@4.17.5** (MIT, direct-runtime): Copyright (LICENSE): `Copyright (c) 2024 Jan Amann`; Autor (package.json): `Jan Amann <jan@amann.work>`
- **nodemailer@11.2.0** (MIT-0, direct-runtime): Copyright (LICENSE): `Copyright (c) 2011-2023 Andris Reinman`; Autor (package.json): `Andris Reinman`
- **pdf-lib@1.17.1** (MIT, direct-runtime): Copyright (LICENSE): `Copyright (c) 2019 Andrew Dillon`; Autor (package.json): `Andrew Dillon <andrew.dillon.j@gmail.com>`
- **pg@8.23.1** (MIT, direct-runtime): Copyright (LICENSE): `Copyright (c) 2010 - 2021 Brian Carlson`; Autor (package.json): `Brian Carlson <brian.m.carlson@gmail.com>`
- **react@19.3.1** (MIT, direct-runtime): Copyright (LICENSE): `Copyright (c) Meta Platforms, Inc. and affiliates.`
- **react-dom@19.3.1** (MIT, direct-runtime): Copyright (LICENSE): `Copyright (c) Meta Platforms, Inc. and affiliates.`
- **shadcn@4.24.1** (MIT, direct-runtime): Copyright (LICENSE): `Copyright (c) 2023 shadcn`; Autor (package.json): `shadcn`
- **sonner@2.0.8** (MIT, direct-runtime): Copyright (LICENSE): `Copyright (c) 2023 Emil Kowalski`; Autor (package.json): `Emil Kowalski <e@emilkowal.ski>`
- **tw-animate-css@1.5.0** (MIT, direct-runtime): Copyright (LICENSE): `Copyright (c) 2025 Wombosvideo`; Autor (package.json): `Luca Bosin`
- **zod@4.6.7** (MIT, direct-runtime): Copyright (LICENSE): `Copyright (c) 2025 Colin McDonnell`; Autor (package.json): `Colin McDonnell <zod@colinhacks.com>`
- **@babel/code-frame@7.29.20** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/compat-data@7.29.17** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/core@7.29.20** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/generator@7.29.20** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/helper-annotate-as-pure@7.29.17** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/helper-compilation-targets@7.29.17** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/helper-create-class-features-plugin@7.29.20** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/helper-globals@7.29.17** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/helper-member-expression-to-functions@7.29.18** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/helper-module-imports@7.29.17** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/helper-module-transforms@7.29.20** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/helper-optimise-call-expression@7.29.17** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/helper-plugin-utils@7.29.17** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/helper-replace-supers@7.29.17** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/helper-skip-transparent-expression-wrappers@7.29.17** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/helper-string-parser@7.29.20** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/helper-validator-identifier@7.29.20** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/helper-validator-option@7.29.17** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/helpers@7.29.20** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; `Copyright (c) 2014-present, Facebook, Inc. (ONLY ./src/helpers/regenerator* files)`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/parser@7.29.20** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (C) 2012-2014 by various contributors (see AUTHORS)`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/plugin-syntax-jsx@7.29.17** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/plugin-syntax-typescript@7.29.17** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/plugin-transform-modules-commonjs@7.29.17** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/plugin-transform-typescript@7.29.20** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/preset-typescript@7.29.17** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/template@7.29.17** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/traverse@7.29.20** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/types@7.29.20** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@better-auth/core@1.7.32** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2024 - present, Bereket Engida`
- **@better-auth/drizzle-adapter@1.7.32** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2024 - present, Bereket Engida`
- **@better-auth/kysely-adapter@1.7.32** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2024 - present, Bereket Engida`
- **@better-auth/memory-adapter@1.7.32** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2024 - present, Bereket Engida`
- **@better-auth/mongo-adapter@1.7.32** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2024 - present, Bereket Engida`
- **@better-auth/prisma-adapter@1.7.32** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2024 - present, Bereket Engida`
- **@better-auth/telemetry@1.7.32** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2024 - present, Bereket Engida`
- **@better-auth/utils@0.5.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2024 - present, Bereket Engida`; Autor (package.json): `Bereket Engida`
- **@better-fetch/fetch@1.3.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Bereket Engida`
- **@dnd-kit/accessibility@3.1.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2021, Claudéric Demers`; Autor (package.json): `Claudéric Demers`
- **@dnd-kit/core@6.3.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2021, Claudéric Demers`; Autor (package.json): `Claudéric Demers`
- **@dnd-kit/utilities@3.2.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2021, Claudéric Demers`; Autor (package.json): `Claudéric Demers`
- **@dotenvx/dotenvx@1.75.1** (BSD-3-Clause, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2024, Scott Motte`; Autor (package.json): `@motdotla`
- **@dotenvx/primitives@0.8.0** (BSD-3-Clause, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2024, Scott Motte`; Autor (package.json): `@motdotla`
- **@eloqnt/config@0.1.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2026 Jan Amann`
- **@eloqnt/extractor@0.1.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2026 Jan Amann`
- **@eloqnt/format-json@0.1.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2026 Jan Amann`
- **@eloqnt/format-po@0.1.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2026 Jan Amann`
- **@eloqnt/icu-minify@4.16.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2024 Jan Amann`; Autor (package.json): `Jan Amann <jan@amann.work>`
- **@eloqnt/messages@0.1.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2026 Jan Amann`
- **@eloqnt/po-parser@2.2.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2025 Jan Amann`
- **@eloqnt/swc-plugin-extractor@4.15.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2024 Jan Amann`; Autor (package.json): `Jan Amann <jan@amann.work>`
- **@floating-ui/core@1.8.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2021-present Floating UI contributors`; Autor (package.json): `atomiks`
- **@floating-ui/dom@1.8.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2021-present Floating UI contributors`; Autor (package.json): `atomiks`
- **@floating-ui/react-dom@2.1.9** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2021-present Floating UI contributors`; Autor (package.json): `atomiks`
- **@floating-ui/utils@0.2.12** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2021-present Floating UI contributors`; Autor (package.json): `atomiks`
- **@formatjs/fast-memoize@3.1.8** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2023 FormatJS`; Autor (package.json): `Long Ho <holevietlong@gmail.com>`
- **@formatjs/icu-messageformat-parser@3.5.23** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2023 FormatJS`
- **@formatjs/icu-skeleton-parser@2.1.13** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2023 FormatJS`
- **@formatjs/intl-localematcher@0.10.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2023 FormatJS`; Autor (package.json): `Long Ho <holevietlong@gmail.com>`
- **@hexagon/base64@1.1.28** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2021-2022 Hexagon <github.com/Hexagon>`; Autor (package.json): `Hexagon <github.com/hexagon>`
- **@hookform/resolvers@7.0.21** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2019-present Beier(Bill) Luo`; Autor (package.json): `bluebill1049 <bluebill1049@hotmail.com>`
- **@img/colour@1.1.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2012 Heather Arthur`; `Copyright (c) 2011-2016 Heather Arthur <fayearthur@gmail.com>.`; `Copyright (c) 2016-2021 Josh Junon <josh@junon.me>.`; `Copyright (c) 2011 Heather Arthur <fayearthur@gmail.com>`; `Copyright (c) 2015 Dmitry Ivanov`
- **@img/sharp-libvips-linux-x64@1.3.5** (LGPL-3.0-or-later, transitive-runtime): Autor (package.json): `Lovell Fuller <npm@lovell.info>`
- **@img/sharp-linux-x64@0.35.6** (Apache-2.0, transitive-runtime): Autor (package.json): `Lovell Fuller <npm@lovell.info>`
- **@isaacs/nonrecursive-glob-match@1.1.0** (BlueOak-1.0.0, transitive-runtime): sin copyright ni autor explícito en package.json/LICENSE; titular a confirmar upstream
- **@jridgewell/gen-mapping@0.3.13** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright 2024 Justin Ridgewell <justin@ridgewell.name>`; Autor (package.json): `Justin Ridgewell <justin@ridgewell.name>`
- **@jridgewell/remapping@2.3.5** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright 2024 Justin Ridgewell <justin@ridgewell.name>`; Autor (package.json): `Justin Ridgewell <justin@ridgewell.name>`
- **@jridgewell/resolve-uri@3.1.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright 2019 Justin Ridgewell <jridgewell@google.com>`; Autor (package.json): `Justin Ridgewell <justin@ridgewell.name>`
- **@jridgewell/sourcemap-codec@1.6.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright 2024 Justin Ridgewell <justin@ridgewell.name>`; Autor (package.json): `Justin Ridgewell <justin@ridgewell.name>`
- **@jridgewell/trace-mapping@0.3.31** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright 2024 Justin Ridgewell <justin@ridgewell.name>`; Autor (package.json): `Justin Ridgewell <justin@ridgewell.name>`
- **@levischuck/tiny-cbor@0.2.13** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2025 Levi`
- **@modelcontextprotocol/core@2.5.0** (Apache-2.0, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2024-2025 Model Context Protocol a Series of LF Projects, LLC.`; Autor (package.json): `Anthropic, PBC (https://anthropic.com)`
- **@modelcontextprotocol/server@2.5.0** (Apache-2.0, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2024-2025 Model Context Protocol a Series of LF Projects, LLC.`; Autor (package.json): `Anthropic, PBC (https://anthropic.com)`
- **@next/env@16.5.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2025 Vercel, Inc.`; Autor (package.json): `Next.js Team <support@vercel.com>`
- **@next/safe-image-optimization@0.0.5** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2026 Vercel, Inc.`
- **@next/safe-image-optimization-linux-x64-gnu@0.0.5** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2026 Vercel, Inc.`
- **@next/swc-linux-x64-gnu@16.5.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2025 Vercel, Inc.`
- **@noble/ciphers@2.5.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 Paul Miller (https://paulmillr.com)`; `Copyright (c) 2016 Thomas Pornin <pornin@bolet.org>`; Autor (package.json): `Paul Miller (https://paulmillr.com)`
- **@noble/hashes@2.5.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 Paul Miller (https://paulmillr.com)`; Autor (package.json): `Paul Miller (https://paulmillr.com)`
- **@nodelib/fs.scandir@2.1.5** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Denis Malinochkin`
- **@nodelib/fs.stat@2.0.5** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Denis Malinochkin`
- **@nodelib/fs.walk@1.2.8** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Denis Malinochkin`
- **@opentelemetry/api@1.9.1** (Apache-2.0, transitive-runtime): Autor (package.json): `OpenTelemetry Authors`
- **@parcel/watcher@2.6.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2017-present Devon Govett`
- **@parcel/watcher-linux-x64-glibc@2.6.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2017-present Devon Govett`
- **@pdf-lib/standard-fonts@1.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2018 Andrew Dillon`; Autor (package.json): `Andrew Dillon <andrew.dillon.j@gmail.com>`
- **@pdf-lib/upng@1.0.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2017 Photopea`; Autor (package.json): `photopea (https://github.com/photopea)`
- **@peculiar/asn1-android@2.11.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2020`; Autor (package.json): `PeculiarVentures, LLC`
- **@peculiar/asn1-cms@2.11.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2020`; Autor (package.json): `PeculiarVentures, LLC`
- **@peculiar/asn1-csr@2.11.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2020`; Autor (package.json): `PeculiarVentures, LLC`
- **@peculiar/asn1-ecc@2.11.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2020`; Autor (package.json): `PeculiarVentures, LLC`
- **@peculiar/asn1-pfx@2.11.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2020`; Autor (package.json): `PeculiarVentures, LLC`
- **@peculiar/asn1-pkcs8@2.11.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2020`; Autor (package.json): `PeculiarVentures, LLC`
- **@peculiar/asn1-pkcs9@2.11.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2020`; Autor (package.json): `PeculiarVentures, LLC`
- **@peculiar/asn1-rsa@2.11.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2020`; Autor (package.json): `PeculiarVentures, LLC`
- **@peculiar/asn1-schema@2.11.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2020`; Autor (package.json): `PeculiarVentures, LLC`
- **@peculiar/asn1-x509@2.11.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2020`; Autor (package.json): `PeculiarVentures, LLC`
- **@peculiar/asn1-x509-attr@2.11.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2020`; Autor (package.json): `PeculiarVentures, LLC`
- **@peculiar/utils@2.0.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2017-2026 Peculiar Ventures, LLC`; Autor (package.json): `PeculiarVentures`
- **@peculiar/x509@1.14.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Peculiar Ventures. All rights reserved.`; Autor (package.json): `Peculiar Ventures LLC`
- **@prisma/client-runtime-utils@7.10.1** (Apache-2.0, transitive-runtime): sin copyright ni autor explícito en package.json/LICENSE; titular a confirmar upstream
- **@prisma/debug@7.10.1** (Apache-2.0, transitive-runtime): Autor (package.json): `Tim Suchanek <suchanek@prisma.io>`
- **@prisma/driver-adapter-utils@7.10.1** (Apache-2.0, transitive-runtime): Autor (package.json): `Alberto Schiabel <schiabel@prisma.io>`
- **@radix-ui/react-accessible-icon@1.2.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-accordion@1.3.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-alert-dialog@1.2.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-arrow@1.1.20** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-aspect-ratio@1.2.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-avatar@1.3.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-checkbox@1.4.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-collapsible@1.2.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-collection@1.2.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-compose-refs@1.1.7** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-context@1.3.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-context-menu@2.4.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-dialog@1.3.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-direction@1.2.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-dismissable-layer@1.2.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-dropdown-menu@2.2.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-focus-guards@1.2.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-focus-scope@1.3.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-form@0.3.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-hover-card@1.2.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-id@1.1.6** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-label@2.1.20** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-menu@2.2.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-menubar@1.2.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-navigation-menu@1.4.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-one-time-password-field@0.2.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-password-toggle-field@0.2.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-popover@1.3.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-popper@1.4.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-portal@1.2.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-presence@1.1.13** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-primitive@2.2.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-progress@1.2.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-radio-group@1.5.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-roving-focus@1.2.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-scroll-area@1.4.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-select@2.4.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-separator@1.2.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-slider@1.6.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-slot@1.5.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-switch@1.4.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-tabs@1.2.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-toast@1.3.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-toggle@1.2.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-toggle-group@1.2.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-toolbar@1.2.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-tooltip@1.4.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-use-callback-ref@1.1.7** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-use-controllable-state@1.3.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-use-effect-event@0.0.7** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-use-escape-keydown@1.1.8** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-use-is-hydrated@0.1.5** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-use-layout-effect@1.1.6** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-use-previous@1.1.6** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-use-size@1.1.7** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-visually-hidden@1.2.16** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/utils@0.0.5** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@reduxjs/toolkit@2.16.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2018 Mark Erikson`; Autor (package.json): `Mark Erikson <mark@isquaredsoftware.com>`
- **@schummar/icu-type-parser@1.21.5** (MIT, transitive-runtime): Autor (package.json): `Marco Schumacher <marco@schumacher.dev>`
- **@sec-ant/readable-stream@0.4.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 Ze-Zheng Wu`; Autor (package.json): `Ze-Zheng Wu`
- **@shadcn/registry@0.3.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2023 shadcn`; Autor (package.json): `shadcn`
- **@simplewebauthn/browser@13.3.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2020 Matthew Miller`; Autor (package.json): `Matthew Miller <matthew@millerti.me>`
- **@simplewebauthn/server@13.3.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2020 Matthew Miller`; Autor (package.json): `Matthew Miller <matthew@millerti.me>`
- **@sindresorhus/merge-streams@4.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **@standard-schema/spec@1.1.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2024 Colin McDonnell`; Autor (package.json): `Colin McDonnell`
- **@standard-schema/utils@0.3.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2024 Fabian Hiller`; Autor (package.json): `Fabian Hiller`
- **@swc/core@1.16.32** (Apache-2.0, transitive-runtime): Copyright (LICENSE): `Copyright 2024 SWC contributors.`; Autor (package.json): `강동윤 <kdy1997.dev@gmail.com>`
- **@swc/core-linux-x64-gnu@1.16.32** (Apache-2.0 AND MIT, transitive-runtime): Copyright (LICENSE): `Copyright 2024 SWC contributors.`; Autor (package.json): `강동윤 <kdy1997.dev@gmail.com>`
- **@swc/counter@0.1.3** (Apache-2.0, transitive-runtime): Autor (package.json): `강동윤 <kdy1997.dev@gmail.com>`
- **@swc/helpers@0.5.24** (Apache-2.0, transitive-runtime): Copyright (LICENSE): `Copyright 2024 SWC contributors.`; Autor (package.json): `강동윤 <kdy1997.dev@gmail.com>`
- **@swc/types@0.1.28** (Apache-2.0, transitive-runtime): Copyright (LICENSE): `Copyright 2024 SWC contributors.`; Autor (package.json): `강동윤 <kdy1997.dev@gmail.com>`
- **@tanstack/react-table@8.21.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2016 Tanner Linsley`; Autor (package.json): `Tanner Linsley`
- **@tanstack/table-core@8.21.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2016 Tanner Linsley`; Autor (package.json): `Tanner Linsley`
- **@ts-morph/common@0.29.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2017 David Sherret`; Autor (package.json): `David Sherret`
- **@types/d3-array@3.2.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **@types/d3-color@3.1.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **@types/d3-ease@3.0.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **@types/d3-interpolate@3.0.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **@types/d3-path@3.1.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **@types/d3-scale@4.0.9** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **@types/d3-shape@3.2.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **@types/d3-time@3.0.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **@types/d3-timer@3.0.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **@types/node@22.20.8** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **@types/pg@8.23.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **@types/use-sync-external-store@0.0.6** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **@types/validate-npm-package-name@4.0.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **ajv@8.20.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2015-2021 Evgeny Poberezkin`; Autor (package.json): `Evgeny Poberezkin`
- **ajv-formats@2.1.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2020 Evgeny Poberezkin`; Autor (package.json): `Evgeny Poberezkin`
- **ansi-colors@4.1.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2015-present, Brian Woodward.`; Autor (package.json): `Brian Woodward (https://github.com/doowb)`
- **ansi-regex@5.0.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **ansi-regex@6.6.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`
- **asn1js@3.1.0** (BSD-3-Clause, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014, GMO GlobalSign`; `Copyright (c) 2015-2022, Peculiar Ventures`; Autor (package.json): `Yury Strozhevsky <yury@strozhevsky.com>`
- **ast-types@0.16.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2013 Ben Newman <bn@cs.stanford.edu>`; Autor (package.json): `Ben Newman <bn@cs.stanford.edu>`
- **atomically@1.7.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2020-present Fabio Spampinato`; Autor (package.json): `Fabio Spampinato <spampinabio@gmail.com>`
- **balanced-match@4.0.4** (MIT, transitive-runtime): sin copyright ni autor explícito en package.json/LICENSE; titular a confirmar upstream
- **baseline-browser-mapping@2.11.44** (Apache-2.0, transitive-runtime): sin copyright ni autor explícito en package.json/LICENSE; titular a confirmar upstream
- **better-call@1.4.6** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2025 Bereket Engida`; `Copyright (C) 2025 Bereket Engida`
- **brace-expansion@5.1.5** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright Julian Gruber <julian@juliangruber.com>`
- **braces@3.0.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present, Jon Schlinkert.`; Autor (package.json): `Jon Schlinkert (https://github.com/jonschlinkert)`
- **browserslist@4.29.6** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright 2014 Andrey Sitnik <andrey@sitnik.es> and other contributors`; Autor (package.json): `Andrey Sitnik <andrey@sitnik.es>`
- **bundle-name@4.1.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **caniuse-lite@1.0.30001834** (CC-BY-4.0, transitive-runtime): Autor (package.json): `Ben Briggs <beneb.info@gmail.com>`
- **chalk@5.6.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`
- **class-variance-authority@0.7.1** (Apache-2.0, transitive-runtime): Copyright (LICENSE): `Copyright 2022 Joe Bell`; Autor (package.json): `Joe Bell (https://joebell.co.uk)`
- **cli-cursor@5.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **cli-spinners@2.9.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **client-only@0.0.1** (MIT, transitive-runtime): sin copyright ni autor explícito en package.json/LICENSE; titular a confirmar upstream
- **clsx@2.1.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Luke Edwards <luke.edwards05@gmail.com> (lukeed.com)`; Autor (package.json): `Luke Edwards <luke.edwards05@gmail.com>`
- **cn@0.2.6** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2026 shadcn`
- **cn@0.5.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2026 shadcn`
- **code-block-writer@13.0.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2015-2024 David Sherret`; Autor (package.json): `David Sherret`
- **commander@11.1.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2011 TJ Holowaychuk <tj@vision-media.ca>`; Autor (package.json): `TJ Holowaychuk <tj@vision-media.ca>`
- **commander@14.0.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2011 TJ Holowaychuk <tj@vision-media.ca>`; Autor (package.json): `TJ Holowaychuk <tj@vision-media.ca>`
- **conf@10.2.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **content-type@2.1.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2015 Douglas Christopher Wilson`; Autor (package.json): `Douglas Christopher Wilson <doug@somethingdoug.com>`
- **convert-source-map@2.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright 2013 Thorsten Lorenz.`; Autor (package.json): `Thorsten Lorenz <thlorenz@gmx.de>`
- **cross-spawn@7.1.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2018 Made With MOXY Lda <hello@moxy.studio>`; Autor (package.json): `André Cruz <andre@moxy.studio>`
- **d3-array@3.2.5** (ISC, transitive-runtime): Copyright (LICENSE): `Copyright 2010-2026 Mike Bostock`; Autor (package.json): `Mike Bostock`
- **d3-color@3.1.1** (ISC, transitive-runtime): Copyright (LICENSE): `Copyright 2010-2026 Mike Bostock`; Autor (package.json): `Mike Bostock`
- **d3-ease@3.0.2** (BSD-3-Clause, transitive-runtime): Copyright (LICENSE): `Copyright 2010-2026 Mike Bostock`; `Copyright 2001 Robert Penner`; Autor (package.json): `Mike Bostock`
- **d3-format@3.1.3** (ISC, transitive-runtime): Copyright (LICENSE): `Copyright 2010-2026 Mike Bostock`; Autor (package.json): `Mike Bostock`
- **d3-interpolate@3.0.2** (ISC, transitive-runtime): Copyright (LICENSE): `Copyright 2010-2026 Mike Bostock`; Autor (package.json): `Mike Bostock`
- **d3-path@3.1.1** (ISC, transitive-runtime): Copyright (LICENSE): `Copyright 2015-2026 Mike Bostock`; Autor (package.json): `Mike Bostock`
- **d3-scale@4.0.3** (ISC, transitive-runtime): Copyright (LICENSE): `Copyright 2010-2026 Mike Bostock`; Autor (package.json): `Mike Bostock`
- **d3-shape@3.2.1** (ISC, transitive-runtime): Copyright (LICENSE): `Copyright 2010-2026 Mike Bostock`; Autor (package.json): `Mike Bostock`
- **d3-time@3.1.1** (ISC, transitive-runtime): Copyright (LICENSE): `Copyright 2010-2026 Mike Bostock`; Autor (package.json): `Mike Bostock`
- **d3-time-format@4.1.1** (ISC, transitive-runtime): Copyright (LICENSE): `Copyright 2010-2026 Mike Bostock`; Autor (package.json): `Mike Bostock`
- **d3-timer@3.0.2** (ISC, transitive-runtime): Copyright (LICENSE): `Copyright 2010-2026 Mike Bostock`; Autor (package.json): `Mike Bostock`
- **debounce-fn@4.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **debug@4.4.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-2017 TJ Holowaychuk <tj@vision-media.ca>`; `Copyright (c) 2018-2021 Josh Junon`; Autor (package.json): `Josh Junon (https://github.com/qix-)`
- **decimal.js-light@2.5.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2020 Michael Mclaughlin`; Autor (package.json): `Michael Mclaughlin <M8ch88l@gmail.com>`
- **dedent@1.7.2** (MIT, transitive-runtime): Autor (package.json): `Desmond Brand <dmnd@desmondbrand.com>`
- **deepmerge@4.3.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2012 James Halliday, Josh Duff, and other contributors`
- **default-browser@5.5.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **default-browser-id@5.0.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **define-lazy-prop@2.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **define-lazy-prop@3.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **defu@6.1.7** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Pooya Parsa <pooya@pi0.io>`
- **detect-libc@2.1.2** (Apache-2.0, transitive-runtime): Autor (package.json): `Lovell Fuller <npm@lovell.info>`
- **detect-node-es@1.1.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2017 Ilya Kantor`; Autor (package.json): `Ilya Kantor`
- **diff@8.0.4** (BSD-3-Clause, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2009-2015, Kevin Decker <kpdecker@gmail.com>`
- **dot-prop@6.0.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **dotenv@17.4.2** (BSD-2-Clause, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2015, Scott Motte`
- **electron-to-chromium@1.5.508** (ISC, transitive-runtime): Copyright (LICENSE): `Copyright 2018 Kilian Valkhof`; Autor (package.json): `Kilian Valkhof`
- **emoji-regex@10.6.0** (MIT, transitive-runtime): Autor (package.json): `Mathias Bynens`
- **enquirer@2.4.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2016-present, Jon Schlinkert.`; Autor (package.json): `Jon Schlinkert (https://github.com/jonschlinkert)`
- **env-paths@2.2.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **es-toolkit@1.54.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2024 Viva Republica, Inc.`
- **escalade@3.2.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Luke Edwards <luke.edwards05@gmail.com> (lukeed.com)`; Autor (package.json): `Luke Edwards <luke.edwards05@gmail.com>`
- **esprima@4.0.1** (BSD-2-Clause, transitive-runtime): Copyright (LICENSE): `Copyright JS Foundation and other contributors, https://js.foundation/`; Autor (package.json): `Ariya Hidayat <ariya.hidayat@gmail.com>`
- **eventemitter3@5.0.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014 Arnout Kazemier`; Autor (package.json): `Arnout Kazemier`
- **execa@5.1.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **execa@9.6.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **fast-deep-equal@3.1.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2017 Evgeny Poberezkin`; Autor (package.json): `Evgeny Poberezkin`
- **fast-glob@3.3.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Denis Malinochkin`; Autor (package.json): `Denis Malinochkin`
- **fast-uri@3.1.9** (BSD-3-Clause, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2011-2021, Gary Court until https://github.com/garycourt/uri-js/commit/a1acf730b4bba3f1097c9f52e7d9d3aba8cdcaae`; `Copyright (c) 2021-present The Fastify team <https://github.com/fastify/fastify#team>`; Autor (package.json): `Vincent Le Goff <vince.legoff@gmail.com> (https://github.com/zekth)`
- **fastq@1.20.5** (ISC, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2015-2020, Matteo Collina <matteo.collina@gmail.com>`; Autor (package.json): `Matteo Collina <hello@matteocollina.com>`
- **fdir@6.5.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright 2023 Abdullah Atta`; Autor (package.json): `thecodrr <thecodrr@protonmail.com>`
- **figures@6.1.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **fill-range@7.1.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present, Jon Schlinkert.`; Autor (package.json): `Jon Schlinkert (https://github.com/jonschlinkert)`
- **find-up@3.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **fs-extra@11.4.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2011-2024 JP Richardson`; Autor (package.json): `JP Richardson <jprichardson@gmail.com>`
- **fuzzysort@3.1.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2018 Stephen Kamenar`; Autor (package.json): `farzher`
- **gensync@1.0.0-beta.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright 2018 Logan Smyth <loganfsmyth@gmail.com>`; Autor (package.json): `Logan Smyth <loganfsmyth@gmail.com>`
- **get-east-asian-width@1.7.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **get-nonce@1.0.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2020 Anton Korzunov`; Autor (package.json): `Anton Korzunov <thekashey@gmail.com>`
- **get-own-enumerable-keys@1.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **get-stream@6.0.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **get-stream@9.0.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **glob-parent@5.1.2** (ISC, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2015, 2019 Elan Shanker`; Autor (package.json): `Gulp Team <team@gulpjs.com> (https://gulpjs.com/)`
- **graceful-fs@4.2.12** (BlueOak-1.0.0, transitive-runtime): sin copyright ni autor explícito en package.json/LICENSE; titular a confirmar upstream
- **human-signals@2.1.0** (Apache-2.0, transitive-runtime): Copyright (LICENSE): `Copyright 2019 ehmicky <ehmicky@gmail.com>`; Autor (package.json): `ehmicky <ehmicky@gmail.com> (https://github.com/ehmicky)`
- **human-signals@8.0.1** (Apache-2.0, transitive-runtime): Copyright (LICENSE): `Copyright 2025 ehmicky <ehmicky@gmail.com>`; Autor (package.json): `ehmicky <ehmicky@gmail.com> (https://github.com/ehmicky)`
- **ignore@5.3.2** (MIT, transitive-runtime): Autor (package.json): `kael`
- **immer@11.2.14** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2017 Michel Weststrate`; Autor (package.json): `Michel Weststrate <info@michel.codes>`
- **internmap@2.0.3** (ISC, transitive-runtime): Copyright (LICENSE): `Copyright 2021 Mike Bostock`; Autor (package.json): `Mike Bostock`
- **intl-messageformat@12.2.2** (BSD-3-Clause, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2023, Oath Inc.`; Autor (package.json): `Eric Ferraiuolo <eferraiuolo@gmail.com>`
- **ip-address@10.7.7** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (C) 2011 by Beau Gunderson`; Autor (package.json): `Beau Gunderson <beau@beaugunderson.com> (https://beaugunderson.com/)`
- **is-docker@2.2.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **is-docker@3.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **is-extglob@2.1.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-2016, Jon Schlinkert`; Autor (package.json): `Jon Schlinkert (https://github.com/jonschlinkert)`
- **is-glob@4.0.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-2017, Jon Schlinkert.`; Autor (package.json): `Jon Schlinkert (https://github.com/jonschlinkert)`
- **is-in-ssh@1.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **is-inside-container@1.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **is-interactive@2.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **is-number@7.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present, Jon Schlinkert.`; Autor (package.json): `Jon Schlinkert (https://github.com/jonschlinkert)`
- **is-obj@2.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **is-obj@3.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **is-plain-obj@4.1.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **is-regexp@3.1.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **is-stream@2.0.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **is-stream@4.0.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **is-unicode-supported@1.3.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **is-unicode-supported@2.1.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **is-wsl@2.2.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **is-wsl@3.1.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **isexe@2.0.0** (ISC, transitive-runtime): Copyright (LICENSE): `Copyright (c) Isaac Z. Schlueter and Contributors`; Autor (package.json): `Isaac Z. Schlueter <i@izs.me> (http://blog.izs.me/)`
- **isexe@3.1.5** (BlueOak-1.0.0, transitive-runtime): Autor (package.json): `Isaac Z. Schlueter <i@izs.me> (http://blog.izs.me/)`
- **jose@6.3.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2018 Filip Skokan`; Autor (package.json): `Filip Skokan <panva.ip@gmail.com>`
- **js-tokens@4.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014, 2015, 2016, 2017, 2018 Simon Lydell`; Autor (package.json): `Simon Lydell`
- **jsbi@4.3.2** (Apache-2.0, transitive-runtime): sin copyright ni autor explícito en package.json/LICENSE; titular a confirmar upstream
- **jsesc@3.1.0** (MIT, transitive-runtime): Autor (package.json): `Mathias Bynens`
- **json-schema-traverse@1.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2017 Evgeny Poberezkin`; Autor (package.json): `Evgeny Poberezkin`
- **json-schema-typed@7.0.3** (BSD-2-Clause, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2018 IETF Trust, Austin Wright, Henry Andrews, Geraint Luff,`
- **json5@2.2.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2012-2018 Aseem Kishore, and [others].`; Autor (package.json): `Aseem Kishore <aseem.kishore@gmail.com>`
- **jsonfile@6.2.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2012-2015, JP Richardson <jprichardson@gmail.com>`; Autor (package.json): `JP Richardson <jprichardson@gmail.com>`
- **kleur@3.0.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Luke Edwards <luke.edwards05@gmail.com> (lukeed.com)`; Autor (package.json): `Luke Edwards <luke.edwards05@gmail.com>`
- **kleur@4.1.5** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Luke Edwards <luke.edwards05@gmail.com> (lukeed.com)`; Autor (package.json): `Luke Edwards <luke.edwards05@gmail.com>`
- **kysely@0.29.9** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 Sami Koskimäki`; Autor (package.json): `Sami Koskimäki <sami@jakso.me>`
- **libphonenumber-js@1.13.19** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2016 @catamphetamine <purecatamphetamine@gmail.com>`; Autor (package.json): `catamphetamine <purecatamphetamine@gmail.com>`
- **locate-path@3.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **log-symbols@6.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **lru-cache@5.1.1** (ISC, transitive-runtime): Copyright (LICENSE): `Copyright (c) Isaac Z. Schlueter and Contributors`; Autor (package.json): `Isaac Z. Schlueter <i@izs.me>`
- **merge-stream@2.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Stephen Sugden <me@stephensugden.com> (stephensugden.com)`; Autor (package.json): `Stephen Sugden <me@stephensugden.com>`
- **merge2@1.4.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-2020 Teambition`
- **micromatch@4.0.8** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-present, Jon Schlinkert.`; Autor (package.json): `Jon Schlinkert (https://github.com/jonschlinkert)`
- **mimic-fn@2.1.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **mimic-fn@3.1.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **mimic-function@5.0.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **minimatch@11.0.13** (BlueOak-1.0.0, transitive-runtime): Autor (package.json): `Isaac Z. Schlueter <i@izs.me> (http://blog.izs.me)`
- **minimist@1.2.8** (MIT, transitive-runtime): Autor (package.json): `James Halliday <mail@substack.net>`
- **ms@2.1.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2020 Vercel, Inc.`
- **nanoid@3.3.20** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright 2017 Andrey Sitnik <andrey@sitnik.ru>`; Autor (package.json): `Andrey Sitnik <andrey@sitnik.ru>`
- **nanostores@1.5.5** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright 2020 Andrey Sitnik <andrey@sitnik.es>`; Autor (package.json): `Andrey Sitnik <andrey@sitnik.es>`
- **negotiator@1.1.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2012-2014 Federico Romero`; `Copyright (c) 2012-2014 Isaac Z. Schlueter`; `Copyright (c) 2014-2015 Douglas Christopher Wilson`
- **node-addon-api@7.1.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2017 [Node.js API collaborators](https://github.com/nodejs/node-addon-api#collaborators)`
- **node-releases@2.0.69** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2017 Sergey Rubanov (https://github.com/chicoxyzzy)`; Autor (package.json): `Sergey Rubanov <chi187@gmail.com>`
- **npm-run-path@4.0.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **npm-run-path@6.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **object-treeify@1.1.33** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2019 Lukas Siemon`; Autor (package.json): `Lukas Siemon`
- **onetime@5.1.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **onetime@7.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **open@11.0.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **open@8.4.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **ora@8.2.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **p-limit@2.3.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **p-locate@3.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **p-try@2.2.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **pako@1.0.11** ((MIT AND Zlib), transitive-runtime): Copyright (LICENSE): `Copyright (C) 2014-2017 by Vitaly Puzrin and Andrei Tuputcyn`
- **parse-ms@4.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **path-browserify@1.0.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2013 James Halliday`; Autor (package.json): `James Halliday <mail@substack.net>`
- **path-exists@3.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **path-key@3.1.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **path-key@4.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **pg-cloudflare@1.4.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2010 - 2021 Brian Carlson`
- **pg-connection-string@2.14.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014 Iced Development`; Autor (package.json): `Blaine Bublitz <blaine@iceddev.com> (http://iceddev.com/)`
- **pg-int8@1.0.1** (ISC, transitive-runtime): Copyright (LICENSE): `Copyright © 2017, Charmander <~@charmander.me>`
- **pg-pool@3.14.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2017 Brian M. Carlson`; Autor (package.json): `Brian M. Carlson`
- **pg-protocol@1.16.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2010 - 2021 Brian Carlson`
- **pg-types@2.2.0** (MIT, transitive-runtime): Autor (package.json): `Brian M. Carlson`
- **pgpass@1.0.5** (MIT, transitive-runtime): Autor (package.json): `Hannes Hörl <hannes.hoerl+pgpass@snowreporter.com>`
- **picocolors@1.1.1** (ISC, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2021-2024 Oleksii Raspopov, Kostiantyn Denysov, Anton Verinov`; Autor (package.json): `Alexey Raspopov`
- **picomatch@2.3.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2017-present, Jon Schlinkert.`; Autor (package.json): `Jon Schlinkert (https://github.com/jonschlinkert)`
- **picomatch@4.0.7** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2017-present, Jon Schlinkert.`; Autor (package.json): `Jon Schlinkert (https://github.com/jonschlinkert)`
- **pkg-up@3.1.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **postcss@8.5.23** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright 2013 Andrey Sitnik <andrey@sitnik.es>`; Autor (package.json): `Andrey Sitnik <andrey@sitnik.es>`
- **postcss@8.5.35** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright 2013 Andrey Sitnik <andrey@sitnik.es>`; Autor (package.json): `Andrey Sitnik <andrey@sitnik.es>`
- **postcss-selector-parser@7.2.1** (MIT, transitive-runtime): sin copyright ni autor explícito en package.json/LICENSE; titular a confirmar upstream
- **postgres-array@2.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Ben Drucker <bvdrucker@gmail.com> (bendrucker.me)`; Autor (package.json): `Ben Drucker <bvdrucker@gmail.com>`
- **postgres-array@3.0.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Ben Drucker <bvdrucker@gmail.com> (bendrucker.me)`; Autor (package.json): `Ben Drucker <bvdrucker@gmail.com>`
- **postgres-bytea@1.0.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Ben Drucker <bvdrucker@gmail.com> (bendrucker.me)`; Autor (package.json): `Ben Drucker <bvdrucker@gmail.com>`
- **postgres-date@1.0.7** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Ben Drucker <bvdrucker@gmail.com> (bendrucker.me)`; Autor (package.json): `Ben Drucker <bvdrucker@gmail.com>`
- **postgres-interval@1.2.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Ben Drucker <bvdrucker@gmail.com> (bendrucker.me)`; Autor (package.json): `Ben Drucker <bvdrucker@gmail.com>`
- **powershell-utils@0.2.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **pretty-ms@9.3.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **prompts@2.4.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2018 Terkel Gjervig Nielsen`; Autor (package.json): `Terkel Gjervig <terkel@terkel.com>`
- **pvtsutils@1.3.6** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2017-2024 Peculiar Ventures, LLC`; Autor (package.json): `PeculiarVentures`
- **pvutils@1.2.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2016-2019, Peculiar Ventures`; Autor (package.json): `Yury Strozhevsky <yury@strozhevsky.com>`
- **queue-microtask@1.2.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Feross Aboukhadijeh`; Autor (package.json): `Feross Aboukhadijeh <feross@feross.org>`
- **radix-ui@1.8.4** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **react-hook-form@7.93.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2019-present Beier(Bill) Luo`; Autor (package.json): `Beier(Bill) Luo <bluebill1049@hotmail.com>`
- **react-is@19.3.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Meta Platforms, Inc. and affiliates.`
- **react-redux@9.3.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2015-present Dan Abramov`; Autor (package.json): `Dan Abramov <dan.abramov@me.com> (https://github.com/gaearon)`
- **react-remove-scroll@2.7.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2017 Anton Korzunov`; Autor (package.json): `Anton Korzunov <thekashey@gmail.com>`
- **react-remove-scroll-bar@2.3.9** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2025 Anton Korzunov <thekashey@gmail.com>`; Autor (package.json): `Anton Korzunov <thekashey@gmail.com>`
- **react-style-singleton@2.2.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2017 Anton Korzunov`; Autor (package.json): `Anton Korzunov (thekashey@gmail.com)`
- **recast@0.23.21** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2012 Ben Newman <bn@cs.stanford.edu>`; Autor (package.json): `Ben Newman <bn@cs.stanford.edu>`
- **recharts@3.11.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2015-present recharts`; Autor (package.json): `recharts group`
- **redux@5.0.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2015-present Dan Abramov`
- **redux-thunk@3.1.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2015-present Dan Abramov`; Autor (package.json): `Dan Abramov <dan.abramov@me.com>`
- **reflect-metadata@0.2.2** (Apache-2.0, transitive-runtime): Autor (package.json): `Ron Buckton <ron.buckton@microsoft.com>`
- **require-from-string@2.0.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Vsevolod Strukchinsky <floatdrop@gmail.com> (github.com/floatdrop)`; Autor (package.json): `Vsevolod Strukchinsky <floatdrop@gmail.com>`
- **reselect@5.2.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2015-2018 Reselect Contributors`
- **restore-cursor@5.1.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **reusify@1.1.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2015-2024 Matteo Collina`; Autor (package.json): `Matteo Collina <hello@matteocollina.com>`
- **rou3@0.9.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Pooya Parsa <pooya@pi0.io>`
- **rrule@2.8.1** (BSD-3-Clause, transitive-runtime): Copyright (LICENSE): `Copyright 2010, Jakub Roztocil <jakub@roztocil.name> and Lars Schöning`; `Copyright (c) 2003-2011 - Gustavo Niemeyer <gustavo@niemeyer.net>`; `Copyright (c) 2012 - Tomi Pieviläinen <tomi.pievilainen@iki.fi>`; Autor (package.json): `Jakub Roztocil, Lars Schöning, and David Golightly`
- **run-applescript@7.1.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **run-parallel@1.2.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Feross Aboukhadijeh`; Autor (package.json): `Feross Aboukhadijeh <feross@feross.org>`
- **scheduler@0.28.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Meta Platforms, Inc. and affiliates.`
- **semver@6.3.2** (ISC, transitive-runtime): Copyright (LICENSE): `Copyright (c) Isaac Z. Schlueter and Contributors`; Autor (package.json): `GitHub Inc.`
- **semver@7.8.6** (ISC, transitive-runtime): Copyright (LICENSE): `Copyright (c) Isaac Z. Schlueter and Contributors`; Autor (package.json): `GitHub Inc.`
- **set-cookie-parser@3.2.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2015 Nathan Friedly <nathan@nfriedly.com> (http://nfriedly.com/)`; Autor (package.json): `Nathan Friedly`
- **sharp@0.35.6** (Apache-2.0, transitive-runtime): Autor (package.json): `Lovell Fuller <npm@lovell.info>`
- **shebang-command@2.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Kevin Mårtensson <kevinmartensson@gmail.com> (github.com/kevva)`; Autor (package.json): `Kevin Mårtensson <kevinmartensson@gmail.com>`
- **shebang-regex@3.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **signal-exit@3.0.7** (ISC, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2015, Contributors`; Autor (package.json): `Ben Coe <ben@npmjs.com>`
- **signal-exit@4.1.0** (ISC, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2015-2023 Benjamin Coe, Isaac Z. Schlueter, and Contributors`; Autor (package.json): `Ben Coe <ben@npmjs.com>`
- **sisteransi@1.0.5** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2018 Terkel Gjervig Nielsen`; Autor (package.json): `Terkel Gjervig <terkel@terkel.com>`
- **smart-buffer@4.2.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2013-2017 Josh Glazebrook`; Autor (package.json): `Josh Glazebrook`
- **socks@2.8.11** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2013 Josh Glazebrook`; Autor (package.json): `Josh Glazebrook`
- **source-map@0.6.1** (BSD-3-Clause, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2009-2011, Mozilla Foundation and contributors`; Autor (package.json): `Nick Fitzgerald <nfitzgerald@mozilla.com>`
- **source-map-js@1.3.0** (BSD-3-Clause, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2009-2011, Mozilla Foundation and contributors`; Autor (package.json): `Valentin 7rulnik Semirulnik <v7rulnik@gmail.com>`
- **split2@4.2.0** (ISC, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-2018, Matteo Collina <hello@matteocollina.com>`; Autor (package.json): `Matteo Collina <hello@matteocollina.com>`
- **stdin-discarder@0.2.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **string-width@7.2.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **stringify-object@5.0.0** (BSD-2-Clause, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2015, Yeoman team`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **strip-ansi@6.0.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **strip-ansi@7.2.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **strip-bom@3.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **strip-final-newline@2.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **strip-final-newline@4.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **styled-jsx@5.1.6** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2016-present Vercel, Inc.`
- **systeminformation@5.33.34** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014-2026 Sebastian Hildebrandt`; Autor (package.json): `Sebastian Hildebrandt <hildebrandt@plus-innovations.com> (https://plus-innovations.com)`
- **tiny-invariant@1.3.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2019 Alexander Reardon`; Autor (package.json): `Alex Reardon <alexreardon@gmail.com>`
- **tinyglobby@0.2.17** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2024 Madeline Gurriarán`; Autor (package.json): `Superchupu`
- **to-regex-range@5.0.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2015-present, Jon Schlinkert.`; Autor (package.json): `Jon Schlinkert (https://github.com/jonschlinkert)`
- **ts-morph@28.0.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2017 David Sherret`; Autor (package.json): `David Sherret`
- **tsconfig-paths@4.2.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2016 Jonas Kello`; Autor (package.json): `Jonas Kello`
- **tslib@1.14.1** (0BSD, transitive-runtime): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`; Autor (package.json): `Microsoft Corp.`
- **tslib@2.9.1** (0BSD, transitive-runtime): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`; Autor (package.json): `Microsoft Corp.`
- **tsyringe@4.10.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Microsoft Corporation. All rights reserved.`; Autor (package.json): `Steven Hobson-Campbell`
- **type-fest@4.41.0** ((MIT OR CC0-1.0), transitive-runtime): Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **undici@7.30.5** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Matteo Collina and Undici contributors`
- **undici-types@6.21.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Matteo Collina and Undici contributors`
- **unicorn-magic@0.3.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **universalify@2.0.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2017, Ryan Zimmerman <opensrc@ryanzim.com>`; Autor (package.json): `Ryan Zimmerman <opensrc@ryanzim.com>`
- **update-browserslist-db@1.4.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright 2022 Andrey Sitnik <andrey@sitnik.es> and other contributors`; Autor (package.json): `Andrey Sitnik <andrey@sitnik.es>`
- **use-callback-ref@1.3.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2017 Anton Korzunov`; Autor (package.json): `theKashey <thekashey@gmail.com>`
- **use-intl@4.16.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2024 Jan Amann`; Autor (package.json): `Jan Amann <jan@amann.work>`
- **use-sidecar@1.1.3** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2017 Anton Korzunov`; Autor (package.json): `theKashey <thekashey@gmail.com>`
- **use-sync-external-store@1.7.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Meta Platforms, Inc. and affiliates.`
- **util-deprecate@1.0.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2014 Nathan Rajlich <nathan@tootallnate.net>`; Autor (package.json): `Nathan Rajlich <nathan@tootallnate.net> (http://n8.io/)`
- **validate-npm-package-name@7.0.2** (ISC, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2015, npm, Inc`; Autor (package.json): `GitHub Inc.`
- **victory-vendor@38.2.0** (MIT AND ISC AND BSD-3-Clause, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2015-2026 Nearform.`; `Copyright (c) 2016-2020 Alexey Svetliakov <https://github.com/asvetliakov>,`; `Copyright 2010-2022 Mike Bostock`; `Copyright 2010-2021 Mike Bostock`; `Copyright 2015-2021 Mike Bostock`; `Copyright 2021 Mike Bostock`; `Copyright 2001 Robert Penner`; `Copyright 2010-2016 Mike Bostock`; Autor (package.json): `Formidable`
- **which@2.0.2** (ISC, transitive-runtime): Copyright (LICENSE): `Copyright (c) Isaac Z. Schlueter and Contributors`; Autor (package.json): `Isaac Z. Schlueter <i@izs.me> (http://blog.izs.me)`
- **which@4.0.0** (ISC, transitive-runtime): Copyright (LICENSE): `Copyright (c) Isaac Z. Schlueter and Contributors`; Autor (package.json): `GitHub Inc.`
- **wsl-utils@1.0.1** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **xtend@4.0.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) 2012-2014 Raynos.`; Autor (package.json): `Raynos <raynos2@gmail.com>`
- **yallist@3.1.1** (ISC, transitive-runtime): Copyright (LICENSE): `Copyright (c) Isaac Z. Schlueter and Contributors`; Autor (package.json): `Isaac Z. Schlueter <i@izs.me> (http://blog.izs.me/)`
- **yocto-spinner@1.2.2** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **yoctocolors@2.2.0** (MIT, transitive-runtime): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`

### Desarrollo

- **@axe-core/playwright@4.14.1** (MPL-2.0, direct-dev): sin copyright ni autor explícito en package.json/LICENSE; titular a confirmar upstream
- **@dashild/cli@0.1.0-alpha.29** (MIT, direct-dev): Copyright (LICENSE): `Copyright (c) 2026 Daljomar Morillo`; Autor (package.json): `Daljomar Morillo`
- **@dashild/prisma@0.1.0-alpha.29** (MIT, direct-dev): Copyright (LICENSE): `Copyright (c) 2026 Daljomar Morillo`; Autor (package.json): `Daljomar Morillo`
- **@playwright/test@1.66.0** (Apache-2.0, direct-dev): Autor (package.json): `Microsoft Corporation`
- **@tailwindcss/postcss@4.3.3** (MIT, direct-dev): Copyright (LICENSE): `Copyright (c) Tailwind Labs, Inc.`
- **@types/nodemailer@8.0.2** (MIT, direct-dev): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **@types/react@19.3.4** (MIT, direct-dev): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **@types/react-dom@19.3.0** (MIT, direct-dev): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **dotenv@18.0.10** (BSD-2-Clause, direct-dev): Copyright (LICENSE): `Copyright (c) 2015, Scott Motte`
- **eslint@9.39.5** (MIT, direct-dev): Copyright (LICENSE): `Copyright OpenJS Foundation and other contributors, <www.openjsf.org>`; Autor (package.json): `Nicholas C. Zakas <nicholas+npm@nczconsulting.com>`
- **eslint-config-next@16.5.2** (MIT, direct-dev): Copyright (LICENSE): `Copyright (c) 2025 Vercel, Inc.`
- **prisma@7.10.1** (Apache-2.0, direct-dev): Autor (package.json): `Tim Suchanek <suchanek@prisma.io>`
- **tailwindcss@4.3.3** (MIT, direct-dev): Copyright (LICENSE): `Copyright (c) Tailwind Labs, Inc.`
- **tsx@4.23.16** (MIT, direct-dev): Copyright (LICENSE): `Copyright (c) Hiroki Osame <hiroki.osame@gmail.com>`; Autor (package.json): `Hiroki Osame <hiroki.osame@gmail.com>`
- **typescript@5.9.3** (Apache-2.0, direct-dev): Autor (package.json): `Microsoft Corp.`
- **@alloc/quick-lru@5.3.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **@babel/helper-string-parser@8.1.8** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/helper-validator-identifier@8.1.8** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/parser@8.1.8** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (C) 2012-2014 by various contributors (see AUTHORS)`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@babel/types@8.1.8** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2014-present Sebastian McKenzie and other contributors`; Autor (package.json): `The Babel Team (https://babel.dev/team)`
- **@electric-sql/pglite@0.4.3** (Apache-2.0, transitive-dev): Autor (package.json): `Electric DB Limited`
- **@electric-sql/pglite-socket@0.1.3** (Apache-2.0, transitive-dev): Autor (package.json): `Electric DB Limited`
- **@electric-sql/pglite-tools@0.3.3** (Apache-2.0, transitive-dev): Autor (package.json): `Electric DB Limited`
- **@esbuild/linux-x64@0.28.2** (MIT, transitive-dev): sin copyright ni autor explícito en package.json/LICENSE; titular a confirmar upstream
- **@eslint-community/eslint-utils@4.10.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2018 Toru Nagashima`; Autor (package.json): `Toru Nagashima`
- **@eslint-community/eslint-utils@4.9.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2018 Toru Nagashima`; Autor (package.json): `Toru Nagashima`
- **@eslint-community/regexpp@4.12.4** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2018 Toru Nagashima`; Autor (package.json): `Toru Nagashima`
- **@eslint/config-array@0.21.2** (Apache-2.0, transitive-dev): Autor (package.json): `Nicholas C. Zakas`
- **@eslint/config-helpers@0.4.2** (Apache-2.0, transitive-dev): sin copyright ni autor explícito en package.json/LICENSE; titular a confirmar upstream
- **@eslint/core@0.17.0** (Apache-2.0, transitive-dev): Autor (package.json): `Nicholas C. Zakas`
- **@eslint/eslintrc@3.3.7** (MIT, transitive-dev): Copyright (LICENSE): `Copyright OpenJS Foundation and other contributors, <www.openjsf.org>`; Autor (package.json): `Nicholas C. Zakas`
- **@eslint/js@9.39.5** (MIT, transitive-dev): Copyright (LICENSE): `Copyright OpenJS Foundation and other contributors, <www.openjsf.org>`
- **@eslint/object-schema@2.1.7** (Apache-2.0, transitive-dev): Autor (package.json): `Nicholas C. Zakas`
- **@eslint/plugin-kit@0.4.1** (Apache-2.0, transitive-dev): Autor (package.json): `Nicholas C. Zakas`
- **@humanfs/core@0.19.2** (Apache-2.0, transitive-dev): Autor (package.json): `Nicholas C. Zakas`
- **@humanfs/node@0.16.8** (Apache-2.0, transitive-dev): Autor (package.json): `Nicholas C. Zakas`
- **@humanfs/types@0.15.0** (Apache-2.0, transitive-dev): Autor (package.json): `Nicholas C. Zakas`
- **@humanwhocodes/module-importer@1.0.1** (Apache-2.0, transitive-dev): Autor (package.json): `Nicholas C. Zaks`
- **@humanwhocodes/retry@0.4.3** (Apache-2.0, transitive-dev): Autor (package.json): `Nicholas C. Zaks`
- **@next/eslint-plugin-next@16.5.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2025 Vercel, Inc.`
- **@nolyfill/is-core-module@1.0.39** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2023 Sukka`
- **@prisma/config@7.10.1** (Apache-2.0, transitive-dev): Autor (package.json): `Alberto Schiabel <schiabel@prisma.io>`
- **@prisma/debug@7.2.0** (Apache-2.0, transitive-dev): Autor (package.json): `Tim Suchanek <suchanek@prisma.io>`
- **@prisma/dev@0.24.17** (ISC, transitive-dev): Autor (package.json): `Igal Klebanov <igalklebanov@gmail.com> (https://github.com/igalklebanov)`
- **@prisma/dmmf@7.10.1** (Apache-2.0, transitive-dev): sin copyright ni autor explícito en package.json/LICENSE; titular a confirmar upstream
- **@prisma/engines@7.10.1** (Apache-2.0, transitive-dev): Autor (package.json): `Tim Suchanek <suchanek@prisma.io>`
- **@prisma/engines-version@8.1.0-1.d1b3f377ca835d73fd50954a5e22128b9ebdd6b8** (Apache-2.0, transitive-dev): Autor (package.json): `Tim Suchanek <suchanek@prisma.io>`
- **@prisma/fetch-engine@7.10.1** (Apache-2.0, transitive-dev): Autor (package.json): `Tim Suchanek <suchanek@prisma.io>`
- **@prisma/generator@7.10.1** (Apache-2.0, transitive-dev): sin copyright ni autor explícito en package.json/LICENSE; titular a confirmar upstream
- **@prisma/generator-helper@7.10.1** (Apache-2.0, transitive-dev): Autor (package.json): `Tim Suchanek <suchanek@prisma.io>`
- **@prisma/get-platform@7.10.1** (Apache-2.0, transitive-dev): Autor (package.json): `Tim Suchanek <suchanek@prisma.io>`
- **@prisma/get-platform@7.2.0** (Apache-2.0, transitive-dev): Autor (package.json): `Tim Suchanek <suchanek@prisma.io>`
- **@prisma/query-plan-executor@7.2.0** (Apache-2.0, transitive-dev): sin copyright ni autor explícito en package.json/LICENSE; titular a confirmar upstream
- **@prisma/streams-local@0.1.11** (Apache-2.0, transitive-dev): sin copyright ni autor explícito en package.json/LICENSE; titular a confirmar upstream
- **@prisma/studio-core@0.33.0** (Apache-2.0, transitive-dev): sin copyright ni autor explícito en package.json/LICENSE; titular a confirmar upstream
- **@radix-ui/primitive@1.1.3** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-compose-refs@1.1.2** (MIT, transitive-dev): sin copyright ni autor explícito en package.json/LICENSE; titular a confirmar upstream
- **@radix-ui/react-primitive@2.1.3** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-slot@1.2.3** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-toggle@1.1.10** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-use-controllable-state@1.2.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-use-effect-event@0.0.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2022 WorkOS`
- **@radix-ui/react-use-layout-effect@1.1.1** (MIT, transitive-dev): sin copyright ni autor explícito en package.json/LICENSE; titular a confirmar upstream
- **@rtsao/scc@1.1.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2019 Ryan Tsao`
- **@tailwindcss/node@4.3.3** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Tailwind Labs, Inc.`
- **@tailwindcss/oxide@4.3.3** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Tailwind Labs, Inc.`
- **@tailwindcss/oxide-linux-x64-gnu@4.3.3** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Tailwind Labs, Inc.`
- **@types/d3-array@3.0.3** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **@types/d3-color@3.1.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **@types/d3-delaunay@6.0.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **@types/d3-format@3.0.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **@types/d3-geo@3.1.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **@types/d3-interpolate@3.0.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **@types/d3-scale@4.0.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **@types/d3-shape@3.1.7** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **@types/d3-time@3.0.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **@types/d3-time-format@2.1.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Microsoft Corporation. All rights reserved.`
- **@types/estree@1.0.11** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **@types/geojson@7946.0.16** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **@types/json-schema@7.0.15** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **@types/json5@0.0.29** (MIT, transitive-dev): Autor (package.json): `Jason Swearingen <https://jasonswearingen.github.io>`
- **@types/lodash@4.17.28** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Microsoft Corporation.`
- **@typescript-eslint/eslint-plugin@8.76.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2019 typescript-eslint and other contributors`
- **@typescript-eslint/parser@8.76.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2019 typescript-eslint and other contributors`
- **@typescript-eslint/project-service@8.76.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2025 typescript-eslint and other contributors`
- **@typescript-eslint/scope-manager@8.76.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2019 typescript-eslint and other contributors`
- **@typescript-eslint/tsconfig-utils@8.76.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2025 typescript-eslint and other contributors`
- **@typescript-eslint/type-utils@8.76.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2021 typescript-eslint and other contributors`
- **@typescript-eslint/types@8.76.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2019 typescript-eslint and other contributors`
- **@typescript-eslint/typescript-estree@8.76.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2019 typescript-eslint and other contributors`
- **@typescript-eslint/utils@8.76.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2019 typescript-eslint and other contributors`
- **@typescript-eslint/visitor-keys@8.76.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2019 typescript-eslint and other contributors`
- **@unrs/resolver-binding-linux-x64-gnu@1.13.0** (MIT, transitive-dev): sin copyright ni autor explícito en package.json/LICENSE; titular a confirmar upstream
- **@visx/curve@4.0.1-alpha.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2017-2018 Harrison Shoff`; Autor (package.json): `@hshoff`
- **@visx/event@4.0.1-alpha.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2017-2018 Harrison Shoff`; Autor (package.json): `@hshoff`
- **@visx/grid@4.0.1-alpha.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2017-2018 Harrison Shoff`; Autor (package.json): `@hshoff`
- **@visx/group@4.0.1-alpha.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2017-2018 Harrison Shoff`; Autor (package.json): `@hshoff`
- **@visx/point@4.0.1-alpha.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2017-2018 Harrison Shoff`; Autor (package.json): `@hshoff`
- **@visx/responsive@4.0.1-alpha.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2017-2018 Harrison Shoff`; Autor (package.json): `@hshoff`
- **@visx/scale@4.0.1-alpha.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2017-2018 Harrison Shoff`
- **@visx/shape@4.0.1-alpha.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2017-2018 Harrison Shoff`; Autor (package.json): `@hshoff`
- **@visx/vendor@4.0.0-alpha.0** (MIT and ISC, transitive-dev): Copyright (LICENSE): `Copyright (c) 2017-2018 Harrison Shoff`; Autor (package.json): `@williaster`
- **acorn@8.19.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (C) 2012-2022 by various contributors (see AUTHORS)`
- **acorn-jsx@5.3.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (C) 2012-2017 by Ingvar Stepanyan`
- **ajv@6.15.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2015-2017 Evgeny Poberezkin`; Autor (package.json): `Evgeny Poberezkin`
- **ansi-styles@4.3.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **argparse@2.0.1** (Python-2.0, transitive-dev): Copyright (LICENSE): `Copyright (c) 1991 - 1995, Stichting Mathematisch Centrum Amsterdam,`
- **aria-query@5.3.2** (Apache-2.0, transitive-dev): Copyright (LICENSE): `Copyright 2020 A11yance`; Autor (package.json): `Jesse Beach <splendidnoise@gmail.com>`
- **array-buffer-byte-length@1.0.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2023 Inspect JS`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **array-includes@3.2.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (C) 2015 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **array.prototype.findlast@1.2.5** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2021 ECMAScript Shims`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **array.prototype.findlastindex@1.2.6** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2021 ECMAScript Shims`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **array.prototype.flat@1.3.3** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2017 ECMAScript Shims`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **array.prototype.flatmap@1.3.3** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2017 ECMAScript Shims`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **array.prototype.tosorted@1.1.4** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2021 ECMAScript Shims`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **arraybuffer.prototype.slice@1.0.4** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2023 ECMAScript Shims`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **ast-types-flow@0.0.8** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2018 Kyle Davis`; Autor (package.json): `kyldvs`
- **async-function@1.0.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2016 EduardoRFS`; Autor (package.json): `Jordan Harbamd <ljharb@gmail.com>`
- **available-typed-arrays@1.0.7** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2020 Inspect JS`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **aws-ssl-profiles@1.1.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2024 Andrey Sidorov, Douglas Wilson, Weslley Araújo and contributors.`; Autor (package.json): `https://github.com/wellwelwel`
- **axe-core@4.14.1** (MPL-2.0, transitive-dev): sin copyright ni autor explícito en package.json/LICENSE; titular a confirmar upstream
- **axobject-query@4.1.0** (Apache-2.0, transitive-dev): Copyright (LICENSE): `Copyright 2020 A11yance`; Autor (package.json): `Jesse Beach <splendidnoise@gmail.com>`
- **balanced-match@1.0.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2013 Julian Gruber &lt;julian@juliangruber.com&gt;`; Autor (package.json): `Julian Gruber <mail@juliangruber.com>`
- **better-result@2.10.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2026 Dillon Mulroy`; Autor (package.json): `Dillon Mulroy <dillon.mulroy@gmail.com> (https://github.com/dmmulroy)`
- **brace-expansion@1.1.22** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2013 Julian Gruber <julian@juliangruber.com>`; Autor (package.json): `Julian Gruber <mail@juliangruber.com>`
- **c12@3.3.4** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Pooya Parsa <pooya@pi0.io>`
- **call-bind@1.0.9** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2020 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **call-bind-apply-helpers@1.0.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2024 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **call-bound@1.0.4** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2024 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **callsites@3.1.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **chalk@4.1.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`
- **chokidar@5.0.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2012 Paul Miller (https://paulmillr.com), Elan Shanker`; Autor (package.json): `Paul Miller (https://paulmillr.com)`
- **classnames@2.5.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2018 Jed Watson`; Autor (package.json): `Jed Watson`
- **color-convert@2.0.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2011-2016 Heather Arthur <fayearthur@gmail.com>`; Autor (package.json): `Heather Arthur <fayearthur@gmail.com>`
- **color-name@1.1.4** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2015 Dmitry Ivanov`; Autor (package.json): `DY <dfcreative@gmail.com>`
- **commander@15.1.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2011 TJ Holowaychuk <tj@vision-media.ca>`; Autor (package.json): `TJ Holowaychuk <tj@vision-media.ca>`
- **concat-map@0.0.1** (MIT, transitive-dev): Autor (package.json): `James Halliday <mail@substack.net>`
- **confbox@0.2.4** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Pooya Parsa <pooya@pi0.io>`
- **confbox@0.3.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Pooya Parsa <pooya@pi0.io>`
- **csstype@3.2.4** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2017-2018 Fredrik Nicol`; Autor (package.json): `Fredrik Nicol <fredrik.nicol@gmail.com>`
- **d3-array@3.2.1** (ISC, transitive-dev): Copyright (LICENSE): `Copyright 2010-2022 Mike Bostock`; Autor (package.json): `Mike Bostock`
- **d3-array@3.2.4** (ISC, transitive-dev): Copyright (LICENSE): `Copyright 2010-2023 Mike Bostock`; Autor (package.json): `Mike Bostock`
- **d3-color@3.1.0** (ISC, transitive-dev): Copyright (LICENSE): `Copyright 2010-2022 Mike Bostock`; Autor (package.json): `Mike Bostock`
- **d3-delaunay@6.0.2** (ISC, transitive-dev): Copyright (LICENSE): `Copyright 2018-2021 Observable, Inc.`; `Copyright 2021 Mapbox`; Autor (package.json): `Mike Bostock`
- **d3-format@3.1.0** (ISC, transitive-dev): Copyright (LICENSE): `Copyright 2010-2021 Mike Bostock`; Autor (package.json): `Mike Bostock`
- **d3-geo@3.1.0** (ISC, transitive-dev): Copyright (LICENSE): `Copyright 2010-2022 Mike Bostock`; `Copyright 2008-2012 Charles Karney`; Autor (package.json): `Mike Bostock`
- **d3-interpolate@3.0.1** (ISC, transitive-dev): Copyright (LICENSE): `Copyright 2010-2021 Mike Bostock`; Autor (package.json): `Mike Bostock`
- **d3-path@3.1.0** (ISC, transitive-dev): Copyright (LICENSE): `Copyright 2015-2022 Mike Bostock`; Autor (package.json): `Mike Bostock`
- **d3-scale@4.0.2** (ISC, transitive-dev): Copyright (LICENSE): `Copyright 2010-2021 Mike Bostock`; Autor (package.json): `Mike Bostock`
- **d3-shape@3.2.0** (ISC, transitive-dev): Copyright (LICENSE): `Copyright 2010-2022 Mike Bostock`; Autor (package.json): `Mike Bostock`
- **d3-time@3.1.0** (ISC, transitive-dev): Copyright (LICENSE): `Copyright 2010-2022 Mike Bostock`; Autor (package.json): `Mike Bostock`
- **d3-time-format@4.1.0** (ISC, transitive-dev): Copyright (LICENSE): `Copyright 2010-2021 Mike Bostock`; Autor (package.json): `Mike Bostock`
- **damerau-levenshtein@1.0.8** (BSD-2-Clause, transitive-dev): Copyright (LICENSE): `Copyright (c) 2018, Tadeusz Łazurski`; Autor (package.json): `The Spanish Inquisition`
- **data-view-buffer@1.0.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2023 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **data-view-byte-length@1.0.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2024 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **data-view-byte-offset@1.0.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2024 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **debug@3.2.7** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2014 TJ Holowaychuk <tj@vision-media.ca>`; Autor (package.json): `TJ Holowaychuk <tj@vision-media.ca>`
- **deep-is@0.1.4** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2012, 2013 Thorsten Lorenz <thlorenz@gmx.de>`; `Copyright (c) 2012 James Halliday <mail@substack.net>`; `Copyright (c) 2009 Thomas Robinson <280north.com>`; Autor (package.json): `Thorsten Lorenz <thlorenz@gmx.de>`
- **deepmerge-ts@8.0.2** (BSD-3-Clause, transitive-dev): Copyright (LICENSE): `Copyright (c) 2021, Rebecca Stevens`; Autor (package.json): `Rebecca Stevens <rebecca.stevens@outlook.co.nz>`
- **define-data-property@1.1.4** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2023 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **define-properties@1.2.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (C) 2015 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **delaunator@5.1.0** (ISC, transitive-dev): Copyright (LICENSE): `Copyright (c) 2026, Mapbox`; Autor (package.json): `Vladimir Agafonkin`
- **destr@2.0.5** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Pooya Parsa <pooya@pi0.io>`
- **doctrine@2.1.0** (Apache-2.0, transitive-dev): sin copyright ni autor explícito en package.json/LICENSE; titular a confirmar upstream
- **dunder-proto@1.0.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2024 ECMAScript Shims`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **effect@3.20.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2023 Effectful Technologies Inc`
- **elkjs@0.11.1** (EPL-2.0, transitive-dev): Autor (package.json): `Ulf Rüegg <uruurumail@gmail.com>`
- **emoji-regex@9.2.2** (MIT, transitive-dev): Autor (package.json): `Mathias Bynens`
- **empathic@2.0.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Luke Edwards <luke.edwards05@gmail.com> (lukeed.com)`; Autor (package.json): `Luke Edwards <luke.edwards05@gmail.com>`
- **enhanced-resolve@5.27.3** (MIT, transitive-dev): Copyright (LICENSE): `Copyright JS Foundation and other contributors`; Autor (package.json): `Tobias Koppers @sokra`
- **env-paths@3.0.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **es-abstract@1.24.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (C) 2015 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **es-abstract-get@1.0.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2026 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **es-define-property@1.0.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2024 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **es-errors@1.3.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2024 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **es-iterator-helpers@1.4.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2022 ECMAScript Shims`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **es-object-atoms@1.1.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2024 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **es-set-tostringtag@2.1.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2022 ECMAScript Shims`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **es-shim-unscopables@1.1.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2022 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **es-to-primitive@1.3.4** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2015 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **esbuild@0.28.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2020 Evan Wallace`
- **escape-string-regexp@4.0.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **eslint-import-resolver-node@0.3.10** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2015 Ben Mosher`; Autor (package.json): `Ben Mosher (me@benmosher.com)`
- **eslint-import-resolver-typescript@3.10.1** (ISC, transitive-dev): Copyright (LICENSE): `Copyright 2021 Alex Gorbatchev <alex.gorbatchev@gmail.com>`; Autor (package.json): `Alex Gorbatchev <alex.gorbatchev@gmail.com>`
- **eslint-module-utils@2.14.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2015 Ben Mosher`; Autor (package.json): `Ben Mosher <me@benmosher.com>`
- **eslint-plugin-import@2.32.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2015 Ben Mosher`; Autor (package.json): `Ben Mosher <me@benmosher.com>`
- **eslint-plugin-jsx-a11y@6.10.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2016 Ethan Cohen`; Autor (package.json): `Ethan Cohen`
- **eslint-plugin-react@7.37.5** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2014 Yannick Croissant`; Autor (package.json): `Yannick Croissant <yannick.croissant+npm@gmail.com>`
- **eslint-plugin-react-hooks@7.1.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Meta Platforms, Inc. and affiliates.`
- **eslint-scope@8.4.0** (BSD-2-Clause, transitive-dev): Copyright (LICENSE): `Copyright JS Foundation and other contributors, https://js.foundation`; `Copyright (C) 2012-2013 Yusuke Suzuki (twitter: @Constellation) and other contributors.`
- **eslint-visitor-keys@3.4.3** (Apache-2.0, transitive-dev): Copyright (LICENSE): `Copyright contributors`; Autor (package.json): `Toru Nagashima (https://github.com/mysticatea)`
- **eslint-visitor-keys@4.2.1** (Apache-2.0, transitive-dev): Copyright (LICENSE): `Copyright contributors`; Autor (package.json): `Toru Nagashima (https://github.com/mysticatea)`
- **eslint-visitor-keys@5.0.1** (Apache-2.0, transitive-dev): Copyright (LICENSE): `Copyright contributors`; Autor (package.json): `Toru Nagashima (https://github.com/mysticatea)`
- **espree@10.4.0** (BSD-2-Clause, transitive-dev): Copyright (LICENSE): `Copyright (c) Open JS Foundation`; Autor (package.json): `Nicholas C. Zakas <nicholas+npm@nczconsulting.com>`
- **esquery@1.7.0** (BSD-3-Clause, transitive-dev): Copyright (LICENSE): `Copyright (c) 2013, Joel Feenstra`; Autor (package.json): `Joel Feenstra <jrfeenst+esquery@gmail.com>`
- **esrecurse@4.3.0** (BSD-2-Clause, transitive-dev): sin copyright ni autor explícito en package.json/LICENSE; titular a confirmar upstream
- **estraverse@5.3.0** (BSD-2-Clause, transitive-dev): sin copyright ni autor explícito en package.json/LICENSE; titular a confirmar upstream
- **esutils@2.0.3** (BSD-2-Clause, transitive-dev): sin copyright ni autor explícito en package.json/LICENSE; titular a confirmar upstream
- **exsolve@1.3.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Pooya Parsa <pooya@pi0.io>`; `Copyright (c) 2021 Titus Wormer <mailto:tituswormer@gmail.com>`; `Copyright Node.js contributors. All rights reserved.`; `Copyright Joyent, Inc. and other Node contributors. All rights reserved.`
- **fast-check@3.23.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2017 Nicolas DUBIEN`; Autor (package.json): `Nicolas DUBIEN <github@dubien.org>`
- **fast-decode-uri-component@1.0.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2018 Tomas Della Vedova`; `Copyright (c) 2017 Justin Ridgewell`; `Copyright (c) 2008-2009 Bjoern Hoehrmann <bjoern@hoehrmann.de>`; Autor (package.json): `Tomas Della Vedova - @delvedor (http://delved.org)`
- **fast-glob@3.3.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Denis Malinochkin`; Autor (package.json): `Denis Malinochkin`
- **fast-json-stable-stringify@2.1.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2017 Evgeny Poberezkin`; `Copyright (c) 2013 James Halliday`; Autor (package.json): `James Halliday <mail@substack.net>`
- **fast-levenshtein@2.0.6** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2013 [Ramesh Nair](http://www.hiddentao.com/)`; Autor (package.json): `Ramesh Nair <ram@hiddentao.com> (http://www.hiddentao.com/)`
- **fast-querystring@1.1.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2022 Yagiz Nizipli`; Autor (package.json): `Yagiz Nizipli <yagiz@nizipli.com>`
- **file-entry-cache@8.0.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Roy Riojas & Jared Wray`; Autor (package.json): `Jared Wray`
- **find-my-way@9.7.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2017-2019 Tomas Della Vedova`; Autor (package.json): `Tomas Della Vedova - @delvedor (http://delved.org)`
- **find-up@5.0.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **flat-cache@4.0.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Roy Riojas and Jared Wray`; Autor (package.json): `Jared Wray`
- **flatted@3.6.1** (ISC, transitive-dev): Copyright (LICENSE): `Copyright (c) 2018-2020, Andrea Giammarchi, @WebReflection`; Autor (package.json): `Andrea Giammarchi`
- **for-each@0.3.5** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2012 Raynos.`; Autor (package.json): `Raynos <raynos2@gmail.com>`
- **foreground-child@3.3.1** (ISC, transitive-dev): Copyright (LICENSE): `Copyright (c) 2015-2023 Isaac Z. Schlueter and Contributors`; Autor (package.json): `Isaac Z. Schlueter <i@izs.me> (http://blog.izs.me/)`
- **function-bind@1.1.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2013 Raynos.`; Autor (package.json): `Raynos <raynos2@gmail.com>`
- **function.prototype.name@1.2.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2016 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **functions-have-names@1.2.3** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2019 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **generate-function@2.3.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2014 Mathias Buus`; Autor (package.json): `Mathias Buus`
- **generator-function@2.0.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2015 Tiancheng “Timothy” Gu`; Autor (package.json): `Jordan Harbamd <ljharb@gmail.com>`
- **get-intrinsic@1.3.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2020 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **get-port-please@3.2.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Pooya Parsa <pooya@pi0.io>`
- **get-proto@1.0.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2025 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **get-symbol-description@1.1.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2021 Inspect JS`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **get-tsconfig@4.14.7** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Hiroki Osame <hiroki.osame@gmail.com>`; Autor (package.json): `Hiroki Osame <hiroki.osame@gmail.com>`
- **giget@3.3.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Pooya Parsa <pooya@pi0.io>`; `Copyright (c) Isaac Z. Schlueter and Contributors`; `Copyright (c) 2017-2023 npm, Inc., Isaac Z. Schlueter, and Contributors`; `Copyright (c) 2017-2023 Isaac Z. Schlueter and Contributors`; `Copyright (c) 2017-2023 Node.js contributors. All rights reserved.`; `Copyright (c) 2017-2023 Joyent, Inc. and other Node contributors. All rights reserved.`; `Copyright (c) 2011-2023 James Halliday (mail@substack.net) and Isaac Z. Schlueter (i@izs.me)`
- **glob-parent@6.0.2** (ISC, transitive-dev): Copyright (LICENSE): `Copyright (c) 2015, 2019 Elan Shanker, 2021 Blaine Bublitz <blaine.bublitz@gmail.com>, Eric Schoffstall <yo@contra.io> and other contributors`; Autor (package.json): `Gulp Team <team@gulpjs.com> (https://gulpjs.com/)`
- **globals@14.0.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **globals@16.4.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **globalthis@1.0.4** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2016 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **gopd@1.2.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2022 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **grammex@3.1.13** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2023-present Fabio Spampinato`
- **graphmatch@1.1.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2025-present Fabio Spampinato`
- **has-bigints@1.1.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2019 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **has-flag@4.0.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **has-property-descriptors@1.0.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2022 Inspect JS`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **has-proto@1.2.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2022 Inspect JS`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **has-symbols@1.1.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2016 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **has-tostringtag@1.0.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2021 Inspect JS`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **hasown@2.0.4** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Jordan Harband and contributors`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **hermes-estree@0.25.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Meta Platforms, Inc. and affiliates.`
- **hermes-parser@0.25.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Meta Platforms, Inc. and affiliates.`
- **iconv-lite@0.7.3** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2011 Alexander Shtuchkin`; Autor (package.json): `Alexander Shtuchkin <ashtuchkin@gmail.com>`
- **ignore@7.0.18** (MIT, transitive-dev): Autor (package.json): `kael`
- **import-fresh@3.3.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **imurmurhash@0.1.4** (MIT, transitive-dev): Autor (package.json): `Jens Taylor <jensyt@gmail.com>`
- **internal-slot@1.1.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2019 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **is-array-buffer@3.0.5** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2015 Chen Gengyuan, Inspect JS`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **is-async-function@2.1.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2021 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **is-bigint@1.1.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2018 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **is-boolean-object@1.2.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2015 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **is-bun-module@2.0.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2024 SunsetTechuila`; Autor (package.json): `SunsetTechuila <techuila.sunset@gmail.com>`
- **is-callable@1.2.7** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2015 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **is-core-module@2.19.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2014 Dave Justice`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **is-data-view@1.0.3** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2024 Inspect JS`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **is-date-object@1.1.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2015 Jordan Harband`; Autor (package.json): `Jordan Harband`
- **is-document.all@1.0.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2026 Inspect JS`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **is-finalizationregistry@1.1.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2020 Inspect JS`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **is-generator-function@1.1.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2014 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **is-map@2.0.3** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2019 Inspect JS`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **is-negative-zero@2.0.3** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2014 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **is-number-object@1.1.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2015 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **is-property@1.0.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2013 Mikola Lysenko`; Autor (package.json): `Mikola Lysenko`
- **is-regex@1.2.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2014 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **is-set@2.0.3** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2019 Inspect JS`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **is-shared-array-buffer@1.0.4** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2021 Inspect JS`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **is-string@1.1.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2015 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **is-symbol@1.1.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2015 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **is-typed-array@1.1.15** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2015 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **is-weakmap@2.0.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2019 Inspect JS`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **is-weakref@1.1.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2020 Inspect JS`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **is-weakset@2.0.4** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2019 Inspect JS`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **isarray@2.0.5** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2013 Julian Gruber <julian@juliangruber.com>`; Autor (package.json): `Julian Gruber <mail@juliangruber.com>`
- **iterator.prototype@1.1.5** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2022 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **jiti@2.7.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Pooya Parsa <pooya@pi0.io>`
- **js-yaml@4.3.3** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (C) 2011-2015 by Vitaly Puzrin`; Autor (package.json): `Vladimir Zapparov <dervus.grim@gmail.com>`
- **json-buffer@3.0.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2013 Dominic Tarr`; Autor (package.json): `Dominic Tarr <dominic.tarr@gmail.com> (http://dominictarr.com)`
- **json-schema-traverse@0.4.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2017 Evgeny Poberezkin`; Autor (package.json): `Evgeny Poberezkin`
- **json-stable-stringify-without-jsonify@1.0.1** (MIT, transitive-dev): Autor (package.json): `James Halliday <mail@substack.net>`
- **json5@1.0.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2012-2018 Aseem Kishore, and [others].`; Autor (package.json): `Aseem Kishore <aseem.kishore@gmail.com>`
- **jsx-ast-utils@3.3.5** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2016 Ethan Cohen`; Autor (package.json): `Ethan Cohen`
- **keyv@4.5.4** (MIT, transitive-dev): Autor (package.json): `Jared Wray <me@jaredwray.com> (http://jaredwray.com)`
- **language-subtag-registry@0.3.23** (CC0-1.0, transitive-dev): sin copyright ni autor explícito en package.json/LICENSE; titular a confirmar upstream
- **language-tags@1.0.9** (MIT, transitive-dev): Autor (package.json): `Matthew Caruana Galizia <mattcg@gmail.com>`
- **levn@0.4.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) George Zahariev`; Autor (package.json): `George Zahariev <z@georgezahariev.com>`
- **lightningcss@1.32.0** (MPL-2.0, transitive-dev): sin copyright ni autor explícito en package.json/LICENSE; titular a confirmar upstream
- **lightningcss-linux-x64-gnu@1.32.0** (MPL-2.0, transitive-dev): sin copyright ni autor explícito en package.json/LICENSE; titular a confirmar upstream
- **locate-path@6.0.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **lodash@4.18.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright OpenJS Foundation and other contributors <https://openjsf.org/>`; Autor (package.json): `John-David Dalton <john.david.dalton@gmail.com>`
- **lodash.merge@4.6.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright OpenJS Foundation and other contributors <https://openjsf.org/>`; Autor (package.json): `John-David Dalton <john.david.dalton@gmail.com>`
- **long@5.3.2** (Apache-2.0, transitive-dev): Autor (package.json): `Daniel Wirtz <dcode@dcode.io>`
- **loose-envify@1.4.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2015 Andres Suarez <zertosh@gmail.com>`; Autor (package.json): `Andres Suarez <zertosh@gmail.com>`
- **lru.min@1.1.5** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2024-current Weslley Araújo (@wellwelwel)`; Autor (package.json): `https://github.com/wellwelwel`
- **magic-string@0.30.21** (MIT, transitive-dev): Copyright (LICENSE): `Copyright 2018 Rich Harris`; Autor (package.json): `Rich Harris`
- **math-intrinsics@1.1.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2024 ECMAScript Shims`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **minimatch@3.1.5** (ISC, transitive-dev): Copyright (LICENSE): `Copyright (c) Isaac Z. Schlueter and Contributors`; Autor (package.json): `Isaac Z. Schlueter <i@izs.me> (http://blog.izs.me)`
- **mysql2@3.27.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2016 Andrey Sidorov (sidorares@yandex.ru) and contributors`; Autor (package.json): `Andrey Sidorov <andrey.sidorov@gmail.com>`
- **napi-postinstall@0.3.8** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2021-present UnTS`; Autor (package.json): `JounQin <admin@1stg.me> (https://www.1stG.me)`
- **natural-compare@1.4.0** (MIT, transitive-dev): Autor (package.json): `Lauri Rooden (https://github.com/litejs/natural-compare-lite)`
- **node-exports-info@1.6.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2022 Inspect JS`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **object-assign@4.1.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **object-inspect@1.14.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2013 James Halliday`; Autor (package.json): `James Halliday <mail@substack.net>`
- **object-keys@1.1.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (C) 2013 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **object.assign@4.1.7** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2014 Jordan Harband`; Autor (package.json): `Jordan Harband`
- **object.entries@1.1.9** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2015 Jordan Harband`; Autor (package.json): `Jordan Harband`
- **object.fromentries@2.0.8** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2018 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **object.groupby@1.0.3** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2023 ECMAScript Shims`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **object.values@1.2.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2015 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **ohash@2.0.12** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Pooya Parsa <pooya@pi0.io>`
- **optionator@0.9.4** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) George Zahariev`; Autor (package.json): `George Zahariev <z@georgezahariev.com>`
- **own-keys@1.0.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2024 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **p-limit@3.1.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **p-locate@5.0.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **parent-module@1.0.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **path-exists@4.0.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **path-parse@1.0.7** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2015 Javier Blanco`; Autor (package.json): `Javier Blanco <http://jbgutierrez.info>`
- **pathe@2.0.3** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Pooya Parsa <pooya@pi0.io> - Daniel Roe <daniel@roe.dev>`; `Copyright Joyent, Inc. and other Node contributors.`; `Copyright (c) 2023-present Fabio Spampinato`
- **perfect-debounce@2.1.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Pooya Parsa <pooya@pi0.io>`
- **pkg-types@2.4.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Pooya Parsa <pooya@pi0.io> - Daniel Roe <daniel@roe.dev>`; `Copyright Joyent, Inc. and other Node contributors.`
- **playwright@1.66.0** (Apache-2.0, transitive-dev): Autor (package.json): `Microsoft Corporation`
- **playwright-core@1.66.0** (Apache-2.0, transitive-dev): Autor (package.json): `Microsoft Corporation`
- **possible-typed-array-names@1.1.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2024 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **postgres@3.4.7** (Unlicense, transitive-dev): Autor (package.json): `Rasmus Porsager <rasmus@porsager.com> (https://www.porsager.com)`
- **prelude-ls@1.2.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) George Zahariev`; Autor (package.json): `George Zahariev <z@georgezahariev.com>`
- **prop-types@15.8.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2013-present, Facebook, Inc.`
- **proper-lockfile@4.1.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2018 Made With MOXY Lda <hello@moxy.studio>`; Autor (package.json): `André Cruz <andre@moxy.studio>`
- **punycode@2.3.1** (MIT, transitive-dev): Autor (package.json): `Mathias Bynens`
- **pure-rand@6.1.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2018 Nicolas DUBIEN`; Autor (package.json): `Nicolas DUBIEN <github@dubien.org>`
- **rc9@3.1.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Pooya Parsa <pooya@pi0.io>`; `Copyright (c) 2014, Hugh Kennedy`
- **react-is@16.13.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Facebook, Inc. and its affiliates.`
- **readdirp@5.1.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2012-2019 Thorsten Lorenz, Paul Miller (https://paulmillr.com)`; Autor (package.json): `Thorsten Lorenz <thlorenz@gmx.de> (thlorenz.com)`
- **reflect.getprototypeof@1.0.10** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2021 ECMAScript Shims`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **regexp.prototype.flags@1.5.4** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (C) 2014 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **remeda@2.33.4** (MIT, transitive-dev): Autor (package.json): `Łukasz Sentkiewicz`
- **resolve@2.0.0-next.7** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2012 James Halliday`; Autor (package.json): `James Halliday <mail@substack.net>`
- **resolve-from@4.0.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **resolve-pkg-maps@1.0.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Hiroki Osame <hiroki.osame@gmail.com>`; Autor (package.json): `Hiroki Osame <hiroki.osame@gmail.com>`
- **ret@0.5.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (C) 2011 by fent`; Autor (package.json): `fent <fentbox@gmail.com> (https://github.com/fent)`
- **retry@0.12.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2011:`; Autor (package.json): `Tim Koschützki <tim@debuggable.com> (http://debuggable.com/)`
- **robust-predicates@3.0.3** (Unlicense, transitive-dev): Autor (package.json): `Vladimir Agafonkin`
- **safe-array-concat@1.1.4** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2023 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **safe-push-apply@1.0.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2024 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **safe-regex-test@1.1.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2022 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **safe-regex2@5.1.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2019-present The Fastify team <https://github.com/fastify/fastify#team>`; Autor (package.json): `James Halliday <mail@substack.net>`
- **safer-buffer@2.1.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2018 Nikita Skovoroda <chalkerx@gmail.com>`; Autor (package.json): `Nikita Skovoroda <chalkerx@gmail.com>`
- **set-function-length@1.2.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Jordan Harband and contributors`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **set-function-name@2.0.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Jordan Harband and contributors`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **set-proto@1.0.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2024 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **side-channel@1.1.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2019 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **side-channel-list@1.0.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2024 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **side-channel-map@1.0.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2024 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **side-channel-weakmap@1.0.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2019 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **sql-escaper@1.10.5** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2026 Weslley Araújo, Andrey Sidorov, Douglas Wilson, and contributors.`; Autor (package.json): `https://github.com/mysqljs`
- **stable-hash@0.0.5** (MIT, transitive-dev): Autor (package.json): `Shu Ding`
- **std-env@3.10.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Pooya Parsa <pooya@pi0.io>`
- **stop-iteration-iterator@1.1.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2023 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **string.prototype.includes@2.0.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright Mathias Bynens <https://mathiasbynens.be/>`; Autor (package.json): `Mathias Bynens`
- **string.prototype.matchall@4.1.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2015 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **string.prototype.repeat@1.0.0** (MIT, transitive-dev): Autor (package.json): `Mathias Bynens`
- **string.prototype.trim@1.2.11** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2015 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **string.prototype.trimend@1.0.10** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2017 Khaled Al-Ansari`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **string.prototype.trimstart@1.0.8** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2017 Khaled Al-Ansari`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **strip-json-comments@3.1.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **supports-color@7.2.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **supports-preserve-symlinks-flag@1.0.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2022 Inspect JS`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **tapable@2.3.6** (MIT, transitive-dev): Copyright (LICENSE): `Copyright JS Foundation and other contributors`; Autor (package.json): `Tobias Koppers @sokra`
- **ts-api-utils@2.5.0** (MIT, transitive-dev): Autor (package.json): `JoshuaKGoldberg <npm@joshuakgoldberg.com>`
- **tsconfig-paths@3.15.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2016 Jonas Kello`; Autor (package.json): `Jonas Kello`
- **type-check@0.4.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) George Zahariev`; Autor (package.json): `George Zahariev <z@georgezahariev.com>`
- **typed-array-buffer@1.0.3** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2023 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **typed-array-byte-length@1.0.3** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2020 Inspect JS`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **typed-array-byte-offset@1.0.5** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2020 Inspect JS`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **typed-array-length@1.0.8** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2020 Inspect JS`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **typescript-eslint@8.76.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2019 typescript-eslint and other contributors`
- **unbox-primitive@1.1.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2019 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **unrs-resolver@1.13.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2025-present UnRS & Contributors`; `Copyright (c) 2024 VoidZero Inc. & Contributors`; `Copyright (c) 2023 Boshen`
- **uri-js@4.4.1** (BSD-2-Clause, transitive-dev): Copyright (LICENSE): `Copyright 2011 Gary Court. All rights reserved.`; Autor (package.json): `Gary Court <gary.court@gmail.com>`
- **valibot@1.4.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Fabian Hiller`; Autor (package.json): `Fabian Hiller`
- **which-boxed-primitive@1.1.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2019 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **which-builtin-type@1.2.1** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2020 ECMAScript Shims`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **which-collection@1.0.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2019 Inspect JS`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **which-typed-array@1.1.24** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2015 Jordan Harband`; Autor (package.json): `Jordan Harband <ljharb@gmail.com>`
- **word-wrap@1.2.5** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2014-2016, Jon Schlinkert`; Autor (package.json): `Jon Schlinkert (https://github.com/jonschlinkert)`
- **yocto-queue@0.1.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`; Autor (package.json): `Sindre Sorhus <sindresorhus@gmail.com>`
- **zeptomatch@2.1.0** (MIT, transitive-dev): Copyright (LICENSE): `Copyright (c) 2023-present Fabio Spampinato`
- **zod-validation-error@4.0.2** (MIT, transitive-dev): Copyright (LICENSE): `Copyright 2022 Causaly, Inc <front-end@causaly.com>`; Autor (package.json): `Dimitrios C. Michalakos <dimitris@jmike.gr>`

## Textos completos de licencias principales

Los textos siguientes se incluyen íntegros y proceden de SPDX license-list-data (`https://github.com/spdx/license-list-data`), copiados en `licenses/`. Los avisos de copyright concretos por paquete figuran en la sección anterior.

### MIT

Archivo: [`licenses/MIT.txt`](licenses/MIT.txt). El texto estándar contiene marcadores `<year> <copyright holders>`; los titulares concretos de cada paquete se listan en los avisos por paquete.

```text
MIT License

Copyright (c) <year> <copyright holders>

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
associated documentation files (the "Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the
following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial
portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT
LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO
EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE
USE OR OTHER DEALINGS IN THE SOFTWARE.
```

### ISC

Archivo: [`licenses/ISC.txt`](licenses/ISC.txt).

```text
ISC License

Copyright <year> <owner>

Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
```

### Apache License 2.0

Archivo: [`licenses/Apache-2.0.txt`](licenses/Apache-2.0.txt). Aplicable a Prisma (`@prisma/client`, `@prisma/adapter-pg`, `prisma`) y resto de paquetes Apache-2.0; conservar avisos/NOTICE por paquete si existen.

```text
Apache License
Version 2.0, January 2004
http://www.apache.org/licenses/

TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

1. Definitions.

"License" shall mean the terms and conditions for use, reproduction, and distribution as defined by Sections 1 through 9 of this document.

"Licensor" shall mean the copyright owner or entity authorized by the copyright owner that is granting the License.

"Legal Entity" shall mean the union of the acting entity and all other entities that control, are controlled by, or are under common control with that entity. For the purposes of this definition, "control" means (i) the power, direct or indirect, to cause the direction or management of such entity, whether by contract or otherwise, or (ii) ownership of fifty percent (50%) or more of the outstanding shares, or (iii) beneficial ownership of such entity.

"You" (or "Your") shall mean an individual or Legal Entity exercising permissions granted by this License.

"Source" form shall mean the preferred form for making modifications, including but not limited to software source code, documentation source, and configuration files.

"Object" form shall mean any form resulting from mechanical transformation or translation of a Source form, including but not limited to compiled object code, generated documentation, and conversions to other media types.

"Work" shall mean the work of authorship, whether in Source or Object form, made available under the License, as indicated by a copyright notice that is included in or attached to the work (an example is provided in the Appendix below).

"Derivative Works" shall mean any work, whether in Source or Object form, that is based on (or derived from) the Work and for which the editorial revisions, annotations, elaborations, or other modifications represent, as a whole, an original work of authorship. For the purposes of this License, Derivative Works shall not include works that remain separable from, or merely link (or bind by name) to the interfaces of, the Work and Derivative Works thereof.

"Contribution" shall mean any work of authorship, including the original version of the Work and any modifications or additions to that Work or Derivative Works thereof, that is intentionally submitted to Licensor for inclusion in the Work by the copyright owner or by an individual or Legal Entity authorized to submit on behalf of the copyright owner. For the purposes of this definition, "submitted" means any form of electronic, verbal, or written communication sent to the Licensor or its representatives, including but not limited to communication on electronic mailing lists, source code control systems, and issue tracking systems that are managed by, or on behalf of, the Licensor for the purpose of discussing and improving the Work, but excluding communication that is conspicuously marked or otherwise designated in writing by the copyright owner as "Not a Contribution."

"Contributor" shall mean Licensor and any individual or Legal Entity on behalf of whom a Contribution has been received by Licensor and subsequently incorporated within the Work.

2. Grant of Copyright License. Subject to the terms and conditions of this License, each Contributor hereby grants to You a perpetual, worldwide, non-exclusive, no-charge, royalty-free, irrevocable copyright license to reproduce, prepare Derivative Works of, publicly display, publicly perform, sublicense, and distribute the Work and such Derivative Works in Source or Object form.

3. Grant of Patent License. Subject to the terms and conditions of this License, each Contributor hereby grants to You a perpetual, worldwide, non-exclusive, no-charge, royalty-free, irrevocable (except as stated in this section) patent license to make, have made, use, offer to sell, sell, import, and otherwise transfer the Work, where such license applies only to those patent claims licensable by such Contributor that are necessarily infringed by their Contribution(s) alone or by combination of their Contribution(s) with the Work to which such Contribution(s) was submitted. If You institute patent litigation against any entity (including a cross-claim or counterclaim in a lawsuit) alleging that the Work or a Contribution incorporated within the Work constitutes direct or contributory patent infringement, then any patent licenses granted to You under this License for that Work shall terminate as of the date such litigation is filed.

4. Redistribution. You may reproduce and distribute copies of the Work or Derivative Works thereof in any medium, with or without modifications, and in Source or Object form, provided that You meet the following conditions:

     (a) You must give any other recipients of the Work or Derivative Works a copy of this License; and

     (b) You must cause any modified files to carry prominent notices stating that You changed the files; and

     (c) You must retain, in the Source form of any Derivative Works that You distribute, all copyright, patent, trademark, and attribution notices from the Source form of the Work, excluding those notices that do not pertain to any part of the Derivative Works; and

     (d) If the Work includes a "NOTICE" text file as part of its distribution, then any Derivative Works that You distribute must include a readable copy of the attribution notices contained within such NOTICE file, excluding those notices that do not pertain to any part of the Derivative Works, in at least one of the following places: within a NOTICE text file distributed as part of the Derivative Works; within the Source form or documentation, if provided along with the Derivative Works; or, within a display generated by the Derivative Works, if and wherever such third-party notices normally appear. The contents of the NOTICE file are for informational purposes only and do not modify the License. You may add Your own attribution notices within Derivative Works that You distribute, alongside or as an addendum to the NOTICE text from the Work, provided that such additional attribution notices cannot be construed as modifying the License.

     You may add Your own copyright statement to Your modifications and may provide additional or different license terms and conditions for use, reproduction, or distribution of Your modifications, or for any such Derivative Works as a whole, provided Your use, reproduction, and distribution of the Work otherwise complies with the conditions stated in this License.

5. Submission of Contributions. Unless You explicitly state otherwise, any Contribution intentionally submitted for inclusion in the Work by You to the Licensor shall be under the terms and conditions of this License, without any additional terms or conditions. Notwithstanding the above, nothing herein shall supersede or modify the terms of any separate license agreement you may have executed with Licensor regarding such Contributions.

6. Trademarks. This License does not grant permission to use the trade names, trademarks, service marks, or product names of the Licensor, except as required for reasonable and customary use in describing the origin of the Work and reproducing the content of the NOTICE file.

7. Disclaimer of Warranty. Unless required by applicable law or agreed to in writing, Licensor provides the Work (and each Contributor provides its Contributions) on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied, including, without limitation, any warranties or conditions of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A PARTICULAR PURPOSE. You are solely responsible for determining the appropriateness of using or redistributing the Work and assume any risks associated with Your exercise of permissions under this License.

8. Limitation of Liability. In no event and under no legal theory, whether in tort (including negligence), contract, or otherwise, unless required by applicable law (such as deliberate and grossly negligent acts) or agreed to in writing, shall any Contributor be liable to You for damages, including any direct, indirect, special, incidental, or consequential damages of any character arising as a result of this License or out of the use or inability to use the Work (including but not limited to damages for loss of goodwill, work stoppage, computer failure or malfunction, or any and all other commercial damages or losses), even if such Contributor has been advised of the possibility of such damages.

9. Accepting Warranty or Additional Liability. While redistributing the Work or Derivative Works thereof, You may choose to offer, and charge a fee for, acceptance of support, warranty, indemnity, or other liability obligations and/or rights consistent with this License. However, in accepting such obligations, You may act only on Your own behalf and on Your sole responsibility, not on behalf of any other Contributor, and only if You agree to indemnify, defend, and hold each Contributor harmless for any liability incurred by, or claims asserted against, such Contributor by reason of your accepting any such warranty or additional liability.

END OF TERMS AND CONDITIONS

APPENDIX: How to apply the Apache License to your work.

To apply the Apache License to your work, attach the following boilerplate notice, with the fields enclosed by brackets "[]" replaced with your own identifying information. (Don't include the brackets!)  The text should be enclosed in the appropriate comment syntax for the file format. We also recommend that a file or class name and description of purpose be included on the same "printed page" as the copyright notice for easier identification within third-party archives.

Copyright [yyyy] [name of copyright owner]

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
```

### SIL Open Font License 1.1 (OFL-1.1)

Archivos: [`licenses/OFL-1.1.txt`](licenses/OFL-1.1.txt) y avisos de las 12 familias en [`licenses/FONT-NOTICES.md`](licenses/FONT-NOTICES.md).

```text
SIL OPEN FONT LICENSE

Version 1.1 - 26 February 2007

PREAMBLE

The goals of the Open Font License (OFL) are to stimulate worldwide development of collaborative font projects, to support the font creation efforts of academic and linguistic communities, and to provide a free and open framework in which fonts may be shared and improved in partnership with others.

The OFL allows the licensed fonts to be used, studied, modified and redistributed freely as long as they are not sold by themselves. The fonts, including any derivative works, can be bundled, embedded, redistributed and/or sold with any software provided that any reserved names are not used by derivative works. The fonts and derivatives, however, cannot be released under any other type of license. The requirement for fonts to remain under this license does not apply to any document created using the fonts or their derivatives.

DEFINITIONS

"Font Software" refers to the set of files released by the Copyright Holder(s) under this license and clearly marked as such. This may include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the copyright statement(s).

"Original Version" refers to the collection of Font Software components as distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting, or substituting — in part or in whole — any of the components of the Original Version, by changing formats or by porting the Font Software to a new environment.

"Author" refers to any designer, engineer, programmer, technical writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS

Permission is hereby granted, free of charge, to any person obtaining a copy of the Font Software, to use, study, copy, merge, embed, modify, redistribute, and sell modified and unmodified copies of the Font Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components, in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled, redistributed and/or sold with any software, provided that each copy contains the above copyright notice and this license. These can be included either as stand-alone text files, human-readable headers or in the appropriate machine-readable metadata fields within text or binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font Name(s) unless explicit written permission is granted by the corresponding Copyright Holder. This restriction only applies to the primary font name as presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font Software shall not be used to promote, endorse or advertise any Modified Version, except to acknowledge the contribution(s) of the Copyright Holder(s) and the Author(s) or with their explicit written permission.

5) The Font Software, modified or unmodified, in part or in whole, must be distributed entirely under this license, and must not be distributed under any other license. The requirement for fonts to remain under this license does not apply to any document created using the Font Software.

TERMINATION

This license becomes null and void if any of the above conditions are not met.

DISCLAIMER

THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM OTHER DEALINGS IN THE FONT SOFTWARE.
```

## Licencias en revisión (aviso y URL)

| Licencia | Paquetes | URL | Aviso / obligaciones |
|---|---|---|---|
| CC-BY-4.0 | caniuse-lite@1.0.30001834 (runtime) | https://creativecommons.org/licenses/by/4.0/ | Atribución obligatoria si se redistribuye el dataset: conservar autoría, licencia, enlace y cambios. `caniuse-lite` declara autor Ben Briggs en package.json. |
| EPL-2.0 | elkjs@0.11.1 (development) | https://www.eclipse.org/legal/epl-2.0/ | Copyleft débil. Revisar si se distribuye el paquete y conservar avisos; actualmente en herramientas de desarrollo. |
| LGPL-3.0-or-later | @img/sharp-libvips-linux-x64@1.3.5 (runtime) | https://www.gnu.org/licenses/lgpl-3.0.html | Copyleft débil. Si el binario se distribuye, conservar avisos y cumplir obligaciones de licencia (incluida la posibilidad de relink/código fuente según LGPL); confirmar alcance con revisión legal/DJ. |
| MPL-2.0 | @axe-core/playwright@4.14.1 (development), axe-core@4.14.1 (development), lightningcss@1.32.0 (development), lightningcss-linux-x64-gnu@1.32.0 (development) | https://www.mozilla.org/en-US/MPL/2.0/ | Copyleft por archivo. Conservar avisos y licencia de los archivos MPL; las modificaciones propias de esos archivos quedan bajo MPL. Actualmente en herramientas de desarrollo. |

Los textos completos de estas licencias **no se incrustan aquí**; consultar la URL indicada. Si el release final incluye esos paquetes en el artefacto distribuido, añadir sus textos y avisos íntegros antes de publicar (`BC-LIC-01`/`BC-REL-01`).

## Otras licencias permisivas presentes

| Licencia | Total | URL de referencia |
|---|---:|---|
| (MIT AND Zlib) | 1 | https://zlib.net/zlib_license.html |
| (MIT OR CC0-1.0) | 1 | https://opensource.org/license/mit |
| 0BSD | 2 | https://opensource.org/license/0bsd |
| Apache-2.0 AND MIT | 1 | https://www.apache.org/licenses/LICENSE-2.0 |
| BlueOak-1.0.0 | 4 | https://blueoakcouncil.org/license/1.0.0 |
| BSD-2-Clause | 12 | https://opensource.org/license/bsd-2-clause |
| BSD-3-Clause | 12 | https://opensource.org/license/bsd-3-clause |
| CC0-1.0 | 1 | https://creativecommons.org/publicdomain/zero/1.0/ |
| MIT and ISC | 1 | https://opensource.org/license/mit |
| MIT AND ISC AND BSD-3-Clause | 1 | https://opensource.org/license/mit |
| MIT-0 | 1 | https://opensource.org/license/mit-0 |
| Python-2.0 | 1 | https://www.python.org/psf/license/ |
| Unlicense | 2 | https://unlicense.org/ |

Los avisos de copyright por paquete están en la sección anterior. Los textos íntegros de estas licencias secundarias permanecen en los `LICENSE` de cada paquete en `node_modules`; si el release debe ser autocontenido para ellas, archivarlos junto a este documento antes de publicar.

## Textos y avisos pendientes

- [x] Textos completos MIT, ISC, Apache-2.0 y OFL-1.1 incluidos en este archivo y en `licenses/`.
- [x] Avisos de copyright/atribución por paquete incluidos cuando constan en `package.json` o `LICENSE`.
- [x] Avisos de las 12 familias de fuentes OFL en este archivo y en `licenses/FONT-NOTICES.md`.
- [ ] Validación legal/DJ de `THIRD_PARTY_NOTICES.md`, `licenses/` y avisos; `LICENSE`/EULA definitivo (`LICENSE-DRAFT.md` es borrador no vinculante).
- [ ] Revisión legal de LGPL `@img/sharp-libvips-linux-x64`, CC-BY `caniuse-lite` y MPL/EPL de desarrollo; añadir textos completos si se distribuyen.
- [ ] Archivar textos `LICENSE` íntegros por paquete si legal lo exige (actualmente textos principales + avisos de copyright; los originales están en `node_modules`).
- [ ] Textos completos de licencias permisivas secundarias (BSD-2/3, MIT-0, 0BSD, Unlicense, CC0, BlueOak, Python-2.0) si se exige autocontenido.
- [ ] Consolidar la sustitución de imágenes Norte Barbería y confirmar autoría/cesión de assets propios por Daljomar (si no se consolida, sustituir el stock Unsplash original).

