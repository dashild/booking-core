# Inventario de licencias de dependencias

> Generado automáticamente por `scripts/licenses-inventory.ts`. No editar a mano.
> Herramienta de apoyo técnico; no constituye dictamen legal. Estado `UNKNOWN/REVISAR` o materiales en `review`/`blocked` requieren revisión de Daljomar y asesoría legal.

- **Generado:** 2026-12-27T17:44:35+01:00
- **Comando:** `pnpm exec tsx scripts/licenses-inventory.ts`
- **Lockfile:** `pnpm-lock.yaml`
- **Paquetes inventariados:** 850 (467 runtime / 383 desarrollo)

## Resumen por estado

| Estado | Runtime | Desarrollo | Total |
|---|---:|---:|---:|
| permissive | 465 | 378 | 843 |
| review | 2 | 5 | 7 |
| blocked | 0 | 0 | 0 |
| unknown | 0 | 0 | 0 |

## Licencias detectadas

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

## Hallazgos que requieren revisión

| Estado | Paquete | Versión | Licencia | Ámbito | Motivo |
|---|---|---|---|---|---|
| review | @img/sharp-libvips-linux-x64 | 1.3.5 | LGPL-3.0-or-later | runtime (transitive-runtime) | Licencia con obligaciones de copyleft débil/atribución: revisar distribución y avisos |
| review | caniuse-lite | 1.0.30001834 | CC-BY-4.0 | runtime (transitive-runtime) | Licencia con obligaciones de copyleft débil/atribución: revisar distribución y avisos |
| review | @axe-core/playwright | 4.14.1 | MPL-2.0 | development (direct-dev) | Licencia con obligaciones de copyleft débil/atribución: revisar distribución y avisos |
| review | axe-core | 4.14.1 | MPL-2.0 | development (transitive-dev) | Licencia con obligaciones de copyleft débil/atribución: revisar distribución y avisos |
| review | elkjs | 0.11.1 | EPL-2.0 | development (transitive-dev) | Licencia con obligaciones de copyleft débil/atribución: revisar distribución y avisos |
| review | lightningcss | 1.32.0 | MPL-2.0 | development (transitive-dev) | Licencia con obligaciones de copyleft débil/atribución: revisar distribución y avisos |
| review | lightningcss-linux-x64-gnu | 1.32.0 | MPL-2.0 | development (transitive-dev) | Licencia con obligaciones de copyleft débil/atribución: revisar distribución y avisos |

### Criterio de clasificación y códigos de salida

- `permissive`: MIT, MIT-0, ISC, BSD-2/3, Apache-2.0, 0BSD, Unlicense, CC0, BlueOak, Python-2.0 y combinaciones `AND`/`OR` de esas licencias.
- `review`: copyleft débil o atribución obligatoria (LGPL, MPL, EPL, CC-BY) o expresión SPDX no clasificada.
- `blocked`: GPL, AGPL, SSPL, EUPL, OSL, CPAL, BSL/Commons Clause, `UNLICENSED`.
- `unknown`: licencia no declarada en `package.json` (`UNKNOWN/REVISAR`).
- Códigos de salida del script: `0` sin hallazgos; `1` hay elementos `review`; `2` hay elementos `blocked`/`unknown`.

## Dependencias directas de producción

| Paquete | Versión | Licencia | Estado | Autor / Repositorio |
|---|---|---|---|---|
| @better-auth/passkey | 1.7.32 | MIT | permissive | https://github.com/better-auth/better-auth |
| @dashild/admin | 0.1.0-alpha.28 | MIT | permissive | Daljomar Morillo — https://github.com/dashild/dashild |
| @dashild/core | 0.1.0-alpha.28 | MIT | permissive | Daljomar Morillo — https://github.com/dashild/dashild |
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

| Paquete | Versión | Licencia | Estado | Autor / Repositorio |
|---|---|---|---|---|
| @axe-core/playwright | 4.14.1 | MPL-2.0 | review | https://github.com/dequelabs/axe-core-npm |
| @dashild/cli | 0.1.0-alpha.28 | MIT | permissive | Daljomar Morillo — https://github.com/dashild/dashild |
| @dashild/prisma | 0.1.0-alpha.28 | MIT | permissive | Daljomar Morillo — https://github.com/dashild/dashild |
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

## Inventario completo: runtime

| Paquete | Versión | Licencia | Estado | Directo | Autor / Repositorio |
|---|---|---|---|---|---|
| @better-auth/passkey | 1.7.32 | MIT | permissive | sí | https://github.com/better-auth/better-auth |
| @dashild/admin | 0.1.0-alpha.28 | MIT | permissive | sí | Daljomar Morillo — https://github.com/dashild/dashild |
| @dashild/core | 0.1.0-alpha.28 | MIT | permissive | sí | Daljomar Morillo — https://github.com/dashild/dashild |
| @js-temporal/polyfill | 0.5.1 | ISC | permissive | sí | Philipp Dunkel <pip@pipobscure.com> — https://github.com/js-temporal/temporal-polyfill |
| @pdf-lib/fontkit | 1.1.1 | MIT | permissive | sí | Andrew Dillon <andrew.dillon.j@gmail.com> — git://github.com/Hopding/fontkit |
| @prisma/adapter-pg | 7.10.1 | Apache-2.0 | permissive | sí | Tom Houlé <houle@prisma.io> — https://github.com/prisma/orm |
| @prisma/client | 7.10.1 | Apache-2.0 | permissive | sí | Tim Suchanek <suchanek@prisma.io> — https://github.com/prisma/orm |
| better-auth | 1.7.32 | MIT | permissive | sí | https://github.com/better-auth/better-auth |
| calendarkit-pro | 2.0.0 | MIT | permissive | sí | CalendarKit Team — https://github.com/Zesor/calendarkit-pro |
| date-fns | 4.4.0 | MIT | permissive | sí | https://github.com/date-fns/date-fns |
| lucide-react | 1.93.0 | ISC | permissive | sí | Eric Fennis — https://github.com/lucide-icons/lucide |
| next | 16.5.2 | MIT | permissive | sí | vercel/next.js |
| next-intl | 4.17.5 | MIT | permissive | sí | Jan Amann <jan@amann.work> — https://github.com/amannn/next-intl |
| nodemailer | 11.2.0 | MIT-0 | permissive | sí | Andris Reinman — https://github.com/nodemailer/nodemailer |
| pdf-lib | 1.17.1 | MIT | permissive | sí | Andrew Dillon <andrew.dillon.j@gmail.com> — https://github.com/Hopding/pdf-lib |
| pg | 8.23.1 | MIT | permissive | sí | Brian Carlson <brian.m.carlson@gmail.com> — git://github.com/brianc/node-postgres |
| react | 19.3.1 | MIT | permissive | sí | https://github.com/react/react |
| react-dom | 19.3.1 | MIT | permissive | sí | https://github.com/react/react |
| shadcn | 4.24.1 | MIT | permissive | sí | shadcn — https://github.com/shadcn-ui/ui |
| sonner | 2.0.8 | MIT | permissive | sí | Emil Kowalski <e@emilkowal.ski> — https://github.com/emilkowalski/sonner |
| tw-animate-css | 1.5.0 | MIT | permissive | sí | Luca Bosin — Wombosvideo/tw-animate-css |
| zod | 4.6.7 | MIT | permissive | sí | Colin McDonnell <zod@colinhacks.com> — https://github.com/colinhacks/zod |
| @babel/code-frame | 7.29.20 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/compat-data | 7.29.17 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/core | 7.29.20 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/generator | 7.29.20 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-annotate-as-pure | 7.29.17 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-compilation-targets | 7.29.17 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-create-class-features-plugin | 7.29.20 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-globals | 7.29.17 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-member-expression-to-functions | 7.29.18 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-module-imports | 7.29.17 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-module-transforms | 7.29.20 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-optimise-call-expression | 7.29.17 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-plugin-utils | 7.29.17 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-replace-supers | 7.29.17 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-skip-transparent-expression-wrappers | 7.29.17 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-string-parser | 7.29.20 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-validator-identifier | 7.29.20 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-validator-option | 7.29.17 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helpers | 7.29.20 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/parser | 7.29.20 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/plugin-syntax-jsx | 7.29.17 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/plugin-syntax-typescript | 7.29.17 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/plugin-transform-modules-commonjs | 7.29.17 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/plugin-transform-typescript | 7.29.20 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/preset-typescript | 7.29.17 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/template | 7.29.17 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/traverse | 7.29.20 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/types | 7.29.20 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @better-auth/core | 1.7.32 | MIT | permissive | no | https://github.com/better-auth/better-auth |
| @better-auth/drizzle-adapter | 1.7.32 | MIT | permissive | no | https://github.com/better-auth/better-auth |
| @better-auth/kysely-adapter | 1.7.32 | MIT | permissive | no | https://github.com/better-auth/better-auth |
| @better-auth/memory-adapter | 1.7.32 | MIT | permissive | no | https://github.com/better-auth/better-auth |
| @better-auth/mongo-adapter | 1.7.32 | MIT | permissive | no | https://github.com/better-auth/better-auth |
| @better-auth/prisma-adapter | 1.7.32 | MIT | permissive | no | https://github.com/better-auth/better-auth |
| @better-auth/telemetry | 1.7.32 | MIT | permissive | no | https://github.com/better-auth/better-auth |
| @better-auth/utils | 0.5.3 | MIT | permissive | no | Bereket Engida — https://github.com/better-auth/utils |
| @better-fetch/fetch | 1.3.3 | MIT | permissive | no | https://github.com/better-auth/better-fetch |
| @dnd-kit/accessibility | 3.1.1 | MIT | permissive | no | Claudéric Demers — https://github.com/clauderic/dnd-kit |
| @dnd-kit/core | 6.3.1 | MIT | permissive | no | Claudéric Demers — https://github.com/clauderic/dnd-kit |
| @dnd-kit/utilities | 3.2.2 | MIT | permissive | no | Claudéric Demers — https://github.com/clauderic/dnd-kit |
| @dotenvx/dotenvx | 1.75.1 | BSD-3-Clause | permissive | no | @motdotla — https://github.com/dotenvx/dotenvx |
| @dotenvx/primitives | 0.8.0 | BSD-3-Clause | permissive | no | @motdotla — https://github.com/dotenvx/dotenvx |
| @eloqnt/config | 0.1.2 | MIT | permissive | no | https://github.com/amannn/next-intl |
| @eloqnt/extractor | 0.1.2 | MIT | permissive | no | https://github.com/amannn/next-intl |
| @eloqnt/format-json | 0.1.2 | MIT | permissive | no | https://github.com/amannn/next-intl |
| @eloqnt/format-po | 0.1.3 | MIT | permissive | no | https://github.com/amannn/next-intl |
| @eloqnt/icu-minify | 4.16.1 | MIT | permissive | no | Jan Amann <jan@amann.work> — https://github.com/amannn/next-intl |
| @eloqnt/messages | 0.1.0 | MIT | permissive | no | https://github.com/amannn/next-intl |
| @eloqnt/po-parser | 2.2.1 | MIT | permissive | no | https://github.com/amannn/next-intl |
| @eloqnt/swc-plugin-extractor | 4.15.3 | MIT | permissive | no | Jan Amann <jan@amann.work> — https://github.com/amannn/next-intl |
| @floating-ui/core | 1.8.0 | MIT | permissive | no | atomiks — https://github.com/floating-ui/floating-ui |
| @floating-ui/dom | 1.8.0 | MIT | permissive | no | atomiks — https://github.com/floating-ui/floating-ui |
| @floating-ui/react-dom | 2.1.9 | MIT | permissive | no | atomiks — https://github.com/floating-ui/floating-ui |
| @floating-ui/utils | 0.2.12 | MIT | permissive | no | atomiks — https://github.com/floating-ui/floating-ui |
| @formatjs/fast-memoize | 3.1.8 | MIT | permissive | no | Long Ho <holevietlong@gmail.com> — formatjs/formatjs |
| @formatjs/icu-messageformat-parser | 3.5.23 | MIT | permissive | no | https://github.com/formatjs/formatjs |
| @formatjs/icu-skeleton-parser | 2.1.13 | MIT | permissive | no | https://github.com/formatjs/formatjs |
| @formatjs/intl-localematcher | 0.10.4 | MIT | permissive | no | Long Ho <holevietlong@gmail.com> — formatjs/formatjs |
| @hexagon/base64 | 1.1.28 | MIT | permissive | no | Hexagon <github.com/hexagon> — https://github.com/hexagon/base64 |
| @hookform/resolvers | 7.0.21 | MIT | permissive | no | bluebill1049 <bluebill1049@hotmail.com> — https://github.com/react-hook-form/resolvers |
| @img/colour | 1.1.0 | MIT | permissive | no | https://github.com/lovell/colour |
| @img/sharp-libvips-linux-x64 | 1.3.5 | LGPL-3.0-or-later | review | no | Lovell Fuller <npm@lovell.info> — https://github.com/lovell/sharp-libvips |
| @img/sharp-linux-x64 | 0.35.6 | Apache-2.0 | permissive | no | Lovell Fuller <npm@lovell.info> — https://github.com/lovell/sharp |
| @isaacs/nonrecursive-glob-match | 1.1.0 | BlueOak-1.0.0 | permissive | no | — |
| @jridgewell/gen-mapping | 0.3.13 | MIT | permissive | no | Justin Ridgewell <justin@ridgewell.name> — https://github.com/jridgewell/sourcemaps |
| @jridgewell/remapping | 2.3.5 | MIT | permissive | no | Justin Ridgewell <justin@ridgewell.name> — https://github.com/jridgewell/sourcemaps |
| @jridgewell/resolve-uri | 3.1.3 | MIT | permissive | no | Justin Ridgewell <justin@ridgewell.name> — https://github.com/jridgewell/resolve-uri |
| @jridgewell/sourcemap-codec | 1.6.0 | MIT | permissive | no | Justin Ridgewell <justin@ridgewell.name> — https://github.com/jridgewell/sourcemaps |
| @jridgewell/trace-mapping | 0.3.31 | MIT | permissive | no | Justin Ridgewell <justin@ridgewell.name> — https://github.com/jridgewell/sourcemaps |
| @levischuck/tiny-cbor | 0.2.13 | MIT | permissive | no | https://github.com/LeviSchuck/tiny-cbor |
| @modelcontextprotocol/core | 2.5.0 | Apache-2.0 | permissive | no | Anthropic, PBC (https://anthropic.com) — https://github.com/modelcontextprotocol/typescript-sdk |
| @modelcontextprotocol/server | 2.5.0 | Apache-2.0 | permissive | no | Anthropic, PBC (https://anthropic.com) — https://github.com/modelcontextprotocol/typescript-sdk |
| @next/env | 16.5.2 | MIT | permissive | no | Next.js Team <support@vercel.com> — https://github.com/vercel/next.js |
| @next/safe-image-optimization | 0.0.5 | MIT | permissive | no | https://github.com/vercel-labs/next-safe-image-optimization |
| @next/safe-image-optimization-linux-x64-gnu | 0.0.5 | MIT | permissive | no | https://github.com/vercel-labs/next-safe-image-optimization |
| @next/swc-linux-x64-gnu | 16.5.2 | MIT | permissive | no | https://github.com/vercel/next.js |
| @noble/ciphers | 2.5.0 | MIT | permissive | no | Paul Miller (https://paulmillr.com) — https://github.com/paulmillr/noble-ciphers |
| @noble/hashes | 2.5.0 | MIT | permissive | no | Paul Miller (https://paulmillr.com) — https://github.com/paulmillr/noble-hashes |
| @nodelib/fs.scandir | 2.1.5 | MIT | permissive | no | https://github.com/nodelib/nodelib/tree/master/packages/fs/fs.scandir |
| @nodelib/fs.stat | 2.0.5 | MIT | permissive | no | https://github.com/nodelib/nodelib/tree/master/packages/fs/fs.stat |
| @nodelib/fs.walk | 1.2.8 | MIT | permissive | no | https://github.com/nodelib/nodelib/tree/master/packages/fs/fs.walk |
| @opentelemetry/api | 1.9.1 | Apache-2.0 | permissive | no | OpenTelemetry Authors — open-telemetry/opentelemetry-js |
| @parcel/watcher | 2.6.0 | MIT | permissive | no | https://github.com/parcel-bundler/watcher |
| @parcel/watcher-linux-x64-glibc | 2.6.0 | MIT | permissive | no | https://github.com/parcel-bundler/watcher |
| @pdf-lib/standard-fonts | 1.0.0 | MIT | permissive | no | Andrew Dillon <andrew.dillon.j@gmail.com> — https://github.com/Hopding/standard-fonts |
| @pdf-lib/upng | 1.0.1 | MIT | permissive | no | photopea (https://github.com/photopea) — https://github.com/Hopding/upng |
| @peculiar/asn1-android | 2.11.1 | MIT | permissive | no | PeculiarVentures, LLC — https://github.com/PeculiarVentures/asn1-schema |
| @peculiar/asn1-cms | 2.11.1 | MIT | permissive | no | PeculiarVentures, LLC — https://github.com/PeculiarVentures/asn1-schema |
| @peculiar/asn1-csr | 2.11.1 | MIT | permissive | no | PeculiarVentures, LLC — https://github.com/PeculiarVentures/asn1-schema |
| @peculiar/asn1-ecc | 2.11.1 | MIT | permissive | no | PeculiarVentures, LLC — https://github.com/PeculiarVentures/asn1-schema |
| @peculiar/asn1-pfx | 2.11.1 | MIT | permissive | no | PeculiarVentures, LLC — https://github.com/PeculiarVentures/asn1-schema |
| @peculiar/asn1-pkcs8 | 2.11.1 | MIT | permissive | no | PeculiarVentures, LLC — https://github.com/PeculiarVentures/asn1-schema |
| @peculiar/asn1-pkcs9 | 2.11.1 | MIT | permissive | no | PeculiarVentures, LLC — https://github.com/PeculiarVentures/asn1-schema |
| @peculiar/asn1-rsa | 2.11.1 | MIT | permissive | no | PeculiarVentures, LLC — https://github.com/PeculiarVentures/asn1-schema |
| @peculiar/asn1-schema | 2.11.1 | MIT | permissive | no | PeculiarVentures, LLC — https://github.com/PeculiarVentures/asn1-schema |
| @peculiar/asn1-x509 | 2.11.1 | MIT | permissive | no | PeculiarVentures, LLC — https://github.com/PeculiarVentures/asn1-schema |
| @peculiar/asn1-x509-attr | 2.11.1 | MIT | permissive | no | PeculiarVentures, LLC — https://github.com/PeculiarVentures/asn1-schema |
| @peculiar/utils | 2.0.3 | MIT | permissive | no | PeculiarVentures — https://github.com/PeculiarVentures/pvtsutils |
| @peculiar/x509 | 1.14.3 | MIT | permissive | no | Peculiar Ventures LLC — https://github.com/PeculiarVentures/x509 |
| @prisma/client-runtime-utils | 7.10.1 | Apache-2.0 | permissive | no | https://github.com/prisma/orm |
| @prisma/debug | 7.10.1 | Apache-2.0 | permissive | no | Tim Suchanek <suchanek@prisma.io> — https://github.com/prisma/orm |
| @prisma/driver-adapter-utils | 7.10.1 | Apache-2.0 | permissive | no | Alberto Schiabel <schiabel@prisma.io> — https://github.com/prisma/orm |
| @radix-ui/react-accessible-icon | 1.2.3 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-accordion | 1.3.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-alert-dialog | 1.2.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-arrow | 1.1.20 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-aspect-ratio | 1.2.3 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-avatar | 1.3.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-checkbox | 1.4.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-collapsible | 1.2.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-collection | 1.2.3 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-compose-refs | 1.1.7 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-context | 1.3.2 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-context-menu | 2.4.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-dialog | 1.3.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-direction | 1.2.2 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-dismissable-layer | 1.2.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-dropdown-menu | 2.2.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-focus-guards | 1.2.2 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-focus-scope | 1.3.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-form | 0.3.3 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-hover-card | 1.2.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-id | 1.1.6 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-label | 2.1.20 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-menu | 2.2.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-menubar | 1.2.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-navigation-menu | 1.4.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-one-time-password-field | 0.2.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-password-toggle-field | 0.2.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-popover | 1.3.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-popper | 1.4.3 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-portal | 1.2.3 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-presence | 1.1.13 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-primitive | 2.2.3 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-progress | 1.2.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-radio-group | 1.5.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-roving-focus | 1.2.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-scroll-area | 1.4.3 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-select | 2.4.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-separator | 1.2.3 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-slider | 1.6.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-slot | 1.5.3 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-switch | 1.4.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-tabs | 1.2.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-toast | 1.3.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-toggle | 1.2.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-toggle-group | 1.2.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-toolbar | 1.2.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-tooltip | 1.4.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-use-callback-ref | 1.1.7 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-use-controllable-state | 1.3.3 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-use-effect-event | 0.0.7 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-use-escape-keydown | 1.1.8 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-use-is-hydrated | 0.1.5 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-use-layout-effect | 1.1.6 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-use-previous | 1.1.6 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-use-size | 1.1.7 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-visually-hidden | 1.2.16 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/utils | 0.0.5 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @reduxjs/toolkit | 2.16.0 | MIT | permissive | no | Mark Erikson <mark@isquaredsoftware.com> — https://github.com/reduxjs/redux-toolkit |
| @schummar/icu-type-parser | 1.21.5 | MIT | permissive | no | Marco Schumacher <marco@schumacher.dev> — schummar/schummar-translate |
| @sec-ant/readable-stream | 0.4.1 | MIT | permissive | no | Ze-Zheng Wu — https://github.com/Sec-ant/readable-stream |
| @shadcn/registry | 0.3.1 | MIT | permissive | no | shadcn — https://github.com/shadcn-ui/ui |
| @simplewebauthn/browser | 13.3.0 | MIT | permissive | no | Matthew Miller <matthew@millerti.me> — https://github.com/MasterKale/SimpleWebAuthn |
| @simplewebauthn/server | 13.3.3 | MIT | permissive | no | Matthew Miller <matthew@millerti.me> — https://github.com/MasterKale/SimpleWebAuthn |
| @sindresorhus/merge-streams | 4.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/merge-streams |
| @standard-schema/spec | 1.1.0 | MIT | permissive | no | Colin McDonnell — https://github.com/standard-schema/standard-schema |
| @standard-schema/utils | 0.3.0 | MIT | permissive | no | Fabian Hiller — https://github.com/standard-schema/standard-schema |
| @swc/core | 1.16.32 | Apache-2.0 | permissive | no | 강동윤 <kdy1997.dev@gmail.com> — https://github.com/swc-project/swc |
| @swc/core-linux-x64-gnu | 1.16.32 | Apache-2.0 AND MIT | permissive | no | 강동윤 <kdy1997.dev@gmail.com> — https://github.com/swc-project/swc |
| @swc/counter | 0.1.3 | Apache-2.0 | permissive | no | 강동윤 <kdy1997.dev@gmail.com> — https://github.com/swc-project/pkgs |
| @swc/helpers | 0.5.24 | Apache-2.0 | permissive | no | 강동윤 <kdy1997.dev@gmail.com> — https://github.com/swc-project/swc |
| @swc/types | 0.1.28 | Apache-2.0 | permissive | no | 강동윤 <kdy1997.dev@gmail.com> — https://github.com/swc-project/swc |
| @tanstack/react-table | 8.21.3 | MIT | permissive | no | Tanner Linsley — https://github.com/TanStack/table |
| @tanstack/table-core | 8.21.3 | MIT | permissive | no | Tanner Linsley — https://github.com/TanStack/table |
| @ts-morph/common | 0.29.1 | MIT | permissive | no | David Sherret — https://github.com/dsherret/ts-morph |
| @types/d3-array | 3.2.2 | MIT | permissive | no | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-color | 3.1.3 | MIT | permissive | no | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-ease | 3.0.2 | MIT | permissive | no | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-interpolate | 3.0.4 | MIT | permissive | no | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-path | 3.1.1 | MIT | permissive | no | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-scale | 4.0.9 | MIT | permissive | no | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-shape | 3.2.0 | MIT | permissive | no | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-time | 3.0.4 | MIT | permissive | no | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-timer | 3.0.2 | MIT | permissive | no | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/node | 22.20.8 | MIT | permissive | no | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/pg | 8.23.1 | MIT | permissive | no | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/use-sync-external-store | 0.0.6 | MIT | permissive | no | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/validate-npm-package-name | 4.0.2 | MIT | permissive | no | https://github.com/DefinitelyTyped/DefinitelyTyped |
| ajv | 8.20.0 | MIT | permissive | no | Evgeny Poberezkin — ajv-validator/ajv |
| ajv-formats | 2.1.1 | MIT | permissive | no | Evgeny Poberezkin — https://github.com/ajv-validator/ajv-formats |
| ansi-colors | 4.1.3 | MIT | permissive | no | Brian Woodward (https://github.com/doowb) — doowb/ansi-colors |
| ansi-regex | 5.0.1 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — chalk/ansi-regex |
| ansi-regex | 6.6.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com) — chalk/ansi-regex |
| asn1js | 3.1.0 | BSD-3-Clause | permissive | no | Yury Strozhevsky <yury@strozhevsky.com> — https://github.com/PeculiarVentures/ASN1.js |
| ast-types | 0.16.3 | MIT | permissive | no | Ben Newman <bn@cs.stanford.edu> — https://github.com/benjamn/ast-types |
| atomically | 1.7.0 | MIT | permissive | no | Fabio Spampinato <spampinabio@gmail.com> — https://github.com/fabiospampinato/atomically |
| balanced-match | 4.0.4 | MIT | permissive | no | git://github.com/juliangruber/balanced-match |
| baseline-browser-mapping | 2.11.44 | Apache-2.0 | permissive | no | https://github.com/web-platform-dx/baseline-browser-mapping |
| better-call | 1.4.6 | MIT | permissive | no | https://github.com/better-auth/better-call |
| brace-expansion | 5.1.5 | MIT | permissive | no | https://github.com/juliangruber/brace-expansion |
| braces | 3.0.3 | MIT | permissive | no | Jon Schlinkert (https://github.com/jonschlinkert) — micromatch/braces |
| browserslist | 4.29.6 | MIT | permissive | no | Andrey Sitnik <andrey@sitnik.es> — browserslist/browserslist |
| bundle-name | 4.1.1 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/bundle-name |
| caniuse-lite | 1.0.30001834 | CC-BY-4.0 | review | no | Ben Briggs <beneb.info@gmail.com> — browserslist/caniuse-lite |
| chalk | 5.6.2 | MIT | permissive | no | chalk/chalk |
| class-variance-authority | 0.7.1 | Apache-2.0 | permissive | no | Joe Bell (https://joebell.co.uk) — https://github.com/joe-bell/cva |
| cli-cursor | 5.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/cli-cursor |
| cli-spinners | 2.9.2 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/cli-spinners |
| client-only | 0.0.1 | MIT | permissive | no | https://reactjs.org/ |
| clsx | 2.1.1 | MIT | permissive | no | Luke Edwards <luke.edwards05@gmail.com> — lukeed/clsx |
| cn | 0.2.6 | MIT | permissive | no | https://github.com/shadcn-ui/cn |
| cn | 0.5.2 | MIT | permissive | no | https://github.com/shadcn-ui/cn |
| code-block-writer | 13.0.3 | MIT | permissive | no | David Sherret — https://github.com/dsherret/code-block-writer |
| commander | 11.1.0 | MIT | permissive | no | TJ Holowaychuk <tj@vision-media.ca> — https://github.com/tj/commander.js |
| commander | 14.0.3 | MIT | permissive | no | TJ Holowaychuk <tj@vision-media.ca> — https://github.com/tj/commander.js |
| conf | 10.2.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/conf |
| content-type | 2.1.0 | MIT | permissive | no | Douglas Christopher Wilson <doug@somethingdoug.com> — jshttp/content-type |
| convert-source-map | 2.0.0 | MIT | permissive | no | Thorsten Lorenz <thlorenz@gmx.de> — git://github.com/thlorenz/convert-source-map |
| cross-spawn | 7.1.2 | MIT | permissive | no | André Cruz <andre@moxy.studio> — git@github.com:moxystudio/node-cross-spawn |
| d3-array | 3.2.5 | ISC | permissive | no | Mike Bostock — https://github.com/d3/d3-array |
| d3-color | 3.1.1 | ISC | permissive | no | Mike Bostock — https://github.com/d3/d3-color |
| d3-ease | 3.0.2 | BSD-3-Clause | permissive | no | Mike Bostock — https://github.com/d3/d3-ease |
| d3-format | 3.1.3 | ISC | permissive | no | Mike Bostock — https://github.com/d3/d3-format |
| d3-interpolate | 3.0.2 | ISC | permissive | no | Mike Bostock — https://github.com/d3/d3-interpolate |
| d3-path | 3.1.1 | ISC | permissive | no | Mike Bostock — https://github.com/d3/d3-path |
| d3-scale | 4.0.3 | ISC | permissive | no | Mike Bostock — https://github.com/d3/d3-scale |
| d3-shape | 3.2.1 | ISC | permissive | no | Mike Bostock — https://github.com/d3/d3-shape |
| d3-time | 3.1.1 | ISC | permissive | no | Mike Bostock — https://github.com/d3/d3-time |
| d3-time-format | 4.1.1 | ISC | permissive | no | Mike Bostock — https://github.com/d3/d3-time-format |
| d3-timer | 3.0.2 | ISC | permissive | no | Mike Bostock — https://github.com/d3/d3-timer |
| debounce-fn | 4.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/debounce-fn |
| debug | 4.4.3 | MIT | permissive | no | Josh Junon (https://github.com/qix-) — git://github.com/debug-js/debug |
| decimal.js-light | 2.5.1 | MIT | permissive | no | Michael Mclaughlin <M8ch88l@gmail.com> — https://github.com/MikeMcl/decimal.js-light |
| dedent | 1.7.2 | MIT | permissive | no | Desmond Brand <dmnd@desmondbrand.com> — https://github.com/dmnd/dedent |
| deepmerge | 4.3.1 | MIT | permissive | no | git://github.com/TehShrike/deepmerge |
| default-browser | 5.5.1 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/default-browser |
| default-browser-id | 5.0.1 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/default-browser-id |
| define-lazy-prop | 2.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/define-lazy-prop |
| define-lazy-prop | 3.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/define-lazy-prop |
| defu | 6.1.7 | MIT | permissive | no | unjs/defu |
| detect-libc | 2.1.2 | Apache-2.0 | permissive | no | Lovell Fuller <npm@lovell.info> — git://github.com/lovell/detect-libc |
| detect-node-es | 1.1.0 | MIT | permissive | no | Ilya Kantor — https://github.com/thekashey/detect-node |
| diff | 8.0.4 | BSD-3-Clause | permissive | no | https://github.com/kpdecker/jsdiff |
| dot-prop | 6.0.1 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/dot-prop |
| dotenv | 17.4.2 | BSD-2-Clause | permissive | no | git://github.com/motdotla/dotenv |
| electron-to-chromium | 1.5.508 | ISC | permissive | no | Kilian Valkhof — https://github.com/Kilian/electron-to-chromium |
| emoji-regex | 10.6.0 | MIT | permissive | no | Mathias Bynens — https://github.com/mathiasbynens/emoji-regex |
| enquirer | 2.4.1 | MIT | permissive | no | Jon Schlinkert (https://github.com/jonschlinkert) — enquirer/enquirer |
| env-paths | 2.2.1 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/env-paths |
| es-toolkit | 1.54.0 | MIT | permissive | no | https://github.com/toss/es-toolkit |
| escalade | 3.2.0 | MIT | permissive | no | Luke Edwards <luke.edwards05@gmail.com> — lukeed/escalade |
| esprima | 4.0.1 | BSD-2-Clause | permissive | no | Ariya Hidayat <ariya.hidayat@gmail.com> — https://github.com/jquery/esprima |
| eventemitter3 | 5.0.4 | MIT | permissive | no | Arnout Kazemier — git://github.com/primus/eventemitter3 |
| execa | 5.1.1 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/execa |
| execa | 9.6.1 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/execa |
| fast-deep-equal | 3.1.3 | MIT | permissive | no | Evgeny Poberezkin — https://github.com/epoberezkin/fast-deep-equal |
| fast-glob | 3.3.3 | MIT | permissive | no | Denis Malinochkin — mrmlnc/fast-glob |
| fast-uri | 3.1.9 | BSD-3-Clause | permissive | no | Vincent Le Goff <vince.legoff@gmail.com> (https://github.com/zekth) — https://github.com/fastify/fast-uri |
| fastq | 1.20.5 | ISC | permissive | no | Matteo Collina <hello@matteocollina.com> — https://github.com/mcollina/fastq |
| fdir | 6.5.0 | MIT | permissive | no | thecodrr <thecodrr@protonmail.com> — https://github.com/thecodrr/fdir |
| figures | 6.1.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/figures |
| fill-range | 7.1.1 | MIT | permissive | no | Jon Schlinkert (https://github.com/jonschlinkert) — jonschlinkert/fill-range |
| find-up | 3.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/find-up |
| fs-extra | 11.4.1 | MIT | permissive | no | JP Richardson <jprichardson@gmail.com> — https://github.com/jprichardson/node-fs-extra |
| fuzzysort | 3.1.0 | MIT | permissive | no | farzher — https://github.com/farzher/fuzzysort |
| gensync | 1.0.0-beta.2 | MIT | permissive | no | Logan Smyth <loganfsmyth@gmail.com> — https://github.com/loganfsmyth/gensync |
| get-east-asian-width | 1.7.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/get-east-asian-width |
| get-nonce | 1.0.1 | MIT | permissive | no | Anton Korzunov <thekashey@gmail.com> — git@github.com:theKashey/get-nonce |
| get-own-enumerable-keys | 1.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/get-own-enumerable-keys |
| get-stream | 6.0.1 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/get-stream |
| get-stream | 9.0.1 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/get-stream |
| glob-parent | 5.1.2 | ISC | permissive | no | Gulp Team <team@gulpjs.com> (https://gulpjs.com/) — gulpjs/glob-parent |
| graceful-fs | 4.2.12 | BlueOak-1.0.0 | permissive | no | https://github.com/isaacs/node-graceful-fs |
| human-signals | 2.1.0 | Apache-2.0 | permissive | no | ehmicky <ehmicky@gmail.com> (https://github.com/ehmicky) — ehmicky/human-signals |
| human-signals | 8.0.1 | Apache-2.0 | permissive | no | ehmicky <ehmicky@gmail.com> (https://github.com/ehmicky) — https://github.com/ehmicky/human-signals |
| ignore | 5.3.2 | MIT | permissive | no | kael — git@github.com:kaelzhang/node-ignore |
| immer | 11.2.14 | MIT | permissive | no | Michel Weststrate <info@michel.codes> — https://github.com/immerjs/immer |
| internmap | 2.0.3 | ISC | permissive | no | Mike Bostock — https://github.com/mbostock/internmap |
| intl-messageformat | 12.2.2 | BSD-3-Clause | permissive | no | Eric Ferraiuolo <eferraiuolo@gmail.com> — git@github.com:formatjs/formatjs |
| ip-address | 10.7.7 | MIT | permissive | no | Beau Gunderson <beau@beaugunderson.com> (https://beaugunderson.com/) — https://github.com/beaugunderson/ip-address |
| is-docker | 2.2.1 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-docker |
| is-docker | 3.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-docker |
| is-extglob | 2.1.1 | MIT | permissive | no | Jon Schlinkert (https://github.com/jonschlinkert) — jonschlinkert/is-extglob |
| is-glob | 4.0.3 | MIT | permissive | no | Jon Schlinkert (https://github.com/jonschlinkert) — micromatch/is-glob |
| is-in-ssh | 1.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-in-ssh |
| is-inside-container | 1.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-inside-container |
| is-interactive | 2.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-interactive |
| is-number | 7.0.0 | MIT | permissive | no | Jon Schlinkert (https://github.com/jonschlinkert) — jonschlinkert/is-number |
| is-obj | 2.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-obj |
| is-obj | 3.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-obj |
| is-plain-obj | 4.1.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-plain-obj |
| is-regexp | 3.1.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-regexp |
| is-stream | 2.0.1 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-stream |
| is-stream | 4.0.1 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-stream |
| is-unicode-supported | 1.3.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-unicode-supported |
| is-unicode-supported | 2.1.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-unicode-supported |
| is-wsl | 2.2.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-wsl |
| is-wsl | 3.1.1 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/is-wsl |
| isexe | 2.0.0 | ISC | permissive | no | Isaac Z. Schlueter <i@izs.me> (http://blog.izs.me/) — https://github.com/isaacs/isexe |
| isexe | 3.1.5 | BlueOak-1.0.0 | permissive | no | Isaac Z. Schlueter <i@izs.me> (http://blog.izs.me/) — https://github.com/isaacs/isexe |
| jose | 6.3.1 | MIT | permissive | no | Filip Skokan <panva.ip@gmail.com> — panva/jose |
| js-tokens | 4.0.0 | MIT | permissive | no | Simon Lydell — lydell/js-tokens |
| jsbi | 4.3.2 | Apache-2.0 | permissive | no | GoogleChromeLabs/jsbi |
| jsesc | 3.1.0 | MIT | permissive | no | Mathias Bynens — https://github.com/mathiasbynens/jsesc |
| json-schema-traverse | 1.0.0 | MIT | permissive | no | Evgeny Poberezkin — https://github.com/epoberezkin/json-schema-traverse |
| json-schema-typed | 7.0.3 | BSD-2-Clause | permissive | no | https://github.com/typeslick/json-schema-typed |
| json5 | 2.2.3 | MIT | permissive | no | Aseem Kishore <aseem.kishore@gmail.com> — https://github.com/json5/json5 |
| jsonfile | 6.2.1 | MIT | permissive | no | JP Richardson <jprichardson@gmail.com> — git@github.com:jprichardson/node-jsonfile |
| kleur | 3.0.3 | MIT | permissive | no | Luke Edwards <luke.edwards05@gmail.com> — lukeed/kleur |
| kleur | 4.1.5 | MIT | permissive | no | Luke Edwards <luke.edwards05@gmail.com> — lukeed/kleur |
| kysely | 0.29.9 | MIT | permissive | no | Sami Koskimäki <sami@jakso.me> — https://github.com/kysely-org/kysely |
| libphonenumber-js | 1.13.19 | MIT | permissive | no | catamphetamine <purecatamphetamine@gmail.com> — https://gitlab.com/catamphetamine/libphonenumber-js |
| locate-path | 3.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/locate-path |
| log-symbols | 6.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/log-symbols |
| lru-cache | 5.1.1 | ISC | permissive | no | Isaac Z. Schlueter <i@izs.me> — git://github.com/isaacs/node-lru-cache |
| merge-stream | 2.0.0 | MIT | permissive | no | Stephen Sugden <me@stephensugden.com> — grncdr/merge-stream |
| merge2 | 1.4.1 | MIT | permissive | no | git@github.com:teambition/merge2 |
| micromatch | 4.0.8 | MIT | permissive | no | Jon Schlinkert (https://github.com/jonschlinkert) — micromatch/micromatch |
| mimic-fn | 2.1.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/mimic-fn |
| mimic-fn | 3.1.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/mimic-fn |
| mimic-function | 5.0.1 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/mimic-function |
| minimatch | 11.0.13 | BlueOak-1.0.0 | permissive | no | Isaac Z. Schlueter <i@izs.me> (http://blog.izs.me) — ssh://git@github.com/isaacs/minimatch |
| minimist | 1.2.8 | MIT | permissive | no | James Halliday <mail@substack.net> — git://github.com/minimistjs/minimist |
| ms | 2.1.3 | MIT | permissive | no | vercel/ms |
| nanoid | 3.3.20 | MIT | permissive | no | Andrey Sitnik <andrey@sitnik.ru> — ai/nanoid |
| nanostores | 1.5.5 | MIT | permissive | no | Andrey Sitnik <andrey@sitnik.es> — nanostores/nanostores |
| negotiator | 1.1.0 | MIT | permissive | no | jshttp/negotiator |
| node-addon-api | 7.1.1 | MIT | permissive | no | git://github.com/nodejs/node-addon-api |
| node-releases | 2.0.69 | MIT | permissive | no | Sergey Rubanov <chi187@gmail.com> — https://github.com/chicoxyzzy/node-releases |
| npm-run-path | 4.0.1 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/npm-run-path |
| npm-run-path | 6.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/npm-run-path |
| object-treeify | 1.1.33 | MIT | permissive | no | Lukas Siemon — https://github.com/blackflux/object-treeify |
| onetime | 5.1.2 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/onetime |
| onetime | 7.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/onetime |
| open | 11.0.4 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/open |
| open | 8.4.2 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/open |
| ora | 8.2.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/ora |
| p-limit | 2.3.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/p-limit |
| p-locate | 3.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/p-locate |
| p-try | 2.2.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/p-try |
| pako | 1.0.11 | (MIT AND Zlib) | permissive | no | nodeca/pako |
| parse-ms | 4.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/parse-ms |
| path-browserify | 1.0.1 | MIT | permissive | no | James Halliday <mail@substack.net> — git://github.com/browserify/path-browserify |
| path-exists | 3.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/path-exists |
| path-key | 3.1.1 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/path-key |
| path-key | 4.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/path-key |
| pg-cloudflare | 1.4.1 | MIT | permissive | no | git://github.com/brianc/node-postgres |
| pg-connection-string | 2.14.1 | MIT | permissive | no | Blaine Bublitz <blaine@iceddev.com> (http://iceddev.com/) — git://github.com/brianc/node-postgres |
| pg-int8 | 1.0.1 | ISC | permissive | no | https://github.com/charmander/pg-int8 |
| pg-pool | 3.14.0 | MIT | permissive | no | Brian M. Carlson — git://github.com/brianc/node-postgres |
| pg-protocol | 1.16.1 | MIT | permissive | no | git://github.com/brianc/node-postgres |
| pg-types | 2.2.0 | MIT | permissive | no | Brian M. Carlson — git://github.com/brianc/node-pg-types |
| pgpass | 1.0.5 | MIT | permissive | no | Hannes Hörl <hannes.hoerl+pgpass@snowreporter.com> — https://github.com/hoegaarden/pgpass |
| picocolors | 1.1.1 | ISC | permissive | no | Alexey Raspopov — alexeyraspopov/picocolors |
| picomatch | 2.3.2 | MIT | permissive | no | Jon Schlinkert (https://github.com/jonschlinkert) — micromatch/picomatch |
| picomatch | 4.0.7 | MIT | permissive | no | Jon Schlinkert (https://github.com/jonschlinkert) — micromatch/picomatch |
| pkg-up | 3.1.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/pkg-up |
| postcss | 8.5.23 | MIT | permissive | no | Andrey Sitnik <andrey@sitnik.es> — postcss/postcss |
| postcss | 8.5.35 | MIT | permissive | no | Andrey Sitnik <andrey@sitnik.es> — postcss/postcss |
| postcss-selector-parser | 7.2.1 | MIT | permissive | no | https://github.com/postcss/postcss-selector-parser |
| postgres-array | 2.0.0 | MIT | permissive | no | Ben Drucker <bvdrucker@gmail.com> — bendrucker/postgres-array |
| postgres-array | 3.0.4 | MIT | permissive | no | Ben Drucker <bvdrucker@gmail.com> — bendrucker/postgres-array |
| postgres-bytea | 1.0.1 | MIT | permissive | no | Ben Drucker <bvdrucker@gmail.com> — bendrucker/postgres-bytea |
| postgres-date | 1.0.7 | MIT | permissive | no | Ben Drucker <bvdrucker@gmail.com> — bendrucker/postgres-date |
| postgres-interval | 1.2.0 | MIT | permissive | no | Ben Drucker <bvdrucker@gmail.com> — bendrucker/postgres-interval |
| powershell-utils | 0.2.1 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/powershell-utils |
| pretty-ms | 9.3.1 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/pretty-ms |
| prompts | 2.4.2 | MIT | permissive | no | Terkel Gjervig <terkel@terkel.com> — terkelg/prompts |
| pvtsutils | 1.3.6 | MIT | permissive | no | PeculiarVentures — https://github.com/PeculiarVentures/pvtsutils |
| pvutils | 1.2.0 | MIT | permissive | no | Yury Strozhevsky <yury@strozhevsky.com> — https://github.com/PeculiarVentures/pvutils |
| queue-microtask | 1.2.3 | MIT | permissive | no | Feross Aboukhadijeh <feross@feross.org> — git://github.com/feross/queue-microtask |
| radix-ui | 1.8.4 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| react-hook-form | 7.93.0 | MIT | permissive | no | Beier(Bill) Luo <bluebill1049@hotmail.com> — https://github.com/react-hook-form/react-hook-form |
| react-is | 19.3.1 | MIT | permissive | no | https://github.com/react/react |
| react-redux | 9.3.1 | MIT | permissive | no | Dan Abramov <dan.abramov@me.com> (https://github.com/gaearon) — github:reduxjs/react-redux |
| react-remove-scroll | 2.7.2 | MIT | permissive | no | Anton Korzunov <thekashey@gmail.com> — https://github.com/theKashey/react-remove-scroll |
| react-remove-scroll-bar | 2.3.9 | MIT | permissive | no | Anton Korzunov <thekashey@gmail.com> — https://github.com/theKashey/react-remove-scroll-bar |
| react-style-singleton | 2.2.3 | MIT | permissive | no | Anton Korzunov (thekashey@gmail.com) — https://github.com/theKashey/react-style-singleton |
| recast | 0.23.21 | MIT | permissive | no | Ben Newman <bn@cs.stanford.edu> — git://github.com/benjamn/recast |
| recharts | 3.11.3 | MIT | permissive | no | recharts group — https://github.com/recharts/recharts |
| redux | 5.0.1 | MIT | permissive | no | github:reduxjs/redux |
| redux-thunk | 3.1.0 | MIT | permissive | no | Dan Abramov <dan.abramov@me.com> — github:reduxjs/redux-thunk |
| reflect-metadata | 0.2.2 | Apache-2.0 | permissive | no | Ron Buckton <ron.buckton@microsoft.com> — https://github.com/rbuckton/reflect-metadata |
| require-from-string | 2.0.2 | MIT | permissive | no | Vsevolod Strukchinsky <floatdrop@gmail.com> — floatdrop/require-from-string |
| reselect | 5.2.0 | MIT | permissive | no | https://github.com/reduxjs/reselect |
| restore-cursor | 5.1.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/restore-cursor |
| reusify | 1.1.0 | MIT | permissive | no | Matteo Collina <hello@matteocollina.com> — https://github.com/mcollina/reusify |
| rou3 | 0.9.2 | MIT | permissive | no | h3js/rou3 |
| rrule | 2.8.1 | BSD-3-Clause | permissive | no | Jakub Roztocil, Lars Schöning, and David Golightly — git://github.com/jakubroztocil/rrule |
| run-applescript | 7.1.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/run-applescript |
| run-parallel | 1.2.0 | MIT | permissive | no | Feross Aboukhadijeh <feross@feross.org> — git://github.com/feross/run-parallel |
| scheduler | 0.28.0 | MIT | permissive | no | https://github.com/react/react |
| semver | 6.3.2 | ISC | permissive | no | GitHub Inc. — https://github.com/npm/node-semver |
| semver | 7.8.6 | ISC | permissive | no | GitHub Inc. — https://github.com/npm/node-semver |
| set-cookie-parser | 3.2.3 | MIT | permissive | no | Nathan Friedly — nfriedly/set-cookie-parser |
| sharp | 0.35.6 | Apache-2.0 | permissive | no | Lovell Fuller <npm@lovell.info> — https://github.com/lovell/sharp |
| shebang-command | 2.0.0 | MIT | permissive | no | Kevin Mårtensson <kevinmartensson@gmail.com> — kevva/shebang-command |
| shebang-regex | 3.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/shebang-regex |
| signal-exit | 3.0.7 | ISC | permissive | no | Ben Coe <ben@npmjs.com> — https://github.com/tapjs/signal-exit |
| signal-exit | 4.1.0 | ISC | permissive | no | Ben Coe <ben@npmjs.com> — https://github.com/tapjs/signal-exit |
| sisteransi | 1.0.5 | MIT | permissive | no | Terkel Gjervig <terkel@terkel.com> — https://github.com/terkelg/sisteransi |
| smart-buffer | 4.2.0 | MIT | permissive | no | Josh Glazebrook — https://github.com/JoshGlazebrook/smart-buffer |
| socks | 2.8.11 | MIT | permissive | no | Josh Glazebrook — https://github.com/JoshGlazebrook/socks |
| source-map | 0.6.1 | BSD-3-Clause | permissive | no | Nick Fitzgerald <nfitzgerald@mozilla.com> — http://github.com/mozilla/source-map |
| source-map-js | 1.3.0 | BSD-3-Clause | permissive | no | Valentin 7rulnik Semirulnik <v7rulnik@gmail.com> — 7rulnik/source-map-js |
| split2 | 4.2.0 | ISC | permissive | no | Matteo Collina <hello@matteocollina.com> — https://github.com/mcollina/split2 |
| stdin-discarder | 0.2.2 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/stdin-discarder |
| string-width | 7.2.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/string-width |
| stringify-object | 5.0.0 | BSD-2-Clause | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — yeoman/stringify-object |
| strip-ansi | 6.0.1 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — chalk/strip-ansi |
| strip-ansi | 7.2.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — chalk/strip-ansi |
| strip-bom | 3.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/strip-bom |
| strip-final-newline | 2.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/strip-final-newline |
| strip-final-newline | 4.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/strip-final-newline |
| styled-jsx | 5.1.6 | MIT | permissive | no | vercel/styled-jsx |
| systeminformation | 5.33.34 | MIT | permissive | no | Sebastian Hildebrandt <hildebrandt@plus-innovations.com> (https://plus-innovations.com) — https://github.com/sebhildebrandt/systeminformation |
| tiny-invariant | 1.3.3 | MIT | permissive | no | Alex Reardon <alexreardon@gmail.com> — https://github.com/alexreardon/tiny-invariant |
| tinyglobby | 0.2.17 | MIT | permissive | no | Superchupu — https://github.com/SuperchupuDev/tinyglobby |
| to-regex-range | 5.0.1 | MIT | permissive | no | Jon Schlinkert (https://github.com/jonschlinkert) — micromatch/to-regex-range |
| ts-morph | 28.0.0 | MIT | permissive | no | David Sherret — https://github.com/dsherret/ts-morph |
| tsconfig-paths | 4.2.0 | MIT | permissive | no | Jonas Kello — https://github.com/dividab/tsconfig-paths |
| tslib | 1.14.1 | 0BSD | permissive | no | Microsoft Corp. — https://github.com/Microsoft/tslib |
| tslib | 2.9.1 | 0BSD | permissive | no | Microsoft Corp. — https://github.com/Microsoft/tslib |
| tsyringe | 4.10.0 | MIT | permissive | no | Steven Hobson-Campbell — https://github.com/Microsoft/tsyringe |
| type-fest | 4.41.0 | (MIT OR CC0-1.0) | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/type-fest |
| undici | 7.30.5 | MIT | permissive | no | https://github.com/nodejs/undici |
| undici-types | 6.21.0 | MIT | permissive | no | https://github.com/nodejs/undici |
| unicorn-magic | 0.3.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/unicorn-magic |
| universalify | 2.0.1 | MIT | permissive | no | Ryan Zimmerman <opensrc@ryanzim.com> — https://github.com/RyanZim/universalify |
| update-browserslist-db | 1.4.0 | MIT | permissive | no | Andrey Sitnik <andrey@sitnik.es> — browserslist/update-db |
| use-callback-ref | 1.3.3 | MIT | permissive | no | theKashey <thekashey@gmail.com> — https://github.com/theKashey/use-callback-ref/ |
| use-intl | 4.16.2 | MIT | permissive | no | Jan Amann <jan@amann.work> — https://github.com/amannn/next-intl |
| use-sidecar | 1.1.3 | MIT | permissive | no | theKashey <thekashey@gmail.com> — https://github.com/theKashey/use-sidecar |
| use-sync-external-store | 1.7.0 | MIT | permissive | no | https://github.com/react/react |
| util-deprecate | 1.0.2 | MIT | permissive | no | Nathan Rajlich <nathan@tootallnate.net> (http://n8.io/) — git://github.com/TooTallNate/util-deprecate |
| validate-npm-package-name | 7.0.2 | ISC | permissive | no | GitHub Inc. — https://github.com/npm/validate-npm-package-name |
| victory-vendor | 38.2.0 | MIT AND ISC AND BSD-3-Clause | permissive | no | Formidable — https://github.com/FormidableLabs/victory |
| which | 2.0.2 | ISC | permissive | no | Isaac Z. Schlueter <i@izs.me> (http://blog.izs.me) — git://github.com/isaacs/node-which |
| which | 4.0.0 | ISC | permissive | no | GitHub Inc. — https://github.com/npm/node-which |
| wsl-utils | 1.0.1 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/wsl-utils |
| xtend | 4.0.2 | MIT | permissive | no | Raynos <raynos2@gmail.com> — git://github.com/Raynos/xtend |
| yallist | 3.1.1 | ISC | permissive | no | Isaac Z. Schlueter <i@izs.me> (http://blog.izs.me/) — https://github.com/isaacs/yallist |
| yocto-spinner | 1.2.2 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/yocto-spinner |
| yoctocolors | 2.2.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/yoctocolors |

## Inventario completo: desarrollo

| Paquete | Versión | Licencia | Estado | Directo | Autor / Repositorio |
|---|---|---|---|---|---|
| @axe-core/playwright | 4.14.1 | MPL-2.0 | review | sí | https://github.com/dequelabs/axe-core-npm |
| @dashild/cli | 0.1.0-alpha.28 | MIT | permissive | sí | Daljomar Morillo — https://github.com/dashild/dashild |
| @dashild/prisma | 0.1.0-alpha.28 | MIT | permissive | sí | Daljomar Morillo — https://github.com/dashild/dashild |
| @playwright/test | 1.66.0 | Apache-2.0 | permissive | sí | Microsoft Corporation — https://github.com/microsoft/playwright |
| @tailwindcss/postcss | 4.3.3 | MIT | permissive | sí | https://github.com/tailwindlabs/tailwindcss |
| @types/nodemailer | 8.0.2 | MIT | permissive | sí | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/react | 19.3.4 | MIT | permissive | sí | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/react-dom | 19.3.0 | MIT | permissive | sí | https://github.com/DefinitelyTyped/DefinitelyTyped |
| dotenv | 18.0.10 | BSD-2-Clause | permissive | sí | git://github.com/motdotla/dotenv |
| eslint | 9.39.5 | MIT | permissive | sí | Nicholas C. Zakas <nicholas+npm@nczconsulting.com> — eslint/eslint |
| eslint-config-next | 16.5.2 | MIT | permissive | sí | vercel/next.js |
| prisma | 7.10.1 | Apache-2.0 | permissive | sí | Tim Suchanek <suchanek@prisma.io> — https://github.com/prisma/orm |
| tailwindcss | 4.3.3 | MIT | permissive | sí | https://github.com/tailwindlabs/tailwindcss |
| tsx | 4.23.16 | MIT | permissive | sí | Hiroki Osame <hiroki.osame@gmail.com> — privatenumber/tsx |
| typescript | 5.9.3 | Apache-2.0 | permissive | sí | Microsoft Corp. — https://github.com/microsoft/TypeScript |
| @alloc/quick-lru | 5.3.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — https://github.com/aleclarson/quick-lru |
| @babel/helper-string-parser | 8.1.8 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/helper-validator-identifier | 8.1.8 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/parser | 8.1.8 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @babel/types | 8.1.8 | MIT | permissive | no | The Babel Team (https://babel.dev/team) — https://github.com/babel/babel |
| @electric-sql/pglite | 0.4.3 | Apache-2.0 | permissive | no | Electric DB Limited — https://github.com/electric-sql/pglite |
| @electric-sql/pglite-socket | 0.1.3 | Apache-2.0 | permissive | no | Electric DB Limited — https://github.com/electric-sql/pglite |
| @electric-sql/pglite-tools | 0.3.3 | Apache-2.0 | permissive | no | Electric DB Limited — https://github.com/electric-sql/pglite |
| @esbuild/linux-x64 | 0.28.2 | MIT | permissive | no | https://github.com/evanw/esbuild |
| @eslint-community/eslint-utils | 4.10.1 | MIT | permissive | no | Toru Nagashima — https://github.com/eslint-community/eslint-utils |
| @eslint-community/eslint-utils | 4.9.1 | MIT | permissive | no | Toru Nagashima — https://github.com/eslint-community/eslint-utils |
| @eslint-community/regexpp | 4.12.4 | MIT | permissive | no | Toru Nagashima — https://github.com/eslint-community/regexpp |
| @eslint/config-array | 0.21.2 | Apache-2.0 | permissive | no | Nicholas C. Zakas — https://github.com/eslint/rewrite |
| @eslint/config-helpers | 0.4.2 | Apache-2.0 | permissive | no | https://github.com/eslint/rewrite |
| @eslint/core | 0.17.0 | Apache-2.0 | permissive | no | Nicholas C. Zakas — https://github.com/eslint/rewrite |
| @eslint/eslintrc | 3.3.7 | MIT | permissive | no | Nicholas C. Zakas — eslint/eslintrc |
| @eslint/js | 9.39.5 | MIT | permissive | no | https://github.com/eslint/eslint |
| @eslint/object-schema | 2.1.7 | Apache-2.0 | permissive | no | Nicholas C. Zakas — https://github.com/eslint/rewrite |
| @eslint/plugin-kit | 0.4.1 | Apache-2.0 | permissive | no | Nicholas C. Zakas — https://github.com/eslint/rewrite |
| @humanfs/core | 0.19.2 | Apache-2.0 | permissive | no | Nicholas C. Zakas — https://github.com/humanwhocodes/humanfs |
| @humanfs/node | 0.16.8 | Apache-2.0 | permissive | no | Nicholas C. Zakas — https://github.com/humanwhocodes/humanfs |
| @humanfs/types | 0.15.0 | Apache-2.0 | permissive | no | Nicholas C. Zakas — https://github.com/humanwhocodes/humanfs |
| @humanwhocodes/module-importer | 1.0.1 | Apache-2.0 | permissive | no | Nicholas C. Zaks — https://github.com/humanwhocodes/module-importer |
| @humanwhocodes/retry | 0.4.3 | Apache-2.0 | permissive | no | Nicholas C. Zaks — https://github.com/humanwhocodes/retry |
| @next/eslint-plugin-next | 16.5.2 | MIT | permissive | no | vercel/next.js |
| @nolyfill/is-core-module | 1.0.39 | MIT | permissive | no | https://github.com/SukkaW/nolyfill |
| @prisma/config | 7.10.1 | Apache-2.0 | permissive | no | Alberto Schiabel <schiabel@prisma.io> — https://github.com/prisma/orm |
| @prisma/debug | 7.2.0 | Apache-2.0 | permissive | no | Tim Suchanek <suchanek@prisma.io> — https://github.com/prisma/prisma |
| @prisma/dev | 0.24.17 | ISC | permissive | no | Igal Klebanov <igalklebanov@gmail.com> (https://github.com/igalklebanov) — — |
| @prisma/dmmf | 7.10.1 | Apache-2.0 | permissive | no | https://github.com/prisma/orm |
| @prisma/engines | 7.10.1 | Apache-2.0 | permissive | no | Tim Suchanek <suchanek@prisma.io> — https://github.com/prisma/orm |
| @prisma/engines-version | 8.1.0-1.d1b3f377ca835d73fd50954a5e22128b9ebdd6b8 | Apache-2.0 | permissive | no | Tim Suchanek <suchanek@prisma.io> — https://github.com/prisma/engines-wrapper |
| @prisma/fetch-engine | 7.10.1 | Apache-2.0 | permissive | no | Tim Suchanek <suchanek@prisma.io> — https://github.com/prisma/orm |
| @prisma/generator | 7.10.1 | Apache-2.0 | permissive | no | https://github.com/prisma/orm |
| @prisma/generator-helper | 7.10.1 | Apache-2.0 | permissive | no | Tim Suchanek <suchanek@prisma.io> — https://github.com/prisma/orm |
| @prisma/get-platform | 7.10.1 | Apache-2.0 | permissive | no | Tim Suchanek <suchanek@prisma.io> — https://github.com/prisma/orm |
| @prisma/get-platform | 7.2.0 | Apache-2.0 | permissive | no | Tim Suchanek <suchanek@prisma.io> — https://github.com/prisma/prisma |
| @prisma/query-plan-executor | 7.2.0 | Apache-2.0 | permissive | no | https://github.com/prisma/prisma |
| @prisma/streams-local | 0.1.11 | Apache-2.0 | permissive | no | https://github.com/prisma/streams |
| @prisma/studio-core | 0.33.0 | Apache-2.0 | permissive | no | https://github.com/prisma/studio |
| @radix-ui/primitive | 1.1.3 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-compose-refs | 1.1.2 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-primitive | 2.1.3 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-slot | 1.2.3 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-toggle | 1.1.10 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-use-controllable-state | 1.2.2 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-use-effect-event | 0.0.2 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @radix-ui/react-use-layout-effect | 1.1.1 | MIT | permissive | no | https://github.com/radix-ui/primitives |
| @rtsao/scc | 1.1.0 | MIT | permissive | no | rtsao/scc |
| @tailwindcss/node | 4.3.3 | MIT | permissive | no | https://github.com/tailwindlabs/tailwindcss |
| @tailwindcss/oxide | 4.3.3 | MIT | permissive | no | https://github.com/tailwindlabs/tailwindcss |
| @tailwindcss/oxide-linux-x64-gnu | 4.3.3 | MIT | permissive | no | https://github.com/tailwindlabs/tailwindcss |
| @types/d3-array | 3.0.3 | MIT | permissive | no | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-color | 3.1.0 | MIT | permissive | no | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-delaunay | 6.0.1 | MIT | permissive | no | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-format | 3.0.1 | MIT | permissive | no | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-geo | 3.1.0 | MIT | permissive | no | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-interpolate | 3.0.1 | MIT | permissive | no | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-scale | 4.0.2 | MIT | permissive | no | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-shape | 3.1.7 | MIT | permissive | no | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-time | 3.0.0 | MIT | permissive | no | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/d3-time-format | 2.1.0 | MIT | permissive | no | https://www.github.com/DefinitelyTyped/DefinitelyTyped |
| @types/estree | 1.0.11 | MIT | permissive | no | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/geojson | 7946.0.16 | MIT | permissive | no | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/json-schema | 7.0.15 | MIT | permissive | no | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/json5 | 0.0.29 | MIT | permissive | no | Jason Swearingen <https://jasonswearingen.github.io> — https://www.github.com/DefinitelyTyped/DefinitelyTyped |
| @types/lodash | 4.17.28 | MIT | permissive | no | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @typescript-eslint/eslint-plugin | 8.76.0 | MIT | permissive | no | https://github.com/typescript-eslint/typescript-eslint |
| @typescript-eslint/parser | 8.76.0 | MIT | permissive | no | https://github.com/typescript-eslint/typescript-eslint |
| @typescript-eslint/project-service | 8.76.0 | MIT | permissive | no | https://github.com/typescript-eslint/typescript-eslint |
| @typescript-eslint/scope-manager | 8.76.0 | MIT | permissive | no | https://github.com/typescript-eslint/typescript-eslint |
| @typescript-eslint/tsconfig-utils | 8.76.0 | MIT | permissive | no | https://github.com/typescript-eslint/typescript-eslint |
| @typescript-eslint/type-utils | 8.76.0 | MIT | permissive | no | https://github.com/typescript-eslint/typescript-eslint |
| @typescript-eslint/types | 8.76.0 | MIT | permissive | no | https://github.com/typescript-eslint/typescript-eslint |
| @typescript-eslint/typescript-estree | 8.76.0 | MIT | permissive | no | https://github.com/typescript-eslint/typescript-eslint |
| @typescript-eslint/utils | 8.76.0 | MIT | permissive | no | https://github.com/typescript-eslint/typescript-eslint |
| @typescript-eslint/visitor-keys | 8.76.0 | MIT | permissive | no | https://github.com/typescript-eslint/typescript-eslint |
| @unrs/resolver-binding-linux-x64-gnu | 1.13.0 | MIT | permissive | no | https://github.com/unrs/unrs-resolver |
| @visx/curve | 4.0.1-alpha.0 | MIT | permissive | no | @hshoff — https://github.com/airbnb/visx |
| @visx/event | 4.0.1-alpha.0 | MIT | permissive | no | @hshoff — https://github.com/airbnb/visx |
| @visx/grid | 4.0.1-alpha.0 | MIT | permissive | no | @hshoff — https://github.com/airbnb/visx |
| @visx/group | 4.0.1-alpha.0 | MIT | permissive | no | @hshoff — https://github.com/airbnb/visx |
| @visx/point | 4.0.1-alpha.0 | MIT | permissive | no | @hshoff — https://github.com/airbnb/visx |
| @visx/responsive | 4.0.1-alpha.0 | MIT | permissive | no | @hshoff — https://github.com/airbnb/visx |
| @visx/scale | 4.0.1-alpha.0 | MIT | permissive | no | https://github.com/airbnb/visx |
| @visx/shape | 4.0.1-alpha.0 | MIT | permissive | no | @hshoff — https://github.com/airbnb/visx |
| @visx/vendor | 4.0.0-alpha.0 | MIT and ISC | permissive | no | @williaster — https://github.com/airbnb/visx |
| acorn | 8.19.2 | MIT | permissive | no | https://github.com/acornjs/acorn |
| acorn-jsx | 5.3.2 | MIT | permissive | no | https://github.com/acornjs/acorn-jsx |
| ajv | 6.15.0 | MIT | permissive | no | Evgeny Poberezkin — https://github.com/ajv-validator/ajv |
| ansi-styles | 4.3.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — chalk/ansi-styles |
| argparse | 2.0.1 | Python-2.0 | permissive | no | nodeca/argparse |
| aria-query | 5.3.2 | Apache-2.0 | permissive | no | Jesse Beach <splendidnoise@gmail.com> — https://github.com/A11yance/aria-query |
| array-buffer-byte-length | 1.0.2 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/array-buffer-byte-length |
| array-includes | 3.2.1 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — git://github.com/es-shims/array-includes |
| array.prototype.findlast | 1.2.5 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/es-shims/Array.prototype.findLast |
| array.prototype.findlastindex | 1.2.6 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/es-shims/Array.prototype.findLastIndex |
| array.prototype.flat | 1.3.3 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — git://github.com/es-shims/Array.prototype.flat |
| array.prototype.flatmap | 1.3.3 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — git://github.com/es-shims/Array.prototype.flatMap |
| array.prototype.tosorted | 1.1.4 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/es-shims/Array.prototype.toSorted |
| arraybuffer.prototype.slice | 1.0.4 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/es-shims/ArrayBuffer.prototype.slice |
| ast-types-flow | 0.0.8 | MIT | permissive | no | kyldvs — https://github.com/kyldvs/ast-types-flow |
| async-function | 1.0.0 | MIT | permissive | no | Jordan Harbamd <ljharb@gmail.com> — https://github.com/ljharb/async-function |
| available-typed-arrays | 1.0.7 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/available-typed-arrays |
| aws-ssl-profiles | 1.1.2 | MIT | permissive | no | https://github.com/wellwelwel — https://github.com/mysqljs/aws-ssl-profiles |
| axe-core | 4.14.1 | MPL-2.0 | review | no | https://github.com/dequelabs/axe-core |
| axobject-query | 4.1.0 | Apache-2.0 | permissive | no | Jesse Beach <splendidnoise@gmail.com> — https://github.com/A11yance/axobject-query |
| balanced-match | 1.0.2 | MIT | permissive | no | Julian Gruber <mail@juliangruber.com> — git://github.com/juliangruber/balanced-match |
| better-result | 2.10.0 | MIT | permissive | no | Dillon Mulroy <dillon.mulroy@gmail.com> (https://github.com/dmmulroy) — https://github.com/dmmulroy/better-result |
| brace-expansion | 1.1.22 | MIT | permissive | no | Julian Gruber <mail@juliangruber.com> — git://github.com/juliangruber/brace-expansion |
| c12 | 3.3.4 | MIT | permissive | no | unjs/c12 |
| call-bind | 1.0.9 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/call-bind |
| call-bind-apply-helpers | 1.0.2 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/call-bind-apply-helpers |
| call-bound | 1.0.4 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/call-bound |
| callsites | 3.1.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/callsites |
| chalk | 4.1.2 | MIT | permissive | no | chalk/chalk |
| chokidar | 5.0.0 | MIT | permissive | no | Paul Miller (https://paulmillr.com) — https://github.com/paulmillr/chokidar |
| classnames | 2.5.1 | MIT | permissive | no | Jed Watson — https://github.com/JedWatson/classnames |
| color-convert | 2.0.1 | MIT | permissive | no | Heather Arthur <fayearthur@gmail.com> — Qix-/color-convert |
| color-name | 1.1.4 | MIT | permissive | no | DY <dfcreative@gmail.com> — git@github.com:colorjs/color-name |
| commander | 15.1.0 | MIT | permissive | no | TJ Holowaychuk <tj@vision-media.ca> — https://github.com/tj/commander.js |
| concat-map | 0.0.1 | MIT | permissive | no | James Halliday <mail@substack.net> — git://github.com/substack/node-concat-map |
| confbox | 0.2.4 | MIT | permissive | no | unjs/confbox |
| confbox | 0.3.2 | MIT | permissive | no | unjs/confbox |
| csstype | 3.2.4 | MIT | permissive | no | Fredrik Nicol <fredrik.nicol@gmail.com> — https://github.com/frenic/csstype |
| d3-array | 3.2.1 | ISC | permissive | no | Mike Bostock — https://github.com/d3/d3-array |
| d3-array | 3.2.4 | ISC | permissive | no | Mike Bostock — https://github.com/d3/d3-array |
| d3-color | 3.1.0 | ISC | permissive | no | Mike Bostock — https://github.com/d3/d3-color |
| d3-delaunay | 6.0.2 | ISC | permissive | no | Mike Bostock — https://github.com/d3/d3-delaunay |
| d3-format | 3.1.0 | ISC | permissive | no | Mike Bostock — https://github.com/d3/d3-format |
| d3-geo | 3.1.0 | ISC | permissive | no | Mike Bostock — https://github.com/d3/d3-geo |
| d3-interpolate | 3.0.1 | ISC | permissive | no | Mike Bostock — https://github.com/d3/d3-interpolate |
| d3-path | 3.1.0 | ISC | permissive | no | Mike Bostock — https://github.com/d3/d3-path |
| d3-scale | 4.0.2 | ISC | permissive | no | Mike Bostock — https://github.com/d3/d3-scale |
| d3-shape | 3.2.0 | ISC | permissive | no | Mike Bostock — https://github.com/d3/d3-shape |
| d3-time | 3.1.0 | ISC | permissive | no | Mike Bostock — https://github.com/d3/d3-time |
| d3-time-format | 4.1.0 | ISC | permissive | no | Mike Bostock — https://github.com/d3/d3-time-format |
| damerau-levenshtein | 1.0.8 | BSD-2-Clause | permissive | no | The Spanish Inquisition — https://github.com/tad-lispy/node-damerau-levenshtein |
| data-view-buffer | 1.0.2 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/data-view-buffer |
| data-view-byte-length | 1.0.2 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/data-view-byte-length |
| data-view-byte-offset | 1.0.1 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/data-view-byte-offset |
| debug | 3.2.7 | MIT | permissive | no | TJ Holowaychuk <tj@vision-media.ca> — git://github.com/visionmedia/debug |
| deep-is | 0.1.4 | MIT | permissive | no | Thorsten Lorenz <thlorenz@gmx.de> — http://github.com/thlorenz/deep-is |
| deepmerge-ts | 8.0.2 | BSD-3-Clause | permissive | no | Rebecca Stevens <rebecca.stevens@outlook.co.nz> — https://github.com/RebeccaStevens/deepmerge-ts |
| define-data-property | 1.1.4 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/define-data-property |
| define-properties | 1.2.1 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — git://github.com/ljharb/define-properties |
| delaunator | 5.1.0 | ISC | permissive | no | Vladimir Agafonkin — https://github.com/mapbox/delaunator |
| destr | 2.0.5 | MIT | permissive | no | unjs/destr |
| doctrine | 2.1.0 | Apache-2.0 | permissive | no | eslint/doctrine |
| dunder-proto | 1.0.1 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/es-shims/dunder-proto |
| effect | 3.20.0 | MIT | permissive | no | https://github.com/Effect-TS/effect |
| elkjs | 0.11.1 | EPL-2.0 | review | no | Ulf Rüegg <uruurumail@gmail.com> — https://github.com/kieler/elkjs |
| emoji-regex | 9.2.2 | MIT | permissive | no | Mathias Bynens — https://github.com/mathiasbynens/emoji-regex |
| empathic | 2.0.0 | MIT | permissive | no | Luke Edwards <luke.edwards05@gmail.com> — lukeed/empathic |
| enhanced-resolve | 5.27.3 | MIT | permissive | no | Tobias Koppers @sokra — https://github.com/webpack/enhanced-resolve |
| env-paths | 3.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/env-paths |
| es-abstract | 1.24.2 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — git://github.com/ljharb/es-abstract |
| es-abstract-get | 1.0.0 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/es-abstract-get |
| es-define-property | 1.0.1 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/es-define-property |
| es-errors | 1.3.0 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/es-errors |
| es-iterator-helpers | 1.4.0 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/es-shims/iterator-helpers |
| es-object-atoms | 1.1.2 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/es-object-atoms |
| es-set-tostringtag | 2.1.0 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/es-shims/es-set-tostringtag |
| es-shim-unscopables | 1.1.0 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/es-shim-unscopables |
| es-to-primitive | 1.3.4 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — git://github.com/ljharb/es-to-primitive |
| esbuild | 0.28.2 | MIT | permissive | no | https://github.com/evanw/esbuild |
| escape-string-regexp | 4.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/escape-string-regexp |
| eslint-import-resolver-node | 0.3.10 | MIT | permissive | no | Ben Mosher (me@benmosher.com) — https://github.com/import-js/eslint-plugin-import |
| eslint-import-resolver-typescript | 3.10.1 | ISC | permissive | no | Alex Gorbatchev <alex.gorbatchev@gmail.com> — https://github.com/import-js/eslint-import-resolver-typescript |
| eslint-module-utils | 2.14.0 | MIT | permissive | no | Ben Mosher <me@benmosher.com> — https://github.com/import-js/eslint-plugin-import |
| eslint-plugin-import | 2.32.0 | MIT | permissive | no | Ben Mosher <me@benmosher.com> — https://github.com/import-js/eslint-plugin-import |
| eslint-plugin-jsx-a11y | 6.10.2 | MIT | permissive | no | Ethan Cohen — https://github.com/jsx-eslint/eslint-plugin-jsx-a11y |
| eslint-plugin-react | 7.37.5 | MIT | permissive | no | Yannick Croissant <yannick.croissant+npm@gmail.com> — https://github.com/jsx-eslint/eslint-plugin-react |
| eslint-plugin-react-hooks | 7.1.1 | MIT | permissive | no | https://github.com/facebook/react |
| eslint-scope | 8.4.0 | BSD-2-Clause | permissive | no | https://github.com/eslint/js |
| eslint-visitor-keys | 3.4.3 | Apache-2.0 | permissive | no | Toru Nagashima (https://github.com/mysticatea) — eslint/eslint-visitor-keys |
| eslint-visitor-keys | 4.2.1 | Apache-2.0 | permissive | no | Toru Nagashima (https://github.com/mysticatea) — https://github.com/eslint/js |
| eslint-visitor-keys | 5.0.1 | Apache-2.0 | permissive | no | Toru Nagashima (https://github.com/mysticatea) — https://github.com/eslint/js |
| espree | 10.4.0 | BSD-2-Clause | permissive | no | Nicholas C. Zakas <nicholas+npm@nczconsulting.com> — https://github.com/eslint/js |
| esquery | 1.7.0 | BSD-3-Clause | permissive | no | Joel Feenstra <jrfeenst+esquery@gmail.com> — https://github.com/estools/esquery |
| esrecurse | 4.3.0 | BSD-2-Clause | permissive | no | https://github.com/estools/esrecurse |
| estraverse | 5.3.0 | BSD-2-Clause | permissive | no | http://github.com/estools/estraverse |
| esutils | 2.0.3 | BSD-2-Clause | permissive | no | http://github.com/estools/esutils |
| exsolve | 1.3.1 | MIT | permissive | no | unjs/exsolve |
| fast-check | 3.23.2 | MIT | permissive | no | Nicolas DUBIEN <github@dubien.org> — https://github.com/dubzzz/fast-check |
| fast-decode-uri-component | 1.0.1 | MIT | permissive | no | Tomas Della Vedova - @delvedor (http://delved.org) — https://github.com/delvedor/fast-decode-uri-component |
| fast-glob | 3.3.1 | MIT | permissive | no | Denis Malinochkin — mrmlnc/fast-glob |
| fast-json-stable-stringify | 2.1.0 | MIT | permissive | no | James Halliday <mail@substack.net> — git://github.com/epoberezkin/fast-json-stable-stringify |
| fast-levenshtein | 2.0.6 | MIT | permissive | no | Ramesh Nair <ram@hiddentao.com> (http://www.hiddentao.com/) — https://github.com/hiddentao/fast-levenshtein |
| fast-querystring | 1.1.2 | MIT | permissive | no | Yagiz Nizipli <yagiz@nizipli.com> — https://github.com/anonrig/fast-querystring |
| file-entry-cache | 8.0.0 | MIT | permissive | no | Jared Wray — jaredwray/file-entry-cache |
| find-my-way | 9.7.0 | MIT | permissive | no | Tomas Della Vedova - @delvedor (http://delved.org) — https://github.com/delvedor/find-my-way |
| find-up | 5.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/find-up |
| flat-cache | 4.0.1 | MIT | permissive | no | Jared Wray — jaredwray/flat-cache |
| flatted | 3.6.1 | ISC | permissive | no | Andrea Giammarchi — https://github.com/WebReflection/flatted |
| for-each | 0.3.5 | MIT | permissive | no | Raynos <raynos2@gmail.com> — https://github.com/Raynos/for-each |
| foreground-child | 3.3.1 | ISC | permissive | no | Isaac Z. Schlueter <i@izs.me> (http://blog.izs.me/) — https://github.com/tapjs/foreground-child |
| function-bind | 1.1.2 | MIT | permissive | no | Raynos <raynos2@gmail.com> — https://github.com/Raynos/function-bind |
| function.prototype.name | 1.2.0 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — git://github.com/es-shims/Function.prototype.name |
| functions-have-names | 1.2.3 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/functions-have-names |
| generate-function | 2.3.1 | MIT | permissive | no | Mathias Buus — https://github.com/mafintosh/generate-function |
| generator-function | 2.0.1 | MIT | permissive | no | Jordan Harbamd <ljharb@gmail.com> — https://github.com/TimothyGu/generator-function |
| get-intrinsic | 1.3.0 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/get-intrinsic |
| get-port-please | 3.2.0 | MIT | permissive | no | unjs/get-port-please |
| get-proto | 1.0.1 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/get-proto |
| get-symbol-description | 1.1.0 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/get-symbol-description |
| get-tsconfig | 4.14.7 | MIT | permissive | no | Hiroki Osame <hiroki.osame@gmail.com> — privatenumber/get-tsconfig |
| giget | 3.3.2 | MIT | permissive | no | unjs/giget |
| glob-parent | 6.0.2 | ISC | permissive | no | Gulp Team <team@gulpjs.com> (https://gulpjs.com/) — gulpjs/glob-parent |
| globals | 14.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/globals |
| globals | 16.4.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/globals |
| globalthis | 1.0.4 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — git://github.com/ljharb/System.global |
| gopd | 1.2.0 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/gopd |
| grammex | 3.1.13 | MIT | permissive | no | github:fabiospampinato/grammex |
| graphmatch | 1.1.1 | MIT | permissive | no | github:fabiospampinato/graphmatch |
| has-bigints | 1.1.0 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/has-bigints |
| has-flag | 4.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/has-flag |
| has-property-descriptors | 1.0.2 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/has-property-descriptors |
| has-proto | 1.2.0 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/has-proto |
| has-symbols | 1.1.0 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — git://github.com/inspect-js/has-symbols |
| has-tostringtag | 1.0.2 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/has-tostringtag |
| hasown | 2.0.4 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/hasOwn |
| hermes-estree | 0.25.1 | MIT | permissive | no | git@github.com:facebook/hermes |
| hermes-parser | 0.25.1 | MIT | permissive | no | git@github.com:facebook/hermes |
| iconv-lite | 0.7.3 | MIT | permissive | no | Alexander Shtuchkin <ashtuchkin@gmail.com> — https://github.com/pillarjs/iconv-lite |
| ignore | 7.0.18 | MIT | permissive | no | kael — https://github.com/kaelzhang/node-ignore |
| import-fresh | 3.3.1 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/import-fresh |
| imurmurhash | 0.1.4 | MIT | permissive | no | Jens Taylor <jensyt@gmail.com> — https://github.com/jensyt/imurmurhash-js |
| internal-slot | 1.1.0 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/internal-slot |
| is-array-buffer | 3.0.5 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/is-array-buffer |
| is-async-function | 2.1.1 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — git://github.com/inspect-js/is-async-function |
| is-bigint | 1.1.0 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/is-bigint |
| is-boolean-object | 1.2.2 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — git://github.com/inspect-js/is-boolean-object |
| is-bun-module | 2.0.0 | MIT | permissive | no | SunsetTechuila <techuila.sunset@gmail.com> — https://github.com/SunsetTechuila/is-bun-module |
| is-callable | 1.2.7 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — git://github.com/inspect-js/is-callable |
| is-core-module | 2.19.0 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/is-core-module |
| is-data-view | 1.0.3 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/is-data-view |
| is-date-object | 1.1.0 | MIT | permissive | no | Jordan Harband — git://github.com/inspect-js/is-date-object |
| is-document.all | 1.0.0 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/is-document.all |
| is-finalizationregistry | 1.1.1 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/is-finalizationregistry |
| is-generator-function | 1.1.2 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — git://github.com/inspect-js/is-generator-function |
| is-map | 2.0.3 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/is-map |
| is-negative-zero | 2.0.3 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — git://github.com/inspect-js/is-negative-zero |
| is-number-object | 1.1.1 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — git://github.com/inspect-js/is-number-object |
| is-property | 1.0.2 | MIT | permissive | no | Mikola Lysenko — git://github.com/mikolalysenko/is-property |
| is-regex | 1.2.1 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — git://github.com/inspect-js/is-regex |
| is-set | 2.0.3 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/is-set |
| is-shared-array-buffer | 1.0.4 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/is-shared-array-buffer |
| is-string | 1.1.1 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — git://github.com/inspect-js/is-string |
| is-symbol | 1.1.1 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — git://github.com/inspect-js/is-symbol |
| is-typed-array | 1.1.15 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — git://github.com/inspect-js/is-typed-array |
| is-weakmap | 2.0.2 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/is-weakmap |
| is-weakref | 1.1.1 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/is-weakref |
| is-weakset | 2.0.4 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/is-weakset |
| isarray | 2.0.5 | MIT | permissive | no | Julian Gruber <mail@juliangruber.com> — git://github.com/juliangruber/isarray |
| iterator.prototype | 1.1.5 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/Iterator.prototype |
| jiti | 2.7.0 | MIT | permissive | no | unjs/jiti |
| js-yaml | 4.3.3 | MIT | permissive | no | Vladimir Zapparov <dervus.grim@gmail.com> — nodeca/js-yaml |
| json-buffer | 3.0.1 | MIT | permissive | no | Dominic Tarr <dominic.tarr@gmail.com> (http://dominictarr.com) — git://github.com/dominictarr/json-buffer |
| json-schema-traverse | 0.4.1 | MIT | permissive | no | Evgeny Poberezkin — https://github.com/epoberezkin/json-schema-traverse |
| json-stable-stringify-without-jsonify | 1.0.1 | MIT | permissive | no | James Halliday <mail@substack.net> — git://github.com/samn/json-stable-stringify |
| json5 | 1.0.2 | MIT | permissive | no | Aseem Kishore <aseem.kishore@gmail.com> — https://github.com/json5/json5 |
| jsx-ast-utils | 3.3.5 | MIT | permissive | no | Ethan Cohen — https://github.com/jsx-eslint/jsx-ast-utils |
| keyv | 4.5.4 | MIT | permissive | no | Jared Wray <me@jaredwray.com> (http://jaredwray.com) — https://github.com/jaredwray/keyv |
| language-subtag-registry | 0.3.23 | CC0-1.0 | permissive | no | https://github.com/mattcg/language-subtag-registry |
| language-tags | 1.0.9 | MIT | permissive | no | Matthew Caruana Galizia <mattcg@gmail.com> — git://github.com/mattcg/language-tags |
| levn | 0.4.1 | MIT | permissive | no | George Zahariev <z@georgezahariev.com> — git://github.com/gkz/levn |
| lightningcss | 1.32.0 | MPL-2.0 | review | no | https://github.com/parcel-bundler/lightningcss |
| lightningcss-linux-x64-gnu | 1.32.0 | MPL-2.0 | review | no | https://github.com/parcel-bundler/lightningcss |
| locate-path | 6.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/locate-path |
| lodash | 4.18.1 | MIT | permissive | no | John-David Dalton <john.david.dalton@gmail.com> — lodash/lodash |
| lodash.merge | 4.6.2 | MIT | permissive | no | John-David Dalton <john.david.dalton@gmail.com> — lodash/lodash |
| long | 5.3.2 | Apache-2.0 | permissive | no | Daniel Wirtz <dcode@dcode.io> — https://github.com/dcodeIO/long.js |
| loose-envify | 1.4.0 | MIT | permissive | no | Andres Suarez <zertosh@gmail.com> — git://github.com/zertosh/loose-envify |
| lru.min | 1.1.5 | MIT | permissive | no | https://github.com/wellwelwel — https://github.com/wellwelwel/lru.min |
| magic-string | 0.30.21 | MIT | permissive | no | Rich Harris — https://github.com/Rich-Harris/magic-string |
| math-intrinsics | 1.1.0 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/es-shims/math-intrinsics |
| minimatch | 3.1.5 | ISC | permissive | no | Isaac Z. Schlueter <i@izs.me> (http://blog.izs.me) — git://github.com/isaacs/minimatch |
| mysql2 | 3.27.0 | MIT | permissive | no | Andrey Sidorov <andrey.sidorov@gmail.com> — https://github.com/sidorares/node-mysql2 |
| napi-postinstall | 0.3.8 | MIT | permissive | no | JounQin <admin@1stg.me> (https://www.1stG.me) — https://github.com/un-ts/napi-postinstall |
| natural-compare | 1.4.0 | MIT | permissive | no | Lauri Rooden (https://github.com/litejs/natural-compare-lite) — git://github.com/litejs/natural-compare-lite |
| node-exports-info | 1.6.2 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/node-exports-info |
| object-assign | 4.1.1 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/object-assign |
| object-inspect | 1.14.0 | MIT | permissive | no | James Halliday <mail@substack.net> — ssh://github.com/inspect-js/object-inspect |
| object-keys | 1.1.1 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — git://github.com/ljharb/object-keys |
| object.assign | 4.1.7 | MIT | permissive | no | Jordan Harband — git://github.com/ljharb/object.assign |
| object.entries | 1.1.9 | MIT | permissive | no | Jordan Harband — git://github.com/es-shims/Object.entries |
| object.fromentries | 2.0.8 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — git://github.com/es-shims/Object.fromEntries |
| object.groupby | 1.0.3 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/es-shims/Object.groupBy |
| object.values | 1.2.1 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — git://github.com/es-shims/Object.values |
| ohash | 2.0.12 | MIT | permissive | no | unjs/ohash |
| optionator | 0.9.4 | MIT | permissive | no | George Zahariev <z@georgezahariev.com> — git://github.com/gkz/optionator |
| own-keys | 1.0.2 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/own-keys |
| p-limit | 3.1.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/p-limit |
| p-locate | 5.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/p-locate |
| parent-module | 1.0.1 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/parent-module |
| path-exists | 4.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/path-exists |
| path-parse | 1.0.7 | MIT | permissive | no | Javier Blanco <http://jbgutierrez.info> — https://github.com/jbgutierrez/path-parse |
| pathe | 2.0.3 | MIT | permissive | no | unjs/pathe |
| perfect-debounce | 2.1.0 | MIT | permissive | no | unjs/perfect-debounce |
| pkg-types | 2.4.0 | MIT | permissive | no | unjs/pkg-types |
| playwright | 1.66.0 | Apache-2.0 | permissive | no | Microsoft Corporation — https://github.com/microsoft/playwright |
| playwright-core | 1.66.0 | Apache-2.0 | permissive | no | Microsoft Corporation — https://github.com/microsoft/playwright |
| possible-typed-array-names | 1.1.0 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/possible-typed-array-names |
| postgres | 3.4.7 | Unlicense | permissive | no | Rasmus Porsager <rasmus@porsager.com> (https://www.porsager.com) — porsager/postgres |
| prelude-ls | 1.2.1 | MIT | permissive | no | George Zahariev <z@georgezahariev.com> — git://github.com/gkz/prelude-ls |
| prop-types | 15.8.1 | MIT | permissive | no | facebook/prop-types |
| proper-lockfile | 4.1.2 | MIT | permissive | no | André Cruz <andre@moxy.studio> — git@github.com:moxystudio/node-proper-lockfile |
| punycode | 2.3.1 | MIT | permissive | no | Mathias Bynens — https://github.com/mathiasbynens/punycode.js |
| pure-rand | 6.1.0 | MIT | permissive | no | Nicolas DUBIEN <github@dubien.org> — https://github.com/dubzzz/pure-rand |
| rc9 | 3.1.0 | MIT | permissive | no | unjs/rc9 |
| react-is | 16.13.1 | MIT | permissive | no | https://github.com/facebook/react |
| readdirp | 5.1.1 | MIT | permissive | no | Thorsten Lorenz <thlorenz@gmx.de> (thlorenz.com) — https://github.com/paulmillr/readdirp |
| reflect.getprototypeof | 1.0.10 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/es-shims/Reflect.getPrototypeOf |
| regexp.prototype.flags | 1.5.4 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — git://github.com/es-shims/RegExp.prototype.flags |
| remeda | 2.33.4 | MIT | permissive | no | Łukasz Sentkiewicz — https://github.com/remeda/remeda |
| resolve | 2.0.0-next.7 | MIT | permissive | no | James Halliday <mail@substack.net> — ssh://github.com/browserify/resolve |
| resolve-from | 4.0.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/resolve-from |
| resolve-pkg-maps | 1.0.0 | MIT | permissive | no | Hiroki Osame <hiroki.osame@gmail.com> — privatenumber/resolve-pkg-maps |
| ret | 0.5.1 | MIT | permissive | no | fent <fentbox@gmail.com> (https://github.com/fent) — git://github.com/fent/ret.js |
| retry | 0.12.0 | MIT | permissive | no | Tim Koschützki <tim@debuggable.com> (http://debuggable.com/) — git://github.com/tim-kos/node-retry |
| robust-predicates | 3.0.3 | Unlicense | permissive | no | Vladimir Agafonkin — https://github.com/mourner/robust-predicates |
| safe-array-concat | 1.1.4 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/safe-array-concat |
| safe-push-apply | 1.0.0 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/safe-push-apply |
| safe-regex-test | 1.1.0 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/safe-regex-test |
| safe-regex2 | 5.1.2 | MIT | permissive | no | James Halliday <mail@substack.net> — https://github.com/fastify/safe-regex2 |
| safer-buffer | 2.1.2 | MIT | permissive | no | Nikita Skovoroda <chalkerx@gmail.com> — https://github.com/ChALkeR/safer-buffer |
| set-function-length | 1.2.2 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/set-function-length |
| set-function-name | 2.0.2 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/set-function-name |
| set-proto | 1.0.0 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/set-proto |
| side-channel | 1.1.1 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/side-channel |
| side-channel-list | 1.0.1 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/side-channel-list |
| side-channel-map | 1.0.1 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/side-channel-map |
| side-channel-weakmap | 1.0.2 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/side-channel-weakmap |
| sql-escaper | 1.10.5 | MIT | permissive | no | https://github.com/mysqljs — https://github.com/mysqljs/sql-escaper |
| stable-hash | 0.0.5 | MIT | permissive | no | Shu Ding — https://github.com/shuding/stable-hash |
| std-env | 3.10.0 | MIT | permissive | no | unjs/std-env |
| stop-iteration-iterator | 1.1.0 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/stop-iteration-iterator |
| string.prototype.includes | 2.0.1 | MIT | permissive | no | Mathias Bynens — https://github.com/mathiasbynens/String.prototype.includes |
| string.prototype.matchall | 4.1.0 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/es-shims/String.prototype.matchAll |
| string.prototype.repeat | 1.0.0 | MIT | permissive | no | Mathias Bynens — https://github.com/mathiasbynens/String.prototype.repeat |
| string.prototype.trim | 1.2.11 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — git://github.com/es-shims/String.prototype.trim |
| string.prototype.trimend | 1.0.10 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — git://github.com/es-shims/String.prototype.trimEnd |
| string.prototype.trimstart | 1.0.8 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — git://github.com/es-shims/String.prototype.trimStart |
| strip-json-comments | 3.1.1 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/strip-json-comments |
| supports-color | 7.2.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — chalk/supports-color |
| supports-preserve-symlinks-flag | 1.0.0 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/node-supports-preserve-symlinks-flag |
| tapable | 2.3.6 | MIT | permissive | no | Tobias Koppers @sokra — https://github.com/webpack/tapable |
| ts-api-utils | 2.5.0 | MIT | permissive | no | JoshuaKGoldberg <npm@joshuakgoldberg.com> — https://github.com/JoshuaKGoldberg/ts-api-utils |
| tsconfig-paths | 3.15.0 | MIT | permissive | no | Jonas Kello — https://github.com/dividab/tsconfig-paths |
| type-check | 0.4.0 | MIT | permissive | no | George Zahariev <z@georgezahariev.com> — git://github.com/gkz/type-check |
| typed-array-buffer | 1.0.3 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/typed-array-buffer |
| typed-array-byte-length | 1.0.3 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/typed-array-byte-length |
| typed-array-byte-offset | 1.0.5 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/typed-array-byte-offset |
| typed-array-length | 1.0.8 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/typed-array-length |
| typescript-eslint | 8.76.0 | MIT | permissive | no | https://github.com/typescript-eslint/typescript-eslint |
| unbox-primitive | 1.1.0 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/ljharb/unbox-primitive |
| unrs-resolver | 1.13.0 | MIT | permissive | no | https://github.com/unrs/unrs-resolver |
| uri-js | 4.4.1 | BSD-2-Clause | permissive | no | Gary Court <gary.court@gmail.com> — http://github.com/garycourt/uri-js |
| valibot | 1.4.2 | MIT | permissive | no | Fabian Hiller — https://github.com/open-circle/valibot |
| which-boxed-primitive | 1.1.1 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/which-boxed-primitive |
| which-builtin-type | 1.2.1 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/which-builtin-type |
| which-collection | 1.0.2 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — https://github.com/inspect-js/which-collection |
| which-typed-array | 1.1.24 | MIT | permissive | no | Jordan Harband <ljharb@gmail.com> — git://github.com/inspect-js/which-typed-array |
| word-wrap | 1.2.5 | MIT | permissive | no | Jon Schlinkert (https://github.com/jonschlinkert) — jonschlinkert/word-wrap |
| yocto-queue | 0.1.0 | MIT | permissive | no | Sindre Sorhus <sindresorhus@gmail.com> — sindresorhus/yocto-queue |
| zeptomatch | 2.1.0 | MIT | permissive | no | github:fabiospampinato/zeptomatch |
| zod-validation-error | 4.0.2 | MIT | permissive | no | Dimitrios C. Michalakos <dimitris@jmike.gr> — git://github.com/causaly/zod-validation-error |

## Paquetes en lockfile sin metadatos instalados

Entradas del lockfile no presentes en `node_modules` (normalmente opcionales de otra plataforma o arquitectura). No se incluyen en el recuento de licencias.

| Paquete | Versión | Ámbito | Motivo |
|---|---|---|---|
| @emnapi/runtime | 1.11.3 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @img/sharp-darwin-arm64 | 0.35.6 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @img/sharp-darwin-x64 | 0.35.6 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @img/sharp-freebsd-wasm32 | 0.35.6 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @img/sharp-libvips-darwin-arm64 | 1.3.5 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @img/sharp-libvips-darwin-x64 | 1.3.5 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @img/sharp-libvips-linux-arm | 1.3.5 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @img/sharp-libvips-linux-arm64 | 1.3.5 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @img/sharp-libvips-linux-ppc64 | 1.3.5 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @img/sharp-libvips-linux-riscv64 | 1.3.5 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @img/sharp-libvips-linux-s390x | 1.3.5 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @img/sharp-libvips-linuxmusl-arm64 | 1.3.5 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @img/sharp-libvips-linuxmusl-x64 | 1.3.5 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @img/sharp-linux-arm | 0.35.6 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @img/sharp-linux-arm64 | 0.35.6 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @img/sharp-linux-ppc64 | 0.35.6 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @img/sharp-linux-riscv64 | 0.35.6 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @img/sharp-linux-s390x | 0.35.6 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @img/sharp-linuxmusl-arm64 | 0.35.6 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @img/sharp-linuxmusl-x64 | 0.35.6 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @img/sharp-wasm32 | 0.35.6 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @img/sharp-webcontainers-wasm32 | 0.35.6 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @img/sharp-win32-arm64 | 0.35.6 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @img/sharp-win32-ia32 | 0.35.6 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @img/sharp-win32-x64 | 0.35.6 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @next/safe-image-optimization-darwin-arm64 | 0.0.5 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @next/safe-image-optimization-darwin-x64 | 0.0.5 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @next/safe-image-optimization-freebsd-wasm | 0.0.5 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @next/safe-image-optimization-linux-arm64-gnu | 0.0.5 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @next/safe-image-optimization-linux-arm64-musl | 0.0.5 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @next/safe-image-optimization-linux-riscv64-gnu | 0.0.5 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @next/safe-image-optimization-linux-x64-musl | 0.0.5 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @next/safe-image-optimization-webcontainers-wasm | 0.0.5 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @next/safe-image-optimization-win32-arm64-msvc | 0.0.5 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @next/safe-image-optimization-win32-x64-msvc | 0.0.5 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @next/swc-darwin-arm64 | 16.5.2 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @next/swc-darwin-x64 | 16.5.2 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @next/swc-linux-arm64-gnu | 16.5.2 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @next/swc-linux-arm64-musl | 16.5.2 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @next/swc-linux-x64-musl | 16.5.2 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @next/swc-win32-arm64-msvc | 16.5.2 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @next/swc-win32-x64-msvc | 16.5.2 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @parcel/watcher-android-arm64 | 2.6.0 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @parcel/watcher-darwin-arm64 | 2.6.0 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @parcel/watcher-darwin-x64 | 2.6.0 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @parcel/watcher-freebsd-x64 | 2.6.0 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @parcel/watcher-linux-arm-glibc | 2.6.0 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @parcel/watcher-linux-arm-musl | 2.6.0 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @parcel/watcher-linux-arm64-glibc | 2.6.0 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @parcel/watcher-linux-arm64-musl | 2.6.0 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @parcel/watcher-linux-x64-musl | 2.6.0 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @parcel/watcher-win32-arm64 | 2.6.0 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @parcel/watcher-win32-x64 | 2.6.0 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @swc/core-darwin-arm64 | 1.16.32 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @swc/core-darwin-x64 | 1.16.32 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @swc/core-linux-arm-gnueabihf | 1.16.32 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @swc/core-linux-arm64-gnu | 1.16.32 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @swc/core-linux-arm64-musl | 1.16.32 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @swc/core-linux-ppc64-gnu | 1.16.32 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @swc/core-linux-s390x-gnu | 1.16.32 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @swc/core-linux-x64-musl | 1.16.32 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @swc/core-win32-arm64-msvc | 1.16.32 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @swc/core-win32-ia32-msvc | 1.16.32 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @swc/core-win32-x64-msvc | 1.16.32 | runtime (transitive-runtime) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @esbuild/aix-ppc64 | 0.28.2 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @esbuild/android-arm | 0.28.2 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @esbuild/android-arm64 | 0.28.2 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @esbuild/android-x64 | 0.28.2 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @esbuild/darwin-arm64 | 0.28.2 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @esbuild/darwin-x64 | 0.28.2 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @esbuild/freebsd-arm64 | 0.28.2 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @esbuild/freebsd-x64 | 0.28.2 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @esbuild/linux-arm | 0.28.2 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @esbuild/linux-arm64 | 0.28.2 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @esbuild/linux-ia32 | 0.28.2 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @esbuild/linux-loong64 | 0.28.2 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @esbuild/linux-mips64el | 0.28.2 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @esbuild/linux-ppc64 | 0.28.2 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @esbuild/linux-riscv64 | 0.28.2 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @esbuild/linux-s390x | 0.28.2 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @esbuild/netbsd-arm64 | 0.28.2 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @esbuild/netbsd-x64 | 0.28.2 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @esbuild/openbsd-arm64 | 0.28.2 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @esbuild/openbsd-x64 | 0.28.2 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @esbuild/openharmony-arm64 | 0.28.2 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @esbuild/sunos-x64 | 0.28.2 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @esbuild/win32-arm64 | 0.28.2 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @esbuild/win32-ia32 | 0.28.2 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @esbuild/win32-x64 | 0.28.2 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @tailwindcss/oxide-android-arm64 | 4.3.3 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @tailwindcss/oxide-darwin-arm64 | 4.3.3 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @tailwindcss/oxide-darwin-x64 | 4.3.3 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @tailwindcss/oxide-freebsd-x64 | 4.3.3 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @tailwindcss/oxide-linux-arm-gnueabihf | 4.3.3 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @tailwindcss/oxide-linux-arm64-gnu | 4.3.3 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @tailwindcss/oxide-linux-arm64-musl | 4.3.3 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @tailwindcss/oxide-linux-x64-musl | 4.3.3 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @tailwindcss/oxide-wasm32-wasi | 4.3.3 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @tailwindcss/oxide-win32-arm64-msvc | 4.3.3 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @tailwindcss/oxide-win32-x64-msvc | 4.3.3 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @unrs/resolver-binding-android-arm-eabi | 1.13.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @unrs/resolver-binding-android-arm64 | 1.13.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @unrs/resolver-binding-darwin-arm64 | 1.13.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @unrs/resolver-binding-darwin-x64 | 1.13.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @unrs/resolver-binding-freebsd-x64 | 1.13.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @unrs/resolver-binding-linux-arm-gnueabihf | 1.13.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @unrs/resolver-binding-linux-arm-musleabihf | 1.13.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @unrs/resolver-binding-linux-arm64-gnu | 1.13.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @unrs/resolver-binding-linux-arm64-musl | 1.13.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @unrs/resolver-binding-linux-loong64-gnu | 1.13.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @unrs/resolver-binding-linux-loong64-musl | 1.13.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @unrs/resolver-binding-linux-ppc64-gnu | 1.13.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @unrs/resolver-binding-linux-riscv64-gnu | 1.13.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @unrs/resolver-binding-linux-riscv64-musl | 1.13.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @unrs/resolver-binding-linux-s390x-gnu | 1.13.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @unrs/resolver-binding-linux-x64-musl | 1.13.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @unrs/resolver-binding-openharmony-arm64 | 1.13.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @unrs/resolver-binding-win32-arm64-msvc | 1.13.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @unrs/resolver-binding-win32-ia32-msvc | 1.13.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| @unrs/resolver-binding-win32-x64-msvc | 1.13.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| fsevents | 2.3.3 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| lightningcss-android-arm64 | 1.32.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| lightningcss-darwin-arm64 | 1.32.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| lightningcss-darwin-x64 | 1.32.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| lightningcss-freebsd-x64 | 1.32.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| lightningcss-linux-arm-gnueabihf | 1.32.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| lightningcss-linux-arm64-gnu | 1.32.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| lightningcss-linux-arm64-musl | 1.32.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| lightningcss-linux-x64-musl | 1.32.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| lightningcss-win32-arm64-msvc | 1.32.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |
| lightningcss-win32-x64-msvc | 1.32.0 | development (transitive-dev) | Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto) |

