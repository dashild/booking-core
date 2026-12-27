# Procedencia de assets y fuentes — BookingCore

> **Estado:** inventario técnico de procedencia para `BC-LIC-01`. No constituye dictamen legal ni certifica que todos los assets sean redistribuibles. Los puntos marcados **PENDIENTE** requieren aprobación de Daljomar, revisión legal y/o confirmación formal de autoría/cesión antes de comercializar o distribuir una plantilla.

- **Fecha de inventario:** 2026-12-27
- **Alcance:** assets estáticos versionados en `public/` y `src/app/` (iconos, imágenes, fuentes) y manifiestos de plantilla en `src/templates/`. No incluye `MediaAsset` subidos por cada negocio en tiempo de ejecución (responsabilidad del cliente/negocio, que debe disponer de derecho de uso sobre sus propias fotos).
- **Documentos relacionados:** [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md), [docs/licenses-inventory.md](licenses-inventory.md), [docs/demo-assets.md](demo-assets.md), [LICENSE-DRAFT.md](../LICENSE-DRAFT.md) (borrador no vinculante), [docs/legal-open-items.md](legal-open-items.md), [licenses/README.md](../licenses/README.md), `src/templates/README.md`, `TODO.md` (`BC-LIC-01`, `BC-TPL-01`).
- **Inventario de dependencias:** ver `docs/licenses-inventory.json` / `docs/licenses-inventory.md`, regenerable con `pnpm licenses:inventory` (o `pnpm exec tsx scripts/licenses-inventory.ts`).

## Resumen de estado

| Grupo | Origen | Licencia / derechos | Estado |
|---|---|---|---|
| Logotipo, iconos y favicon | Original de la plantilla BookingCore | Autoría declarada original en `docs/demo-assets.md`; cesión formal no documentada | **PENDIENTE de confirmación formal de autoría/cesión por Daljomar** |
| Fuentes WOFF2 (12 familias) | Google Fonts (`google/fonts`) | SIL Open Font License 1.1 (OFL-1.1) | **Texto OFL-1.1 y avisos incluidos en `licenses/` y `THIRD_PARTY_NOTICES.md`; pendiente validación legal/DJ y acompañar al paquete de fuentes** |
| Imágenes Norte Barbería (`public/images/barber/`) | Ilustraciones SVG propias (`hero.svg`, `chair.svg`, `fade.svg`, `beard.svg`, `beard-tall.svg`, `tools.svg`, `cut.svg`, `barber.svg`, `shave.svg`, `og.svg` y `logo.svg`) + derivados WebP/JPG generados para BookingCore | Origen y autoría **declarados BookingCore** (generadas para el proyecto); **sin stock Unsplash en el repositorio** | **PENDIENTE de confirmación formal de autoría/cesión por Daljomar y revisión legal**; no se certifica como asset propio definitivo hasta esa confirmación |
| Assets Centro de estética (`public/images/estetica/`) | Ilustraciones SVG propias convertidas a WebP/JPG, según manifiesto | Procedencia propia **declarada**; autoría/cesión individual no documentada | **PENDIENTE de confirmación formal de autoría/cesión por Daljomar** |
| Assets sin procedencia acreditable | — | — | Ninguno detectado actualmente; cualquier asset nuevo debe registrarse aquí |

## Logotipo, iconos y favicon

| Ruta | Descripción | Origen / autoría | Licencia / estado |
|---|---|---|---|
| `src/app/icon.svg` | Logotipo original: tijeras sobre fondo oscuro `#0b0b0c` con acento `#f59e0b` (marca ficticia Norte Barbería) | Original de la plantilla BookingCore; `docs/demo-assets.md` lo declara logotipo original | **PENDIENTE** confirmar autoría/cesión formal por Daljomar |
| `public/images/barber/logo.svg` | Copia del logotipo anterior para manifiesto de plantilla | Original de la plantilla; contenido SVG equivalente a `src/app/icon.svg` | **PENDIENTE** confirmar autoría/cesión formal por Daljomar |
| `public/icon-192.png` | Icono PWA 192×192 | Derivado del logotipo original | **PENDIENTE** confirmar autoría/cesión formal por Daljomar |
| `public/icon-512.png` | Icono PWA 512×512 | Derivado del logotipo original | **PENDIENTE** confirmar autoría/cesión formal por Daljomar |
| `public/icon-maskable-512.png` | Icono PWA maskable 512×512 | Derivado del logotipo original | **PENDIENTE** confirmar autoría/cesión formal por Daljomar |
| `public/favicon.ico` | Favicon multi-resolución | Derivado del logotipo original | **PENDIENTE** confirmar autoría/cesión formal por Daljomar |
| `src/app/apple-icon.png` | Icono Apple 180×180 | Derivado del SVG original (`docs/demo-assets.md`) | **PENDIENTE** confirmar autoría/cesión formal por Daljomar |

> **Nota de autoría:** el repositorio no registra un nombre de autor individual ni un documento de cesión para el logotipo/iconos; sí consta en `docs/demo-assets.md` que son creación original de la plantilla. Daljomar debe confirmar formalmente titularidad, autoría y cesión a favor del titular de BookingCore (sin inventar entidad legal) antes de vender la plantilla a terceros.

## Tipografías (WOFF2 servidas localmente)

Todas las fuentes se sirven desde `public/fonts/` sin peticiones a Google en tiempo de ejecución. Metadatos de familia, diseñadores y copyright verificados el **2026-12-27** contra `https://github.com/google/fonts/tree/main/ofl/<familia>/METADATA.pb`; las 12 familias declaran `license: "OFL"`.

| Fuente | Archivo(s) | Autoría / diseñadores | Copyright declarado (Google Fonts) | Licencia | Estado |
|---|---|---|---|---|---|
| Bebas Neue | `public/fonts/bebas-neue-latin.woff2` | Ryoichi Tsunekawa | Copyright 2019 The Bebas Neue Project Authors | OFL-1.1 | Texto OFL y aviso en `licenses/` y `THIRD_PARTY_NOTICES.md`; **PENDIENTE validación legal/DJ y distribución junto a las fuentes** |
| Manrope | `public/fonts/manrope-latin.woff2` | Mikhail Sharanda | Copyright 2019 The Manrope Project Authors | OFL-1.1 | Igual |
| Inter | `public/fonts/panel/inter-latin-400-700.woff2` | Rasmus Andersson | Copyright 2016 The Inter Project Authors | OFL-1.1 | Igual |
| Roboto | `public/fonts/panel/roboto-latin-400-700.woff2` | Christian Robertson, ParaType, Font Bureau | Copyright 2011 The Roboto Project Authors | OFL-1.1 | Igual |
| Open Sans | `public/fonts/panel/open-sans-latin-400-700.woff2` | Steve Matteson | Copyright 2020 The Open Sans Project Authors | OFL-1.1 | Igual |
| Lato | `public/fonts/panel/lato-latin-400.woff2`, `public/fonts/panel/lato-latin-700.woff2` | Łukasz Dziedzic | Copyright (c) 2011-2015 by tyPoland Lukasz Dziedzic (http://www.typoland.com/), Reserved Font Name "Lato" | OFL-1.1 | Igual; **respetar Reserved Font Name "Lato"** |
| Montserrat | `public/fonts/panel/montserrat-latin-400-700.woff2` | Julieta Ulanovsky, Sol Matas, Juan Pablo del Peral, Jacques Le Bailly | Copyright 2011 The Montserrat Project Authors | OFL-1.1 | Igual |
| Poppins | `public/fonts/panel/poppins-latin-400.woff2`, `public/fonts/panel/poppins-latin-700.woff2` | Indian Type Foundry, Jonny Pinhorn, Ninad Kale | Copyright 2020 The Poppins Project Authors | OFL-1.1 | Igual |
| Raleway | `public/fonts/panel/raleway-latin-400-700.woff2` | Matt McInerney, Pablo Impallari, Rodrigo Fuenzalida | Copyright 2010 The Raleway Project Authors (impallari@gmail.com), Reserved Font Name "Raleway" | OFL-1.1 | Igual; **respetar Reserved Font Name "Raleway"** |
| Nunito | `public/fonts/panel/nunito-latin-400-700.woff2` | Vernon Adams, Cyreal, Jacques Le Bailly | Copyright 2014 The Nunito Project Authors | OFL-1.1 | Igual |
| Oswald | `public/fonts/panel/oswald-latin-400-700.woff2` | Vernon Adams, Kalapi Gajjar, Cyreal | Copyright 2016 The Oswald Project Authors | OFL-1.1 | Igual |
| Playfair Display | `public/fonts/panel/playfair-display-latin-400-700.woff2` | Claus Eggers Sørensen | Copyright 2017 The Playfair Display Project Authors, Reserved Font Name "Playfair Display" | OFL-1.1 | Igual; **respetar Reserved Font Name "Playfair Display"** |

- **Texto íntegro OFL-1.1:** `licenses/OFL-1.1.txt` (también incrustado en `THIRD_PARTY_NOTICES.md`).
- **Avisos de copyright/Reserved Font Names de las 12 familias:** `licenses/FONT-NOTICES.md`.
- **Pendientes OFL (`BC-LIC-01`):**
  - [x] Texto íntegro OFL-1.1 y avisos de copyright/Reserved Font Names incorporados en `licenses/` y `THIRD_PARTY_NOTICES.md`.
  - [ ] Validación legal/DJ de los avisos OFL.
  - [ ] Distribuir el texto OFL y los avisos junto con las fuentes en el paquete de release (o en `public/fonts/` si legal lo exige).
  - [ ] Si se modifican o renombran archivos/subconjuntos, no usar los Reserved Font Names sin revisar OFL.
  - [ ] La página `/creditos` solo cita Bebas Neue/Manrope y menciona el resto de familias del panel; ampliar textos legales ES/EN en `BC-LIC-01`/`BC-DOC-01` si se requiere aviso público completo (coordinación con Dolores/Trinidad).

## Imágenes Norte Barbería — estado de sustitución

**Histórico (origen original):** los 9 archivos WebP y `og.jpg` de `public/images/barber/` eran originalmente stock de **Unsplash** (`https://unsplash.com/license`). Esa licencia permite uso comercial en la demo sin atribución obligatoria, pero no acredita derecho de redistribución dentro de una plantilla comercial; por eso `BC-LIC-01` exige sustituirlas por assets propios, encargados o con licencia explícita de redistribución, documentando autoría/licencia.

**Estado actual (2026-12-27, working tree sin commit):** todas las imágenes de `public/images/barber/` se han sustituido por ilustraciones SVG propias generadas para BookingCore y derivados WebP/JPG; **ya no hay stock Unsplash en el repositorio**. `src/templates/norte-barberia/manifest.ts` usa `beard-tall-1000.webp` en filosofía y `credit: { href: "/creditos", labelKey: "footer.photos" }`; `src/app/creditos/page.tsx` muestra solo recursos propios de plantilla y créditos y textos legales ES/EN ya no mencionan Unsplash. El origen y la autoría se declaran de BookingCore (generadas para el proyecto), sin autoría individual ni cesión formal documentada; queda **pendiente confirmación formal de autoría/cesión por Daljomar y revisión legal** antes de comercializar.

| Origen SVG propio | Derivados | Estado |
|---|---|---|
| `public/images/barber/hero.svg` | `hero-800.webp`, `hero-1600.webp` | Origen/autoría declarados BookingCore; **pendiente confirmación formal autoría/cesión** |
| `public/images/barber/og.svg` | `og.jpg` | Origen/autoría declarados BookingCore; **pendiente confirmación formal autoría/cesión** |
| `public/images/barber/barber.svg` | `barber-1000.webp` | Origen/autoría declarados BookingCore; **pendiente confirmación formal autoría/cesión** |
| `public/images/barber/beard.svg` | `beard-1000.webp` | Origen/autoría declarados BookingCore; **pendiente confirmación formal autoría/cesión** |
| `public/images/barber/beard-tall.svg` | `beard-tall-1000.webp` | Origen/autoría declarados BookingCore; **pendiente confirmación formal autoría/cesión** |
| `public/images/barber/chair.svg` | `chair-1000.webp` | Origen/autoría declarados BookingCore; **pendiente confirmación formal autoría/cesión** |
| `public/images/barber/cut.svg` | `cut-1000.webp` | Origen/autoría declarados BookingCore; **pendiente confirmación formal autoría/cesión** |
| `public/images/barber/fade.svg` | `fade-1000.webp` | Origen/autoría declarados BookingCore; **pendiente confirmación formal autoría/cesión** |
| `public/images/barber/shave.svg` | `shave-1000.webp` | Origen/autoría declarados BookingCore; **pendiente confirmación formal autoría/cesión** |
| `public/images/barber/tools.svg` | `tools-1000.webp` | Origen/autoría declarados BookingCore; **pendiente confirmación formal autoría/cesión** |
| `public/images/barber/logo.svg` | — | Logotipo propio de plantilla; **pendiente confirmación formal autoría/cesión** |

- **No se marcan como assets propios certificados** hasta que Daljomar confirme autoría/cesión y se consolide en commit/release; ya no existe dependencia de stock Unsplash en el repositorio.
- **Checklist de cierre de assets Norte:**
  - [x] Assets propios en el árbol de trabajo (SVG fuente + derivados WebP/JPG); sin fotos de stock de terceros ni referencias a Unsplash en `public/images/barber/` y manifiesto.
  - [x] Fuentes editables (SVG) conservadas en el repositorio y `og.jpg` compuesto desde assets propios.
  - [x] Sin URLs/metadatos de terceros (stock/EXIF) y créditos `/creditos`/textos legales ES/EN actualizados a recursos propios.
  - [ ] Confirmación formal de autoría/cesión por Daljomar y revisión legal (sin inventar autor individual ni entidad).
  - [ ] Consolidación en commit/release y verificación de pruebas de plantilla/assets (`tests/unit/templates.test.ts`, E2E/axe por plantilla).

## Assets Centro de estética (`public/images/estetica/`)

Creados durante `BC-TPL-01`/`BC-DEMO-01` como ilustraciones SVG propias convertidas a WebP/JPG; `src/templates/centro-estetica/manifest.ts` declara «Assets propios (SVG/WebP) creados para BookingCore… sin fotografías de terceros». Procedencia declarada propia; **autoría individual y cesión/confirmación formal por Daljomar pendientes** (no consta documento de autoría/cesión en el repositorio).

| Origen SVG | Derivados | Uso (manifiesto) | Origen / licencia | Estado |
|---|---|---|---|---|
| `public/images/estetica/logo.svg` | — | Logotipo plantilla (marca ficticia «Lumbre Estética») | Creación propia declarada para BookingCore | **PENDIENTE confirmación formal de autoría/cesión por Daljomar** |
| `public/images/estetica/hero.svg` | `hero-800.webp`, `hero-1600.webp` | Hero | Creación propia declarada para BookingCore | **PENDIENTE confirmación formal de autoría/cesión** |
| `public/images/estetica/facial.svg` | `facial-1000.webp` | Galería | Creación propia declarada para BookingCore | **PENDIENTE confirmación formal de autoría/cesión** |
| `public/images/estetica/nails.svg` | `nails-1000.webp` | Galería | Creación propia declarada para BookingCore | **PENDIENTE confirmación formal de autoría/cesión** |
| `public/images/estetica/makeup.svg` | `makeup-1000.webp` | Galería | Creación propia declarada para BookingCore | **PENDIENTE confirmación formal de autoría/cesión** |
| `public/images/estetica/massage.svg` | `massage-1000.webp` | Galería | Creación propia declarada para BookingCore | **PENDIENTE confirmación formal de autoría/cesión** |
| `public/images/estetica/hair.svg` | `hair-1000.webp` | Galería | Creación propia declarada para BookingCore | **PENDIENTE confirmación formal de autoría/cesión** |
| `public/images/estetica/lounge.svg` | `lounge-1000.webp` | Galería | Creación propia declarada para BookingCore | **PENDIENTE confirmación formal de autoría/cesión** |
| `public/images/estetica/ritual.svg` | `ritual-1000.webp` | Filosofía | Creación propia declarada para BookingCore | **PENDIENTE confirmación formal de autoría/cesión** |
| `public/images/estetica/calm.svg` | `calm-1000.webp` | Filosofía | Creación propia declarada para BookingCore | **PENDIENTE confirmación formal de autoría/cesión** |
| `public/images/estetica/interior.svg` | `interior-800.webp` | Localización | Creación propia declarada para BookingCore | **PENDIENTE confirmación formal de autoría/cesión** |
| `public/images/estetica/detail.svg` | `detail-1000.webp` | Localización | Creación propia declarada para BookingCore | **PENDIENTE confirmación formal de autoría/cesión** |
| `public/images/estetica/products.svg` | `products-1000.webp` | Localización | Creación propia declarada para BookingCore | **PENDIENTE confirmación formal de autoría/cesión** |
| `public/images/estetica/og.svg` | `og.jpg` | Imagen Open Graph 1200×630 | Creación propia declarada para BookingCore | **PENDIENTE confirmación formal de autoría/cesión** |

- Los archivos SVG fuente se conservan junto a los derivados; útiles como evidencia de autoría y para regenerar tamaños.
- La autoría individual no consta documentalmente en el repositorio; el frente de plantillas (Francisco/equipo BookingCore según encargo) y Daljomar deben confirmar autoría y cesión a favor de BookingCore antes de comercializar.

## Estado de `LICENSE-DRAFT.md`

- **Documento:** `LICENSE-DRAFT.md`, versión **0.1-draft**, fecha 27 de diciembre de 2026.
- **Naturaleza:** borrador **no vinculante** de licencia/EULA comercial; **no constituye licencia efectiva ni asesoramiento jurídico**, no concede derechos de uso y no debe publicarse ni invocarse contractualmente hasta revisión legal y aprobación expresa de Daljomar. BookingCore no es open source salvo decisión expresa del titular.
- **Marcadores pendientes de decisión externa (no inventar):** `[TITULAR/LICENCIANTE]`, `[NIF]`, `[DOMICILIO]`, `[PAÍS]`, `[CORREO DE CONTACTO]`, `[JURISDICCIÓN]`, `[LEY APLICABLE]`, `[TRIBUNALES]`, `[IMPORTE/LÍMITE DE RESPONSABILIDAD]`, `[PLAZO DE PREAVISO]`, `[PLAZO DE CONSERVACIÓN]`, `[VERSIÓN DE BOOKINGCORE]`, `[DOMINIO/SEDE/INSTALACIÓN]`, `[RÉGIMEN DE CONSUMO]`, prevalencia lingüística ES/EN, régimen fiscal y edición licenciada a terceros.
- **Estado:** pendiente de revisión jurídica profesional externa y aprobación de Daljomar para crear el `LICENSE`/EULA definitivo (`BC-LIC-01`). Este inventario no fija entidad legal ni titular.

## Assets sin procedencia acreditable y política futura

- **Estado actual:** todos los assets estáticos inventariados tienen origen identificado o declarado (original de plantilla, OFL y creaciones propias declaradas para BookingCore; Norte Barbería ya usa ilustraciones propias sin stock de terceros). No hay archivos de imagen/fuente sin procedencia detectados fuera de `public/`, `src/app/` y `src/templates/`.
- **Regla:** cualquier asset nuevo (imagen, SVG, icono, fuente, plantilla o sonido) debe añadirse a este documento con ruta, autor, licencia y estado antes de entrar en un release comercial.
- **Prohibido sin licencia explícita de redistribución:** fotos de stock (incluido Unsplash), fuentes sin OFL/licencia compatible, iconos copiados de terceros, capturas de marcas reales o datos de negocios reales.
- **Marcas ficticias:** «Norte Barbería», «Lumbre Estética», teléfonos, correos y direcciones de los seeds son datos de ejemplo (`docs/demo-assets.md`); deben sustituirse por los datos reales del cliente antes de publicar.
- **`MediaAsset` de negocio:** las imágenes subidas por el cliente quedan fuera de este inventario; el contrato/EULA y la configuración del panel deben recordar que el negocio garantiza derechos de uso sobre sus propios contenidos.
- Si un asset no puede acreditarse, marcarlo como **PENDIENTE de sustitución** y no incluirlo en el paquete comercial hasta resolverlo (`BC-LIC-01`, `BC-REL-01`).

## Checklist pendiente para cierre de `BC-LIC-01`

- [ ] Revisión legal/DJ de `LICENSE-DRAFT.md` y publicación de `LICENSE`/EULA definitivo.
- [ ] Aprobar `THIRD_PARTY_NOTICES.md` y `licenses/` (textos completos MIT/ISC/Apache-2.0/OFL-1.1 y avisos por paquete; ver `docs/legal-open-items.md`).
- [x] Texto OFL-1.1 completo y avisos de copyright/Reserved Font Names de las 12 fuentes incorporados en `licenses/OFL-1.1.txt`, `licenses/FONT-NOTICES.md` y `THIRD_PARTY_NOTICES.md`.
- [ ] Distribuir OFL/avisos junto a las fuentes y actualizar créditos públicos ES/EN cuando se aprueben los textos definitivos (coordinación Dolores/Trinidad).
- [ ] Confirmar autoría/cesión formal por Daljomar de: logotipo/iconos/favicon, assets Centro de estética y SVG/imágenes propios de Norte Barbería.
- [x] Sustituir las imágenes de Norte Barbería por assets propios sin stock Unsplash en el repositorio (SVG fuente + derivados WebP/JPG) y actualizar manifiesto/`/creditos`/textos legales ES/EN.
- [ ] Consolidar la sustitución en commit/release y revisar legalmente la procedencia declarada antes de comercializar.
- [ ] Revisar hallazgos del inventario: LGPL `@img/sharp-libvips-linux-x64`, CC-BY `caniuse-lite` (atribución si se redistribuye), MPL `axe-core`/`@axe-core/playwright`/`lightningcss` y EPL `elkjs` en herramientas de desarrollo.
