# Política comercial / Commercial Policy

**Idioma / Language:** [Español](#español) · [English](#english)

> **Aviso:** este documento resume las **decisiones comerciales aprobadas** de BookingCore 1.0 (`docs/scope-1.0.md`, ADR-003/004, `TODO.md`) para alinear producto, documentación y operación. **No es asesoramiento jurídico ni un contrato.** El texto contractual de referencia es el borrador no vinculante [LICENSE-DRAFT.md](../LICENSE-DRAFT.md), pendiente de revisión legal y aprobación expresa de Daljomar (`BC-LIC-01`). No comercialices ni publiques condiciones definitivas hasta completar esa validación.

## Español

### 1. Alcance de esta política

Describe el modelo comercial previsto para **BookingCore 1.0** y la **futura edición licenciada para terceros** en el estado técnico actual (`1.0.0-dev.1` en desarrollo). Las decisiones de negocio prevalecen; los importes concretos, plazos, fiscalidad y cláusulas contractuales se fijan en el presupuesto/contrato de cada cliente y quedan fuera de este repositorio.

### 2. Modelo de cobro

- **Cobro único por instalación y personalización.** El cliente paga una vez por la instalación adaptada a su negocio y el alcance de personalización acordado (plantilla, configuración, datos, puesta en marcha).
- **Mantenimiento opcional.** El mantenimiento (actualizaciones, parches de seguridad, soporte y asistencia en migraciones en el alcance pactado) se contrata aparte y es **opcional**. **No existe una renovación anual obligatoria** ni una licencia de pago recurrente forzosa.
- **Hosting, dominio y servicios de terceros aparte.** El alojamiento (Netlify o VPS/Docker), dominio/DNS/TLS, PostgreSQL gestionado, correo transaccional (Resend/SMTP), monitorización y demás servicios de terceros son conceptos independientes a cargo del cliente o del proveedor de hosting que contrate, salvo pacto expreso. Cada instalación suma esos costes de forma lineal; no se publican precios inventados.
- **Personalizaciones adicionales y desarrollos nuevos** fuera del alcance contratado se presupuestan aparte.

### 3. Sin DRM, activación ni bloqueo por expiración

- **Sin servidor central de activación ni DRM en 1.0.** El software no incorpora un servidor de licencias ni mecanismos de bloqueo técnico por impago o expiración.
- **La expiración o terminación de licencia, mantenimiento o contrato no bloquea técnicamente** la instalación, el acceso del negocio a sus datos ni la **exportación de datos** (`exportBusinessData`, JSON/CSV + media + manifiesto, disponible con o sin licencia/mantenimiento activos).
- **Al no renovar o finalizar el mantenimiento:** la instalación sigue funcionando y conserva acceso y exportación de datos; cesan las actualizaciones, parches, nuevas versiones y el soporte incluidos en mantenimiento. El cliente puede volver a contratar mantenimiento o una intervención puntual, sujeta a disponibilidad y presupuesto.
- **Obligaciones contractuales de cese de uso:** la ausencia de bloqueo técnico no elimina los términos de la licencia sobre uso permitido, redistribución o sublicencia (ver [LICENSE-DRAFT.md](../LICENSE-DRAFT.md), borrador).

### 4. Instalaciones gestionadas y futura edición licenciada

- **Instalaciones gestionadas inicialmente:** el modelo inicial es la instalación independiente por negocio, gestionada/operada por BookingCore o con su acompañamiento (una instalación = código + PostgreSQL propio + configuración; sin multitenancy/multisede en 1.0).
- **Futura edición licenciada para terceros:** se contempla como posibilidad posterior una edición licenciada para terceros (distribuidores, integradores u otros negocios), con contrato específico por escrito. El modelo actual no concede derechos de redistribución, reventa, sublicencia ni SaaS a terceros sin pacto expreso.
- **Captación post-1.0:** tras la publicación 1.0, captación comercial inicialmente en Bellavista mediante demostraciones presenciales, recomendaciones y captación digital (las demos públicas son Norte Barbería y Centro de estética; ver `README.md` y `docs/installation.md`).

### 5. Licencia, propiedad y datos

- **Software propietario:** BookingCore es software propietario de código cerrado; no se publica bajo licencia open source salvo decisión expresa y por escrito del titular. El borrador [LICENSE-DRAFT.md](../LICENSE-DRAFT.md) es **no vinculante** y no concede derechos hasta su aprobación definitiva.
- **Datos del negocio:** los datos del negocio y de sus clientes pertenecen al negocio titular de la instalación y/o a los interesados conforme a la normativa aplicable. BookingCore no adquiere titularidad sobre ellos por el uso ni por el mantenimiento.
- **Privacidad y roles:** el negocio es responsable del tratamiento de los datos personales de sus clientes; BookingCore, cuando acceda a datos para soporte, mantenimiento o alojamiento gestionado, lo hará conforme a un contrato de encargo de tratamiento (DPA) y a los términos aplicables. El software incorpora funciones de privacidad (exportación, rectificación, anonimización, consentimientos, retención, auditoría), pero su configuración y cumplimiento efectivo corresponden al negocio.
- **Portabilidad:** la exportación/importación del negocio está disponible sin depender de licencia activa y sin incluir secretos ni cuentas de autenticación (ver [docs/upgrade.md](upgrade.md#portabilidad-exportación-e-importación)). El paquete contiene PII: se escribe con directorios `0700` y ficheros `0600` (respetando umask) y **no se cifra por sí solo** (proteger directorio/transporte con cifrado externo). La importación aplica límites duros (manifiesto 5 MiB, NDJSON/entidad 200 MiB, línea 2 MiB, 500.000 registros/entidad, media total 1 GiB, 2 MiB/fichero y 10.000 elementos) y rechaza el paquete sin escribir si se superan.

### 6. Licencias de terceros, assets y distribución

- **Componentes de terceros:** Dashild y CalendarKit son MIT; `pdf-lib@1.17.1` y `@pdf-lib/fontkit@1.1.1` MIT para informes PDF; el resto se detalla en [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md), `docs/licenses-inventory.{json,md}` (850 paquetes: 467 runtime/383 dev), `licenses/` y `docs/asset-provenance.md`. El inventario se genera con `pnpm licenses:inventory`. Hay 7 hallazgos en revisión (0 blocked/unknown): LGPL en `@img/sharp-libvips-linux-x64`, CC-BY en `caniuse-lite`, MPL en herramientas de desarrollo y EPL en desarrollo; requieren revisión legal/DJ antes de distribuir.
- **Fuentes:** las 12 familias WOFF2 se sirven localmente bajo SIL Open Font License 1.1; el texto íntegro OFL-1.1 y los avisos de copyright/Reserved Font Names están en `licenses/OFL-1.1.txt`, `licenses/FONT-NOTICES.md` y `THIRD_PARTY_NOTICES.md`. Queda pendiente la validación legal/DJ y distribuir los avisos junto al paquete.
- **Imágenes y assets propios:** las imágenes de **Norte Barbería** (`public/images/barber/`) han sido sustituidas por ilustraciones SVG propias + derivados WebP/JPG con origen y autoría **declarados BookingCore** (sin stock Unsplash en el repositorio); los assets de **Centro de estética** son igualmente propios declarados. Ambos requieren **confirmación formal de autoría/cesión por Daljomar** y revisión legal antes de comercializar. Cualquier asset nuevo debe documentarse en `docs/asset-provenance.md`.
- **Sin secretos ni PII:** las demos, documentación, inventarios y releases no deben incluir secretos, tokens, datos personales reales ni datos de producción.
- **Marcas y datos de demo:** «Norte Barbería», «Lumbre Estética»/Centro de estética y sus datos de contacto son ficticios y deben sustituirse por los datos reales del cliente antes de publicar.

### 7. Estado de validación y pendientes

- **Pendiente de revisión legal/DJ:** `LICENSE-DRAFT.md` → `LICENSE`/EULA definitivos; política de privacidad, términos, cookies, aviso legal y textos de consentimiento ES/EN; DPA con proveedores y subencargados; retención de backups/ledger y RPO/RTO; consumo, marcas, fiscalidad y facturación; cláusulas de responsabilidad, precio y jurisdicción (marcadores entre corchetes en el borrador).
- **Pendiente de cierre técnico/legal:** confirmación formal de autoría/cesión de assets propios (Norte y Centro), consolidación en commit/release, validación legal/DJ de avisos y textos, revisión de hallazgos del inventario, y gates de release `BC-REL-01`/`BC-PUB-01`. La sustitución de imágenes de Norte por assets propios ya está ejecutada en el árbol de trabajo (sin stock Unsplash).
- **Relación con tareas:** `BC-LIC-01` (licencias/assets/cumplimiento) y `BC-DOC-01` (documentación/comercialización) en [TODO.md](../TODO.md). Este resumen y [LICENSE-DRAFT.md](../LICENSE-DRAFT.md) **no constituyen dictamen legal ni certifican cumplimiento**; requieren validación profesional externa y aprobación de Daljomar antes de comercializar.

### 8. Referencias

- [Alcance 1.0](scope-1.0.md)
- [ADR-003 — Plantillas, configuración, i18n y portabilidad](adr/ADR-003-plantillas-configuracion-i18n-portabilidad.md)
- [ADR-004 — Infraestructura, outbox, instalación y recuperación](adr/ADR-004-infraestructura-outbox-instalacion-recuperacion.md)
- [LICENSE-DRAFT.md](../LICENSE-DRAFT.md) (borrador no vinculante)
- [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md), [docs/asset-provenance.md](asset-provenance.md), [docs/licenses-inventory.md](licenses-inventory.md)
- [Guía de instalación](installation.md), [Actualización y portabilidad](upgrade.md), [Guía de usuario](user-guide.md)
- [TODO.md](../TODO.md) (`BC-LIC-01`, `BC-DOC-01`, `BC-REL-01`, `BC-PUB-01`)

---

## English

### 1. Scope of this policy

Describes the intended commercial model for **BookingCore 1.0** and the **future licensed edition for third parties** at the current technical state (`1.0.0-dev.1` in development). Business decisions prevail; specific prices, terms, taxes and contractual clauses are set in each client's quote/contract and are outside this repository.

### 2. Pricing model

- **One-off fee for installation and customisation.** The client pays once for the installation adapted to their business and the agreed customisation scope (template, configuration, data, go-live).
- **Optional maintenance.** Maintenance (updates, security patches, support and migration assistance within the agreed scope) is contracted separately and is **optional**. There is **no mandatory annual renewal** or forced recurring licence fee.
- **Hosting, domain and third-party services are separate.** Hosting (Netlify or VPS/Docker), domain/DNS/TLS, managed PostgreSQL, transactional email (Resend/SMTP), monitoring and other third-party services are independent items borne by the client or their chosen hosting provider, unless expressly agreed otherwise. Each installation adds those costs linearly; no invented prices are published.
- **Additional customisations and new development** outside the contracted scope are quoted separately.

### 3. No DRM, activation or expiry lockout

- **No central activation server or DRM in 1.0.** The software contains no licence server or technical lockout on non-payment or expiry.
- **Expiry or termination of the licence, maintenance or contract does not technically block** the installation, the business's access to its data or **data export** (`exportBusinessData`, JSON/CSV + media + manifest, available with or without an active licence/maintenance).
- **When maintenance is not renewed or ends:** the installation keeps working and retains data access and export; updates, patches, new versions and support included in maintenance cease. The client may re-contract maintenance or a one-off intervention, subject to availability and quote.
- **Contractual cessation obligations:** absence of technical lockout does not remove licence terms on permitted use, redistribution or sublicensing (see [LICENSE-DRAFT.md](../LICENSE-DRAFT.md), draft).

### 4. Managed installations and future licensed edition

- **Initially managed installations:** the initial model is one independent installation per business, managed/operated by BookingCore or with its guidance (one installation = code + own PostgreSQL + configuration; no multitenancy/multi-site in 1.0).
- **Future licensed edition for third parties:** contemplated as a later possibility (distributors, integrators or other businesses), under a specific written contract. The current model grants no redistribution, resale, sublicensing or SaaS rights to third parties without express agreement.
- **Post-1.0 acquisition:** after 1.0 publication, initial commercial outreach from Bellavista through in-person demos, referrals and digital acquisition (public demos are Norte Barbería and Centro de estética; see `README.md` and `docs/installation.md`).

### 5. Licence, ownership and data

- **Proprietary software:** BookingCore is proprietary closed-source software; it is not released under an open-source licence unless the rights holder expressly decides otherwise in writing. [LICENSE-DRAFT.md](../LICENSE-DRAFT.md) is **non-binding** and grants no rights until definitively approved.
- **Business data:** business and customer data belong to the business operating the installation and/or to the data subjects under applicable law. BookingCore acquires no ownership through use or maintenance.
- **Privacy and roles:** the business is the controller of its customers' personal data; BookingCore, when accessing data for support, maintenance or managed hosting, acts under a data processing agreement (DPA) and applicable terms. The software includes privacy features (export, rectification, anonymisation, consents, retention, audit), but their configuration and effective compliance are the business's responsibility.
- **Portability:** business export/import is available without an active licence and excludes secrets and authentication accounts (see [docs/upgrade.md](upgrade.md#portabilidad-exportación-e-importación)). The package contains PII: it is written with `0700` directories and `0600` files (respecting umask) and **is not encrypted by itself** (protect directory/transport with external encryption). Import applies hard limits (5 MiB manifest, 200 MiB NDJSON/entity, 2 MiB line, 500,000 records/entity, 1 GiB total media, 2 MiB/file and 10,000 items) and rejects the package without writing when exceeded.

### 6. Third-party licences, assets and distribution

- **Third-party components:** Dashild and CalendarKit are MIT; `pdf-lib@1.17.1` and `@pdf-lib/fontkit@1.1.1` MIT for PDF reports; the rest is listed in [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md), `docs/licenses-inventory.{json,md}` (850 packages: 467 runtime/383 dev), `licenses/` and `docs/asset-provenance.md`. The inventory is generated with `pnpm licenses:inventory`. Seven findings are under review (0 blocked/unknown): LGPL in `@img/sharp-libvips-linux-x64`, CC-BY in `caniuse-lite`, MPL in dev tools and EPL in dev; they require legal/DJ review before distribution.
- **Fonts:** the 12 WOFF2 families are served locally under SIL Open Font License 1.1; the full OFL-1.1 text and copyright/Reserved Font Names notices are in `licenses/OFL-1.1.txt`, `licenses/FONT-NOTICES.md` and `THIRD_PARTY_NOTICES.md`. Legal/DJ validation and distribution of notices with the package remain pending.
- **Images and own assets:** **Norte Barbería** images (`public/images/barber/`) have been replaced with own SVG illustrations + WebP/JPG derivatives declared as BookingCore-generated (no Unsplash stock in the repository); **Centro de estética** assets are likewise declared own work. Both require **formal authorship/assignment confirmation from Daljomar** and legal review before commercialising. Any new asset must be documented in `docs/asset-provenance.md`.
- **No secrets or PII:** demos, documentation, inventories and releases must not contain secrets, tokens, real personal data or production data.
- **Trademarks and demo data:** "Norte Barbería", "Lumbre Estética"/Centro de estética and their contact data are fictional and must be replaced with the client's real data before publication.

### 7. Validation status and pending items

- **Pending legal/DJ review:** `LICENSE-DRAFT.md` → definitive `LICENSE`/EULA; ES/EN privacy policy, terms, cookies, legal notice and consent texts; DPA with providers/subprocessors; backup/ledger retention and RPO/RTO; consumer law, trademarks, tax and invoicing; liability, price and jurisdiction clauses (bracketed placeholders in the draft).
- **Pending technical/legal closure:** formal authorship/assignment confirmation for own assets (Norte and Centro), release/tag consolidation, legal/DJ validation of notices/texts, inventory finding review, and release gates `BC-REL-01`/`BC-PUB-01`. Norte image replacement with own assets is already executed in commits `b98ba35`/`d8d7fa4` (no Unsplash stock).
- **Task relation:** `BC-LIC-01` (licences/assets/compliance) and `BC-DOC-01` (documentation/commercialisation) in [TODO.md](../TODO.md). This summary and [LICENSE-DRAFT.md](../LICENSE-DRAFT.md) **are not legal advice and do not certify compliance**; they require external professional validation and Daljomar's approval before commercialising.

### 8. References

- [1.0 scope](scope-1.0.md)
- [ADR-003 — Templates, configuration, i18n and portability](adr/ADR-003-plantillas-configuracion-i18n-portabilidad.md)
- [ADR-004 — Infrastructure, outbox, installation and recovery](adr/ADR-004-infraestructura-outbox-instalacion-recuperacion.md)
- [LICENSE-DRAFT.md](../LICENSE-DRAFT.md) (non-binding draft)
- [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md), [docs/asset-provenance.md](asset-provenance.md), [docs/licenses-inventory.md](licenses-inventory.md)
- [Installation guide](installation.md), [Upgrade and portability](upgrade.md), [User guide](user-guide.md)
- [TODO.md](../TODO.md) (`BC-LIC-01`, `BC-DOC-01`, `BC-REL-01`, `BC-PUB-01`)
