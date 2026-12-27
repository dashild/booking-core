# Procedencia de assets y fuentes — BookingCore

> **Estado:** inventario técnico de procedencia para `BC-LIC-01`. No constituye dictamen legal ni certifica que todos los assets sean redistribuibles. Los puntos marcados **PENDIENTE** requieren aprobación de Daljomar, revisión legal y/o sustitución antes de comercializar o distribuir una plantilla.

- **Fecha de inventario:** 2026-12-27
- **Alcance:** assets estáticos versionados en `public/` y `src/app/` (iconos, imágenes, fuentes) y manifiestos de plantilla en `src/templates/`. No incluye `MediaAsset` subidos por cada negocio en tiempo de ejecución (responsabilidad del cliente/negocio, que debe disponer de derecho de uso sobre sus propias fotos).
- **Documentos relacionados:** `THIRD_PARTY_NOTICES.md`, `docs/licenses-inventory.md`, `docs/demo-assets.md`, `LICENSE-DRAFT.md` (borrador no vinculante), `src/templates/README.md`, `TODO.md` (`BC-LIC-01`, `BC-TPL-01`).
- **Inventario de dependencias:** ver `docs/licenses-inventory.json` / `docs/licenses-inventory.md`, regenerable con `pnpm licenses:inventory` (o `pnpm exec tsx scripts/licenses-inventory.ts`).

## Resumen de estado

| Grupo | Origen | Licencia / derechos | Estado |
|---|---|---|---|
| Logotipo, iconos y favicon | Original de la plantilla BookingCore | Propiedad de BookingCore / plantilla (autoría declarada en `docs/demo-assets.md`) | **Válido para demo; PENDIENTE registrar evidencia de autoría/cesión individual** |
| Fuentes WOFF2 (12 familias) | Google Fonts (`google/fonts`) | SIL Open Font License 1.1 (OFL-1.1) | **Uso permitido; PENDIENTE incluir texto OFL y avisos completos** |
| Fotografías Norte Barbería (`public/images/barber/*.webp`, `og.jpg`) | Stock Unsplash (y composición derivada) | Unsplash License | **PENDIENTE sustituir por fotos propias/licenciadas para plantilla comercial** |
| Assets Centro de estética (`public/images/estetica/`) | Ilustraciones SVG propias convertidas a WebP/JPG, según manifiesto | Original de BookingCore (creación propia declarada) | **Procedencia declarada propia; PENDIENTE confirmar autoría/cesión y conservar fuentes SVG** |
| Assets sin procedencia acreditable | — | — | Ninguno detectado actualmente; cualquier asset nuevo debe registrarse aquí |

## Logotipo, iconos y favicon

| Ruta | Descripción | Origen / autoría | Licencia / estado |
|---|---|---|---|
| `src/app/icon.svg` | Logotipo original: tijeras sobre fondo oscuro `#0b0b0c` con acento `#f59e0b` (marca ficticia Norte Barbería) | Original de la plantilla BookingCore; `docs/demo-assets.md` lo declara logotipo original | Propiedad de BookingCore/plantilla. **PENDIENTE** conservar evidencia de autoría individual/cesión si comercializa a terceros |
| `public/images/barber/logo.svg` | Copia del logotipo anterior para manifiesto de plantilla | Original de la plantilla; contenido SVG equivalente a `src/app/icon.svg` | Igual que `src/app/icon.svg` |
| `public/icon-192.png` | Icono PWA 192×192 | Derivado del logotipo original | Igual que el logotipo |
| `public/icon-512.png` | Icono PWA 512×512 | Derivado del logotipo original | Igual que el logotipo |
| `public/icon-maskable-512.png` | Icono PWA maskable 512×512 | Derivado del logotipo original | Igual que el logotipo |
| `public/favicon.ico` | Favicon multi-resolución | Derivado del logotipo original | Igual que el logotipo |
| `src/app/apple-icon.png` | Icono Apple 180×180 | Derivado del SVG original (`docs/demo-assets.md`) | Igual que el logotipo |

> **Nota de autoría:** el repositorio no registra un nombre de autor individual ni un documento de cesión para el logotipo/iconos; sí consta en `docs/demo-assets.md` que son creación original de la plantilla. Antes de vender la plantilla a terceros, Daljomar debe confirmar titularidad y guardar evidencia de autoría/cesión.

## Tipografías (WOFF2 servidas localmente)

Todas las fuentes se sirven desde `public/fonts/` sin peticiones a Google en tiempo de ejecución. Metadatos de familia, diseñadores y copyright verificados el **2026-12-27** contra `https://github.com/google/fonts/tree/main/ofl/<familia>/METADATA.pb`; las 12 familias declaran `license: "OFL"`.

| Fuente | Archivo(s) | Autoría / diseñadores | Copyright declarado (Google Fonts) | Licencia | Estado |
|---|---|---|---|---|---|
| Bebas Neue | `public/fonts/bebas-neue-latin.woff2` | Ryoichi Tsunekawa | Copyright 2019 The Bebas Neue Project Authors (https://github.com/dharmatype/Bebas-Neue) | OFL-1.1 | Uso permitido; **PENDIENTE texto OFL completo y aviso en repo/distribución** |
| Manrope | `public/fonts/manrope-latin.woff2` | Mikhail Sharanda | Copyright 2019 The Manrope Project Authors (https://github.com/googlefonts/manrope) | OFL-1.1 | Uso permitido; **PENDIENTE texto OFL completo y aviso** |
| Inter | `public/fonts/panel/inter-latin-400-700.woff2` | Rasmus Andersson | Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter) | OFL-1.1 | Uso permitido; **PENDIENTE texto OFL completo y aviso** |
| Roboto | `public/fonts/panel/roboto-latin-400-700.woff2` | Christian Robertson, ParaType, Font Bureau | Copyright 2011 The Roboto Project Authors (https://github.com/googlefonts/roboto-classic) | OFL-1.1 | Uso permitido; **PENDIENTE texto OFL completo y aviso** |
| Open Sans | `public/fonts/panel/open-sans-latin-400-700.woff2` | Steve Matteson | Copyright 2020 The Open Sans Project Authors (https://github.com/googlefonts/opensans) | OFL-1.1 | Uso permitido; **PENDIENTE texto OFL completo y aviso** |
| Lato | `public/fonts/panel/lato-latin-400.woff2`, `public/fonts/panel/lato-latin-700.woff2` | Łukasz Dziedzic | Copyright (c) 2011-2015 by tyPoland Lukasz Dziedzic (http://www.typoland.com/) with Reserved Font Name "Lato". Licensed under SIL OFL 1.1 | OFL-1.1 | Uso permitido; **PENDIENTE texto OFL completo y aviso; respetar Reserved Font Name "Lato"** |
| Montserrat | `public/fonts/panel/montserrat-latin-400-700.woff2` | Julieta Ulanovsky, Sol Matas, Juan Pablo del Peral, Jacques Le Bailly | Copyright 2011 The Montserrat Project Authors (https://github.com/JulietaUla/Montserrat) | OFL-1.1 | Uso permitido; **PENDIENTE texto OFL completo y aviso** |
| Poppins | `public/fonts/panel/poppins-latin-400.woff2`, `public/fonts/panel/poppins-latin-700.woff2` | Indian Type Foundry, Jonny Pinhorn, Ninad Kale | Copyright 2020 The Poppins Project Authors (https://github.com/itfoundry/Poppins) | OFL-1.1 | Uso permitido; **PENDIENTE texto OFL completo y aviso** |
| Raleway | `public/fonts/panel/raleway-latin-400-700.woff2` | Matt McInerney, Pablo Impallari, Rodrigo Fuenzalida | Copyright 2010 The Raleway Project Authors (impallari@gmail.com), with Reserved Font Name "Raleway" | OFL-1.1 | Uso permitido; **PENDIENTE texto OFL completo y aviso; respetar Reserved Font Name "Raleway"** |
| Nunito | `public/fonts/panel/nunito-latin-400-700.woff2` | Vernon Adams, Cyreal, Jacques Le Bailly | Copyright 2014 The Nunito Project Authors (https://github.com/googlefonts/nunito) | OFL-1.1 | Uso permitido; **PENDIENTE texto OFL completo y aviso** |
| Oswald | `public/fonts/panel/oswald-latin-400-700.woff2` | Vernon Adams, Kalapi Gajjar, Cyreal | Copyright 2016 The Oswald Project Authors (https://github.com/googlefonts/OswaldFont) | OFL-1.1 | Uso permitido; **PENDIENTE texto OFL completo y aviso** |
| Playfair Display | `public/fonts/panel/playfair-display-latin-400-700.woff2` | Claus Eggers Sørensen | Copyright 2017 The Playfair Display Project Authors (https://github.com/clauseggers/Playfair-Display), with Reserved Font Name "Playfair Display" | OFL-1.1 | Uso permitido; **PENDIENTE texto OFL completo y aviso; respetar Reserved Font Name "Playfair Display"** |

**Pendientes OFL (`BC-LIC-01`):**

- [ ] Incluir el texto íntegro de SIL Open Font License 1.1 (https://openfontlicense.org / https://scripts.sil.org/OFL) junto a las fuentes o en el paquete de distribución.
- [ ] Conservar los avisos de copyright y Reserved Font Names de la tabla (especialmente Lato, Raleway y Playfair Display).
- [ ] Si se modifican o renombran los archivos/subconjuntos, no usar los Reserved Font Names sin revisar OFL.
- [ ] La página `/creditos` solo cita Bebas Neue/Manrope y menciona el resto de familias del panel; ampliar textos legales ES/EN en `BC-LIC-01`/`BC-DOC-01` si se requiere aviso público completo (coordinación con Dolores/Trinidad).

## Fotografías Norte Barbería (stock Unsplash)

Origen: recursos de stock de **Unsplash** (ver `docs/demo-assets.md`). Licencia: [Unsplash License](https://unsplash.com/license) — permite uso comercial y modificación sin atribución obligatoria, pero **no permite vender copias sin modificar ni compilar fotos para crear un servicio similar**. No representan al equipo ni a clientes reales.

| Archivo | Uso actual | Origen | Licencia | Estado para plantilla comercial |
|---|---|---|---|---|
| `public/images/barber/hero-1600.webp` | Portada/hero | Foto stock Unsplash | Unsplash License | **PENDIENTE sustituir por foto propia/licenciada con derecho de redistribución** |
| `public/images/barber/hero-800.webp` | Hero responsive/ubicación | Derivada de `hero-1600.webp` | Unsplash License | **PENDIENTE sustituir** |
| `public/images/barber/barber-1000.webp` | Equipo/galería | Foto stock Unsplash | Unsplash License | **PENDIENTE sustituir** |
| `public/images/barber/beard-1000.webp` | Filosofía | Foto stock Unsplash | Unsplash License | **PENDIENTE sustituir** |
| `public/images/barber/cut-1000.webp` | Galería | Foto stock Unsplash | Unsplash License | **PENDIENTE sustituir** |
| `public/images/barber/fade-1000.webp` | Galería | Foto stock Unsplash | Unsplash License | **PENDIENTE sustituir** |
| `public/images/barber/shave-1000.webp` | Galería/filosofía | Foto stock Unsplash | Unsplash License | **PENDIENTE sustituir** |
| `public/images/barber/chair-1000.webp` | Galería/localización | Foto stock Unsplash | Unsplash License | **PENDIENTE sustituir** |
| `public/images/barber/tools-1000.webp` | Galería/localización | Foto stock Unsplash | Unsplash License | **PENDIENTE sustituir** |
| `public/images/barber/og.jpg` | Imagen Open Graph 1200×630 | Composición de demo a partir de `hero-1600.webp` + texto de marca | Derivada de Unsplash | **PENDIENTE sustituir junto con la foto origen** |

> **Riesgo:** la Unsplash License es válida para la demo, pero el uso de stock de terceros dentro de una **plantilla comercial redistribuible** no está acreditado como derecho de redistribución. `BC-LIC-01` exige sustituirlas por fotografías propias, encargadas o con licencia explícita de redistribución y documentar autoría/licencia. Hasta entonces, **no distribuir la plantilla Norte Barbería como producto comercial** con estas fotos.

## Assets Centro de estética (`public/images/estetica/`)

Creados durante `BC-TPL-01`/`BC-DEMO-01` como ilustraciones SVG propias convertidas a WebP y JPG; `src/templates/centro-estetica/manifest.ts` declara «Assets propios (SVG/WebP) creados para BookingCore… sin fotografías de terceros». Procedencia declarada propia; no se ha verificado autoría individual ni cesión documental en el repositorio.

| Origen SVG | Derivados | Uso (manifiesto) | Origen / licencia | Estado |
|---|---|---|---|---|
| `public/images/estetica/logo.svg` | — | Logotipo plantilla (marca ficticia «Lumbre Estética») | Creación propia para BookingCore (declarada) | **PENDIENTE confirmar autoría/cesión y conservar evidencia** |
| `public/images/estetica/hero.svg` | `hero-800.webp`, `hero-1600.webp` | Hero | Creación propia para BookingCore (declarada) | **PENDIENTE confirmar autoría/cesión** |
| `public/images/estetica/facial.svg` | `facial-1000.webp` | Galería | Creación propia para BookingCore (declarada) | **PENDIENTE confirmar autoría/cesión** |
| `public/images/estetica/nails.svg` | `nails-1000.webp` | Galería | Creación propia para BookingCore (declarada) | **PENDIENTE confirmar autoría/cesión** |
| `public/images/estetica/makeup.svg` | `makeup-1000.webp` | Galería | Creación propia para BookingCore (declarada) | **PENDIENTE confirmar autoría/cesión** |
| `public/images/estetica/massage.svg` | `massage-1000.webp` | Galería | Creación propia para BookingCore (declarada) | **PENDIENTE confirmar autoría/cesión** |
| `public/images/estetica/hair.svg` | `hair-1000.webp` | Galería | Creación propia para BookingCore (declarada) | **PENDIENTE confirmar autoría/cesión** |
| `public/images/estetica/lounge.svg` | `lounge-1000.webp` | Galería | Creación propia para BookingCore (declarada) | **PENDIENTE confirmar autoría/cesión** |
| `public/images/estetica/ritual.svg` | `ritual-1000.webp` | Filosofía | Creación propia para BookingCore (declarada) | **PENDIENTE confirmar autoría/cesión** |
| `public/images/estetica/calm.svg` | `calm-1000.webp` | Filosofía | Creación propia para BookingCore (declarada) | **PENDIENTE confirmar autoría/cesión** |
| `public/images/estetica/interior.svg` | `interior-800.webp` | Localización | Creación propia para BookingCore (declarada) | **PENDIENTE confirmar autoría/cesión** |
| `public/images/estetica/detail.svg` | `detail-1000.webp` | Localización | Creación propia para BookingCore (declarada) | **PENDIENTE confirmar autoría/cesión** |
| `public/images/estetica/products.svg` | `products-1000.webp` | Localización | Creación propia para BookingCore (declarada) | **PENDIENTE confirmar autoría/cesión** |
| `public/images/estetica/og.svg` | `og.jpg` | Imagen Open Graph 1200×630 | Creación propia para BookingCore (declarada) | **PENDIENTE confirmar autoría/cesión** |

- Los archivos SVG fuente se conservan junto a los derivados; útiles como evidencia de autoría y para regenerar tamaños.
- La autoría individual no consta en el repositorio; Francisco/Daljomar deben confirmar autoría y cesión a BookingCore antes de comercializar.

## Assets sin procedencia acreditable y política futura

- **Estado actual:** todos los assets estáticos inventariados tienen origen identificado (original de plantilla, OFL, Unsplash o creación propia declarada). No hay archivos de imagen/fuente sin procedencia detectados fuera de `public/`, `src/app/` y `src/templates/`.
- **Regla:** cualquier asset nuevo (imagen, SVG, icono, fuente, plantilla o sonido) debe añadirse a este documento con ruta, autor, licencia y estado antes de entrar en un release comercial.
- **Prohibido sin licencia explícita de redistribución:** fotos de stock (incluido Unsplash), fuentes sin OFL/licencia compatible, iconos copiados de terceros, capturas de marcas reales o datos de negocios reales.
- **Marcas ficticias:** «Norte Barbería», «Lumbre Estética», teléfonos, correos y direcciones de los seeds son datos de ejemplo (`docs/demo-assets.md`); deben sustituirse por los datos reales del cliente antes de publicar.
- **`MediaAsset` de negocio:** las imágenes subidas por el cliente quedan fuera de este inventario; el contrato/EULA y la configuración del panel deben recordar que el negocio garantiza derechos de uso sobre sus propios contenidos.
- Si un asset no puede acreditarse, marcarlo como **PENDIENTE de sustitución** y no incluirlo en el paquete comercial hasta resolverlo (`BC-LIC-01`, `BC-REL-01`).

## Checklist pendiente para cierre de `BC-LIC-01`

- [ ] Revisión legal/DJ de `LICENSE-DRAFT.md` y publicación de `LICENSE`/EULA definitivo.
- [ ] Aprobar `THIRD_PARTY_NOTICES.md` y completar textos íntegros de licencias/avisos de copyright por paquete (MIT/ISC/BSD/Apache-2.0/MIT-0/Unlicense/CC0/BlueOak/Python-2.0/0BSD).
- [ ] Incluir texto OFL-1.1 completo y avisos de copyright/Reserved Font Names de las 12 fuentes en `public/fonts/` o en el paquete.
- [ ] Sustituir las 9 fotografías Unsplash + `og.jpg` de Norte Barbería por assets propios/licenciados y actualizar tabla y créditos.
- [ ] Confirmar autoría/cesión del logotipo/iconos de BookingCore y de los assets del Centro de estética.
- [ ] Revisar hallazgos del inventario: LGPL `@img/sharp-libvips-linux-x64`, CC-BY `caniuse-lite` (atribución si se redistribuye), MPL `axe-core`/`lightningcss` y EPL `elkjs` en herramientas de desarrollo.
- [ ] Actualizar textos ES/EN de `/creditos` y avisos legales públicos (coordinación Dolores/Trinidad) cuando se aprueben los textos definitivos.
