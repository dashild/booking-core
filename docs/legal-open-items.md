# Cuestiones legales abiertas — BookingCore (`BC-LIC-01`)

> **Aviso:** documento de coordinación técnica, **no asesoramiento jurídico ni certificación de cumplimiento**. Separa lo que ya está resuelto técnicamente de lo que requiere decisión de Daljomar, revisión legal externa o ejecución de otro frente. Fecha: 2026-12-27.

## Resumen EN (breve)

Technical licensing work for BookingCore is ready: a reproducible dependency inventory (850 installed packages: 467 runtime / 383 development; 0 GPL/AGPL/UNKNOWN), complete `THIRD_PARTY_NOTICES.md` with full MIT/ISC/Apache-2.0/OFL-1.1 texts, per-package copyright/attribution notices when declared, font notices, `licenses/` standard texts and review-license URLs. Norte Barbería images have been replaced in commits `b98ba35`/`d8d7fa4` with BookingCore-declared own SVG/WebP/JPG illustrations (no Unsplash stock remains in the repository). **Still pending external decision/validation (not technical blockers):** legal holder/entity/NIF/address/jurisdiction and definitive `LICENSE`/EULA; legal review of EULA/legal texts/privacy/DPA/consumer/trademark/tax; formal authorship/assignment confirmation by Daljomar for original assets (logo/icons, Centro de estética, Norte Barbería SVG assets) and commit/release consolidation; legal review of LGPL `@img/sharp-libvips-linux-x64`, CC-BY-4.0 `caniuse-lite` and dev-only MPL-2.0/EPL-2.0 findings. See `docs/legal-open-items.md`, `THIRD_PARTY_NOTICES.md`, `docs/asset-provenance.md` and `LICENSE-DRAFT.md` (non-binding draft).

## A. Pendiente exclusivamente de decisión/validación externa

### 1. Titular, entidad legal y `LICENSE`/EULA definitivo
- **Decisión de Daljomar/legal:** identificar titular/licenciante, entidad legal (si procede), NIF, domicilio, país, correo de contacto, ley aplicable, jurisdicción, tribunales y régimen de consumo. **No se ha inventado entidad legal alguna.**
- Completar los marcadores de `LICENSE-DRAFT.md` (v0.1-draft): `[TITULAR/LICENCIANTE]`, `[NIF]`, `[DOMICILIO]`, `[PAÍS]`, `[CORREO DE CONTACTO]`, `[JURISDICCIÓN]`, `[LEY APLICABLE]`, `[TRIBUNALES]`, `[IMPORTE/LÍMITE DE RESPONSABILIDAD]`, `[PLAZO DE PREAVISO]`, `[PLAZO DE CONSERVACIÓN]`, `[VERSIÓN DE BOOKINGCORE]`, `[DOMINIO/SEDE/INSTALACIÓN]`, `[RÉGIMEN DE CONSUMO]`, prevalencia lingüística ES/EN, régimen fiscal y edición licenciada a terceros.
- **Revisión jurídica profesional externa** del EULA/licencia propietaria, condiciones comerciales, política de privacidad, términos, cookies, aviso legal, textos de consentimiento ES/EN, DPA con proveedores/subencargados, consumo, marcas y fiscalidad/facturación.
- **Aprobación expresa de Daljomar** y publicación del `LICENSE`/EULA definitivo. `LICENSE-DRAFT.md` es un **borrador no vinculante** y no concede derechos hasta esa aprobación.

### 2. Imágenes Norte Barbería (`public/images/barber/`) y assets propios
- **Estado actual (2026-12-27, commit `b98ba35`):** todas las imágenes de `public/images/barber/` se han sustituido por ilustraciones SVG propias generadas para BookingCore y derivados WebP/JPG (`hero.svg`, `chair.svg`, `fade.svg`, `beard.svg`, `beard-tall.svg`, `tools.svg`, `cut.svg`, `barber.svg`, `shave.svg`, `og.svg`, `logo.svg` y derivados). **Ya no hay stock Unsplash en el repositorio**; manifiesto, `/creditos` y textos legales ES/EN usan solo recursos propios.
- **Decisión/confirmación pendiente:** Daljomar debe confirmar formalmente autoría/cesión de estos assets a favor de BookingCore (sin inventar autor individual ni entidad legal) y consolidar la sustitución en commit/release. Hasta esa confirmación y la revisión legal, no se certifican como assets propios definitivos ni se comercializa la plantilla. Criterios en `docs/asset-provenance.md`.
- **No comercializar** la plantilla con stock de terceros sin derecho de redistribución documentado.

### 3. Revisión legal de hallazgos de licencias (`review`)
- **LGPL-3.0-or-later — `@img/sharp-libvips-linux-x64@1.3.5` (runtime, opcional de `sharp`/Next.js):** confirmar si el binario se distribuye en el release y obligaciones LGPL aplicables (avisos, código fuente/oferta de relink); valorar excluir el binario/desactivar optimización de imágenes si no se acepta. Texto/URL: https://www.gnu.org/licenses/lgpl-3.0.html
- **CC-BY-4.0 — `caniuse-lite@1.0.30001834` (runtime, cadena de Next.js):** si el dataset se redistribuye, conservar atribución (autoría declarada: Ben Briggs; licencia y URL; indicar cambios). Texto/URL: https://creativecommons.org/licenses/by/4.0/
- **MPL-2.0 — `@axe-core/playwright`, `axe-core`, `lightningcss`, `lightningcss-linux-x64-gnu` (desarrollo):** conservar avisos/licencia de archivos MPL si se redistribuyen; confirmar que no hay modificaciones propias sin cumplir MPL. URL: https://www.mozilla.org/en-US/MPL/2.0/
- **EPL-2.0 — `elkjs@0.11.1` (desarrollo):** confirmar uso sólo en build/pruebas y conservar avisos si se distribuye. URL: https://www.eclipse.org/legal/epl-2.0/
- **No se detectan** GPL/AGPL/UNLICENSED ni licencias `UNKNOWN/REVISAR` en el inventario actual (0 bloqueadas, 0 desconocidas). Si el release incorpora estos paquetes en el artefacto distribuido, añadir textos íntegros y avisos antes de publicar (`BC-LIC-01`/`BC-REL-01`).

### 4. Autoría y cesión formal de assets propios
Daljomar debe confirmar y dejar constancia documental de autoría/cesión (sin inventar autor individual ni entidad):
- Logotipo/iconos/favicon derivados de `src/app/icon.svg` y `public/images/barber/logo.svg` (original declarado de la plantilla BookingCore).
- 14 SVG + derivados WebP/JPG de `public/images/estetica/` (creados en el frente de plantillas; `src/templates/centro-estetica/manifest.ts` los declara propios).
- Nuevos SVG + derivados WebP/JPG de `public/images/barber/` (sustitución observada; ver punto A.2).
- Fuentes: derechos OFL documentados y metadatos de autoría verificados contra `google/fonts`; queda la validación legal/DJ de los avisos y su distribución junto a las fuentes.

### 5. Textos legales y cumplimiento público
- Validación legal ES/EN de `/creditos` (incluye avisos OFL y créditos de plantilla), aviso legal, privacidad, cookies, términos y textos de consentimiento; alineación con `LICENSE-DRAFT.md` y `docs/commercial-policy.md` (coordinación Dolores/Trinidad/legal).
- Validación de marcas ficticias («Norte Barbería», «Lumbre Estética») y de cualquier marca/denominación comercial real.

## B. Resuelto técnicamente (no requiere decisión externa para existir)

- **Inventario reproducible:** `scripts/licenses-inventory.ts` + `scripts/lib/licenses-inventory.ts` (sin dependencias nuevas; lectura de `package.json`, `pnpm-lock.yaml` y `node_modules`, salida JSON/Markdown determinista). Resultado actual: **850 paquetes instalados (467 runtime / 383 desarrollo)**; runtime 465 permisivas + 2 review; desarrollo 378 permisivas + 5 review; **0 blocked / 0 unknown**; código de salida `1` esperado por hallazgos `review`.
- **`THIRD_PARTY_NOTICES.md`:** inventario separado runtime/dev (directas y transitivas), avisos de copyright/atribución por paquete cuando constan en `package.json` (`author`/`copyright`) o `LICENSE` (sin inventar titulares; indica paquetes sin aviso explícito), textos completos **MIT, ISC, Apache-2.0 y OFL-1.1**, tabla de licencias `review` con URL/aviso, referencias de otras licencias permisivas, componentes destacados (Dashild/CalendarKit MIT, Better Auth, next-intl, Nodemailer, Prisma Apache-2.0, Next/React, `pdf-lib`/`@pdf-lib/fontkit` MIT) y estado de assets (Norte/Centro propios declarados, sin stock Unsplash; autoría/cesión formal pendiente).
- **Avisos OFL:** `licenses/OFL-1.1.txt` (texto íntegro), `licenses/FONT-NOTICES.md` (12 familias con diseñadores, copyright, origen y Reserved Font Names: Lato, Raleway, Playfair Display) y avisos incrustados en `THIRD_PARTY_NOTICES.md`.
- **Fuentes de informes:** Lato Regular OFL-1.1 embebida para PDF en `src/domain/reports/fonts/` con `OFL.txt` y `NOTICE.txt`; `pdf-lib@1.17.1` y `@pdf-lib/fontkit@1.1.1` MIT incluidos en inventario/notices.
- **Textos estándar:** `licenses/MIT.txt`, `licenses/ISC.txt`, `licenses/Apache-2.0.txt`, `licenses/OFL-1.1.txt` + índice `licenses/README.md`.
- **Procedencia de assets:** `docs/asset-provenance.md` documenta logos/iconos, 12 fuentes, sustitución de imágenes de Norte Barbería por ilustraciones propias (sin stock Unsplash en el repo; autoría/cesión formal pendiente), assets Centro de estética y estado de `LICENSE-DRAFT.md`.
- **Pruebas:** `tests/unit/licenses-inventory.test.ts` (9 pruebas: parseo lockfile/scopes, clasificación, códigos de salida, extracción de copyright, textos/avisos) en verde. El script se ejecuta con `pnpm exec tsx scripts/licenses-inventory.ts` (o `pnpm licenses:inventory`).

## C. Cambios sugeridos para `TODO.md` (lo actualiza Dolores)

- Mantener `BC-LIC-01` en **Pendiente** (no implementada), actualizando estado a: `THIRD_PARTY_NOTICES completo (textos MIT/ISC/Apache-2.0/OFL-1.1 + avisos copyright por paquete + licencias review URL), inventario reproducible actualizado (850 paquetes, 7 review, 0 blocked/unknown), licenses/ (textos MIT/ISC/Apache-2.0/OFL-1.1 + FONT-NOTICES), docs/asset-provenance + docs/legal-open-items; imágenes Norte sustituidas por ilustraciones propias declaradas BookingCore (sin Unsplash en repo); pendiente decisión/validación legal-DJ (titular/NIF/domicilio/jurisdicción/EULA), confirmación formal autoría/cesión assets y consolidación; revisar LGPL sharp-libvips/CC-BY caniuse-lite/MPL-EPL dev`.
- Nota de seguimiento de licencias: reflejar que los textos OFL están incluidos en `licenses/` y que quedan revisión legal/DJ, `LICENSE` definitivo y confirmación formal de autoría/cesión (no queda stock Unsplash pendiente en el repo); recuento de hallazgos `review` (7) y paquetes (850).

## D. Archivos relacionados

- [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md) · [`docs/licenses-inventory.md`](licenses-inventory.md) · [`docs/licenses-inventory.json`](licenses-inventory.json)
- [`licenses/README.md`](../licenses/README.md) · [`licenses/OFL-1.1.txt`](../licenses/OFL-1.1.txt) · [`licenses/FONT-NOTICES.md`](../licenses/FONT-NOTICES.md)
- [`docs/asset-provenance.md`](asset-provenance.md) · [`docs/demo-assets.md`](demo-assets.md) · [`LICENSE-DRAFT.md`](../LICENSE-DRAFT.md) · [`docs/commercial-policy.md`](commercial-policy.md)
- Scripts: [`scripts/licenses-inventory.ts`](../scripts/licenses-inventory.ts) · [`scripts/lib/licenses-inventory.ts`](../scripts/lib/licenses-inventory.ts) · [`tests/unit/licenses-inventory.test.ts`](../tests/unit/licenses-inventory.test.ts)
