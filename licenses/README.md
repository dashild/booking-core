# Licencias de terceros y avisos — BookingCore

Este directorio contiene los textos estándar de licencia usados por el generador de avisos y los avisos de fuentes. No sustituye a [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md) ni al `LICENSE`/EULA definitivo (actualmente sólo existe el borrador no vinculante [`LICENSE-DRAFT.md`](../LICENSE-DRAFT.md)).

## Contenido

| Archivo | Descripción | Origen |
|---|---|---|
| [`MIT.txt`](MIT.txt) | Texto estándar completo de MIT License | [SPDX license-list-data](https://github.com/spdx/license-list-data/blob/main/text/MIT.txt) |
| [`ISC.txt`](ISC.txt) | Texto estándar completo de ISC License | [SPDX license-list-data](https://github.com/spdx/license-list-data/blob/main/text/ISC.txt) |
| [`Apache-2.0.txt`](Apache-2.0.txt) | Texto completo de Apache License 2.0 | [SPDX license-list-data](https://github.com/spdx/license-list-data/blob/main/text/Apache-2.0.txt) |
| [`OFL-1.1.txt`](OFL-1.1.txt) | Texto completo de SIL Open Font License 1.1 | [SPDX license-list-data](https://github.com/spdx/license-list-data/blob/main/text/OFL-1.1.txt) |
| [`FONT-NOTICES.md`](FONT-NOTICES.md) | Avisos de copyright, diseñadores y Reserved Font Names de las 12 familias OFL de `public/fonts/` | Generado por `scripts/licenses-inventory.ts` |

Los textos MIT, ISC, Apache-2.0 y OFL-1.1 también se incrustan íntegros en [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md). Los avisos de copyright/atribución por paquete (cuando constan en `package.json` o `LICENSE` de `node_modules`) se incluyen en ese mismo documento; el inventario completo está en [`docs/licenses-inventory.md`](../docs/licenses-inventory.md) y [`docs/licenses-inventory.json`](../docs/licenses-inventory.json).

**Origen de los textos:** copiados de SPDX license-list-data el 2026-12-27 (los textos de MIT/ISC contienen los marcadores genéricos `<year>`/`<copyright holders>`; los titulares concretos se listan por paquete en `THIRD_PARTY_NOTICES.md`).

## Licencias en revisión (aviso y URL)

Los paquetes identificados como `review` por `scripts/licenses-inventory.ts` no tienen su texto completo incrustado; consultar las URLs oficiales y la revisión legal/DJ pendiente:

| Licencia | Paquetes detectados (ámbito) | URL |
|---|---|---|
| LGPL-3.0-or-later | `@img/sharp-libvips-linux-x64@1.3.5` (runtime, opcional de `sharp`/Next.js) | https://www.gnu.org/licenses/lgpl-3.0.html |
| CC-BY-4.0 | `caniuse-lite@1.0.30001834` (runtime, cadena de Next.js) | https://creativecommons.org/licenses/by/4.0/ |
| MPL-2.0 | `@axe-core/playwright`, `axe-core`, `lightningcss`, `lightningcss-linux-x64-gnu` (desarrollo) | https://www.mozilla.org/en-US/MPL/2.0/ |
| EPL-2.0 | `elkjs@0.11.1` (desarrollo) | https://www.eclipse.org/legal/epl-2.0/ |

Si el artefacto de release incluye alguno de estos paquetes, añadir su texto íntegro y avisos antes de publicar (`BC-LIC-01`/`BC-REL-01`). Estado y decisiones externas pendientes en [`docs/legal-open-items.md`](../docs/legal-open-items.md).

## Regeneración

```bash
pnpm exec tsx scripts/licenses-inventory.ts
```

El comando regenera `THIRD_PARTY_NOTICES.md`, `docs/licenses-inventory.json`, `docs/licenses-inventory.md` y `licenses/FONT-NOTICES.md`. Devuelve `0` sin hallazgos, `1` si hay elementos `review` y `2` si hay `blocked`/`unknown` (actualmente `1` por los hallazgos `review`; 0 bloqueados y 0 desconocidos).
