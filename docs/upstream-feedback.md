# Hallazgos sobre Dashild y Porto

| Proyecto | Hallazgo | Extensión o mejora propuesta |
|---|---|---|
| Porto 0.1.0 | No hay recetas de Next.js o Dashild en el catálogo incluido. | Una receta local puede expresar operaciones ya soportadas; para automatizar el flujo completo, proponer detección de App Router y una receta probada en una fixture con Prisma y pnpm. El bootstrap actual usa el CLI oficial de Dashild. |
| Porto 0.1.0 | Por diseño, no inicia servicios, instala runtimes ni ejecuta servidores arbitrarios. | Documentar el caso de uso como composición Porto/pnpm + Lerd + Dashild. Mantener el servicio PostgreSQL fuera de Porto. |
| Dashild alpha.15 | El arranque incluye Better Auth y plantillas; la separación entre usuarios del panel y clientes es responsabilidad de la app. | Usar el contrato `panel.auth`, políticas y acciones nativas. Proponer un ejemplo upstream de panel single-tenant con área de cliente y un hook explícito de admisión al panel. |
| Dashild alpha.15 | `AdminPage` resuelve recursos, pero no declara páginas personalizadas ni permite registrar un renderer de lista móvil. `DataTable` ofrece una tabla y el shell sí tiene navegación responsive. | El `AdminShell` exportado permite montar vistas personalizadas en rutas explícitas. Proponer un registro de páginas y una variante de lista con tarjetas, reutilizando la paginación, los filtros y las acciones nativas. |
| Dashild alpha.15 | Reproducido en Playwright: `ResourceForm` envía los campos numéricos como cadenas, pero el esquema de escritura del runtime espera números Prisma, por lo que guardar un servicio con campos `Int` falla. Las reglas `min/max` del formulario se aplican además a la longitud de la cadena. | Normalización acotada con Zod en la Server Action de la aplicación, seguida de la escritura normal de Dashild. Proponer compartir las reglas numéricas y probar la creación y edición desde el formulario real upstream. |

## Bloqueo: tarjetas móviles en las listas nativas de Dashild

**Resuelto en `0.1.0-alpha.16`:** Booking Core usa `table.mobileCards` en Servicios. Playwright verificó la tarjeta y sus datos a 320, 375, 390 y 430 px, y la tabla en escritorio. El mismo flujo comprobó la validación de enteros y la persistencia sin la conversión local anterior.

**Afecta a:** Dashild `0.1.0-alpha.15`, tanto en npm como en el checkout local `a02dbe5`. Bloquea la entrega mobile-first de Clientes, Personal, Servicios y Reservas.

**Reproducción:** abrir `/dashboard/services` como propietario con al menos un servicio y emular 320, 375, 390 o 430 px de ancho. Las filas siguen renderizadas como tabla y su contenedor permite desplazamiento horizontal. La comprobación previa de que el documento completo no desborda no comprueba que la lista tenga tarjetas: el desplazamiento puede ocurrir dentro del contenedor.

**Causa:** `packages/admin/src/components/resource-table.tsx:234–261` siempre monta `DataTable` para resultados no vacíos; `packages/admin/src/ui/table.tsx:10` da desplazamiento horizontal a su contenedor. `packages/core/src/index.ts:121–127` no ofrece una variante de lista, y el registro en `packages/admin/src/registry.tsx:36–39` sustituye celdas y campos, pero no filas ni listas completas. Extender una celda no cambia ese contrato. Crear otro listado bajo `AdminShell` exigiría volver a cablear datos, búsqueda, filtros, paginación, menús y acciones por recurso.

**Resultado esperado en Dashild:**

- Permitir elegir tarjetas para móvil y conservar la tabla para escritorio, sin cambiar las rutas ni la consulta del recurso. La configuración debe poder seleccionar los campos prioritarios de cada tarjeta.
- Reutilizar búsqueda, filtros, paginación, estados vacíos y acciones de fila. Las tarjetas deben respetar las mismas políticas, confirmaciones y permisos que la tabla.
- Probar en 320, 375, 390 y 430 px que no hay que desplazar horizontalmente el listado para usarlo y que sus controles principales tienen objetivos táctiles de al menos 44 × 44 px. En escritorio, verificar que se conserva la tabla y la ordenación.

**Condición para reanudar Booking Core:** integrar la versión parcheada y repetir la prueba sobre el recurso nativo `Service`. La variante móvil debe funcionar sin un listado paralelo en Booking Core.

## Resuelto en `0.1.0-alpha.17`: vaciar campos de texto opcionales

**Afecta a:** Dashild `0.1.0-alpha.16`. En `0.1.0-alpha.17` Dashild envía `null` al vaciar un control opcional y el runtime lo persiste como `NULL`; Booking Core lo verificó en navegador y contra PostgreSQL. El recurso Cliente permite borrar correo y notas desde el formulario nativo.

1. Crear un servicio con una descripción y abrir su edición nativa.
2. Vaciar por completo **Descripción** y guardar.
3. La aplicación redirige con `flash=saved`, pero al reabrir la edición el valor anterior permanece. Una consulta directa a PostgreSQL confirma que nunca se eliminó.

El esquema del formulario transforma `""` en `undefined`, de modo que la edición interpreta el campo como omitido. Un `null` explícito también se rechaza al editar texto. Los recursos de Clientes y Personal necesitan poder retirar correos, notas y otros datos opcionales de forma explícita; un mensaje de éxito que conserva esos datos bloquea su uso.

**Criterio para reanudar:** distinguir entre omitir y vaciar un campo en la edición nativa, persistir `NULL` al vaciar un campo nullable y comprobarlo en PostgreSQL. Mantener la validación de los campos obligatorios y el comportamiento numérico de alpha.16. **Validado en alpha.17.**

## Seguimiento upstream

- [Dashild #5 — Vaciar un campo de texto nullable no elimina el valor](https://github.com/dashild/dashild/issues/5): validado en alpha.17.
- [Dashild #6 — Moneda en unidades menores](https://github.com/dashild/dashild/issues/6): resuelto en alpha.18 con `minorUnits`/`scale`; Booking Core muestra `18,50 €` y envía `1850`.
- [Dashild #7 — Widgets personalizados](https://github.com/dashild/dashild/issues/7): resuelto en alpha.18; Booking Core añade el widget `Acciones rápidas`.
- [Dashild #8 — Formularios en acciones](https://github.com/dashild/dashild/issues/8): resuelto en alpha.18; Cancelar reserva recoge el motivo en diálogo.
- [Dashild #9 — Hooks de escritura](https://github.com/dashild/dashild/issues/9): resuelto en alpha.18; Clientes y Personal normalizan contactos mediante `hooks.beforeSave`.
- [Dashild #10 — Tarjetas móviles en widgets de tabla](https://github.com/dashild/dashild/issues/10): resuelto en alpha.18; `Próximas citas` usa `mobileCards`.
- [Dashild #11 — Filtros de fecha y rango](https://github.com/dashild/dashild/issues/11): resuelto en alpha.18; Reservas declara `dateRange` y presets relativos.
- [Dashild #12 — Ayudas de formulario para páginas](https://github.com/dashild/dashild/issues/12): resuelto en alpha.18; la pestaña de terminología usa `PageForm`.
- [Dashild #13 — Receta de calendario](https://github.com/dashild/dashild/issues/13): resuelto en alpha.18 con la receta de CalendarKit Pro; Booking Core ya usa CalendarKit Pro 2.0.0.
- [Dashild #14 — Tema inicial antes de pintar](https://github.com/dashild/dashild/issues/14): resuelto en alpha.19 con `ThemeScript`; el layout raíz de Booking Core ya lo usa.
- [Dashild #15 — Fechas con zona horaria del panel](https://github.com/dashild/dashild/issues/15): resuelto en alpha.19; Booking Core eliminó su celda `businessDate` personalizada y usa las celdas nativas.
- [Dashild #16 — Validación servidor de formularios de acción](https://github.com/dashild/dashild/issues/16): resuelto en alpha.19 con `parseActionInput` dentro de `runAction`; comprobado que rechaza campos desconocidos y valores fuera de límite.
- [Dashild #17 — Reglas `min`/`max` en `minorUnits`](https://github.com/dashild/dashild/issues/17): resuelto en alpha.19; comprobado con 100.000 € aceptado y 100.000,01 € rechazado.
- [Dashild #18 — Documentación de widgets y calendario](https://github.com/dashild/dashild/issues/18): resuelto en alpha.19.
- [Dashild #20 — Accesibilidad del shell: landmarks del sidebar y título h1 en login del scaffold](https://github.com/dashild/dashild/issues/20): abierto el 2026-12-22 y cerrado el 2026-12-23 (registro histórico; Booking Core mantiene la verificación axe/H6 en rutas públicas y `BC-A11Y-01` implementado con límite explícito de lector de pantalla/WebKit en host).
- [Dashild #25 — Feedback de `widgetPreferences` y cliente scopeado](https://github.com/dashild/dashild/issues/25): abierto y cerrado el 2026-12-27; resuelto upstream e integrado en Booking Core con `0.1.0-alpha.28` (`jsonFieldWidgetPreferences({ model:"User", field:"dashboardPreferences" })`, `WidgetPreferencesSaveResult`/`runtime.saveWidgetPreferences`, persistencia segura por usuario).
- [Dashild #26 — `ChartDataset.label` como `LocalizedText`](https://github.com/dashild/dashild/issues/26): abierto y cerrado el 2026-12-27; resuelto upstream e integrado en Booking Core con `0.1.0-alpha.28`.
- [Dashild #27 — `PageRenderContext`/`PageDefinition` deben preservar el `CurrentUser` extendido (`TUser`)](https://github.com/dashild/dashild/issues/27): abierto y cerrado el 2026-12-27; resuelto upstream e integrado en Booking Core con `0.1.0-alpha.28` (navegación tipada `PageDefinition<TUser>`; retirado el cast acotado).
- [Dashild #28 — Carencias de accesibilidad del dashboard/shell](https://github.com/dashild/dashild/issues/28): abierto y cerrado el 2026-12-27; resuelto upstream e integrado en Booking Core con `0.1.0-alpha.28` (caption/scope, alternativa de gráficos, label de `dateRange`, contraste AA, skip link nativo `#dashild-main-content`); `panel-a11y.tsx` y overrides propios retirados; `panel-a11y.css` conserva solo `:focus-visible` del panel y reglas de CalendarKit.
- [Dashild #21 — Campos comunes: selects nativos con idiomas, zonas horarias, países, ciudades y prefijos telefónicos](https://github.com/dashild/dashild/issues/21): resuelto en `0.1.0-alpha.20`; Booking Core usa `locale`/`timezone`/`country`/`phone` en Configuración y convierte los teléfonos de Clientes y Personal al control compuesto con prefijo.
- [Dashild #22 — Personalizar dashboard y sidebar sin copiar AdminPage/AdminShell](https://github.com/dashild/dashild/issues/22): resuelto en `0.1.0-alpha.20` con `panel.home`, `panel.navigation` y `ColumnDefinition.labels`/tonos semánticos; Booking Core eliminó `src/dashild/admin-page.tsx` y `src/components/dashild/panel-shell.tsx`.
- [Dashild #23 — Campos nativos color, time, url y currency](https://github.com/dashild/dashild/issues/23): resuelto en `0.1.0-alpha.21` con campo `color` (selector visual + hex + presets y `format: "color"`), `time` nativo, `url` con `allowRelative` y catálogo ISO 4217 `currency`. Booking Core lo usa en Personal/Servicios, logo/logo del panel, reprogramación y Configuración.
- [Dashild #24 — Menú de tema en el header](https://github.com/dashild/dashild/issues/24): resuelto en `0.1.0-alpha.22`; `SiteHeader` muestra un dropdown con Sistema, Claro y Oscuro, marca el modo activo y envía `mode` + `next` a `themeAction`. Booking Core adopta `mode` en su `toggleTheme` y mantiene el fallback de alternancia.
- [Dashild #3 — Tarjetas móviles en listas nativas](https://github.com/dashild/dashild/issues/3): validado en alpha.16.
- [Dashild #4 — Validación de campos numéricos](https://github.com/dashild/dashild/issues/4).
- [Dashild #2 — Páginas personalizadas con navegación y permisos](https://github.com/dashild/dashild/issues/2).
- [Porto #1 — Detección de App Router y receta para Dashild](https://github.com/getporto/porto/issues/1).

Referencias: [Dashild: instalación](https://dashild.vercel.app/getting-started/installation/), [políticas](https://dashild.vercel.app/guides/policies/), [personalización](https://dashild.vercel.app/guides/customization/), [Porto: arquitectura](https://github.com/getporto/porto/blob/main/docs/architecture.md).

---

## Dependencias obligatorias BookingCore 1.0 (auditoría 2026-12-25)

Responsable exclusivo de Dashild: **Darío**. BookingCore no modifica Dashild ni crea forks.

- **DSH-A (P0):** seguridad e integridad de formularios/permisos/relaciones/datos (fechas/horas precisas, valores vacíos, autorización antes de normalizar y sobre valores finales escritos incluyendo hooks/handlers, relaciones incluidas sin omitir políticas, plantillas/controles seguros). Toda la entrega es P0.
- **DSH-B (P1):** internacionalización declarativa: etiquetas, enums y formatos regionales.
- **DSH-C (P1):** idioma dinámico por usuario y campos nullable/tri-state (null vs false/0; idioma/formato regional/timezone/moneda separables).
- **DSH-D (P1):** editor nativo de relaciones con atributos y delegación transaccional al dominio de BookingCore, con **rollback real** ante error (devolver ok:false no basta), respeto del orden de locks, autorización sobre valores finales, null/0/orden/i18n/permisos.
- **DSH-E (P2/post):** autorización avanzada/escalabilidad/mejoras futuras; no bloquea 1.0.

A–D son requisitos de integración/cierre de 1.0; **no bloquean** el inicio de ADR ni el desarrollo del dominio. Ver `TODO.md` (tabla Dashild) y `docs/scope-1.0.md`.

### Estado de entregas Dashild (2026-12-28)

Darío publicó `0.1.0-alpha.29`; BookingCore **integra `0.1.0-alpha.29`** con `pnpm dashild upgrade --to 0.1.0-alpha.29` (`@dashild/{core,admin,cli,prisma}@0.1.0-alpha.29`, `dashild.json` `stackVersion` alpha.29, metadata Prisma regenerado; `pnpm dashild doctor` 0/0 en 6 recursos; `pnpm-workspace.yaml` alpha.29 en `minimumReleaseAgeExclude` y builders opcionales `@parcel/watcher`/`@swc/core` denegados). `pnpm dashild skill install` instala la skill oficial en `.claude/skills/dashild` y `.opencode/skills/dashild` y añade el puntero en `AGENTS.md`. Issues #25–#28 cerradas e integradas el 2026-12-27; #20 cerrada el 2026-12-23.

- **`0.1.0-alpha.23` — DSH-A (P0):** formularios en modo patch al editar (preservan `null`/`0`/`false`/`""`), `save()` autoriza valores finales normalizados tras hooks, `runAction()` valida el formulario antes de `requires`, cliente scopeado fail-closed para modelos sin recurso/política (`allowUnmanagedModels` explícito), includes/relaciones saneados. Integración: hooks adaptados a patch, recurso interno `User` (no navegable) para validar `Staff.user`, `allowUnmanagedModels: true` explícito para Better Auth/session/verification, `dashild doctor` 0 errores/0 avisos.
- **`0.1.0-alpha.24` — DSH-B (P1):** `LocalizedText` en recursos/acciones/páginas/widgets, `LocalizedText` resuelto con locale, `formatLocale` regional independiente (por defecto del negocio), `optionLabels` en enums. Integración: navegación/panel resuelven `LocalizedText`, `loadPanelRequest` calcula `locale`/`formatLocale`, runtime los propaga.
- **`0.1.0-alpha.25` — DSH-C (P1):** idioma por usuario (`CurrentUser.locale`) con precedencia usuario → request → panel → inglés, `runtime.withLocale(locale, formatLocale)` aislado por petición, booleanos tristate `null`/`true`/`false`. Integración: precedencia y `formatLocale` aplicadas; falta selector de idioma por usuario en su perfil (se completará con `BC-I18N-01`).
- **`0.1.0-alpha.26` — DSH-D (P1):** editor nativo de relaciones para entidades intermedias (`ResourceDefinition.relations`), `runtime.relationMutation` con transacción única + handler de dominio, `writer` transaccional validado/autorizado, rollback forzado ante `ok:false`/error/permiso; `relationEditor` paginado/buscable con capacidades; `relationImportCsv` por el mismo plan todo-o-nada; UI `RelationEditor`. Adoptado en BookingCore con `dashild upgrade`, `dashild doctor` 0 errores/0 avisos y typecheck/tests verdes; disponible para las tareas H2/H3 de relaciones (StaffService/variantes/packs/requisitos/sesiones).
- **`0.1.0-alpha.27` — DSH-E (P2/opcional):** filtros de dashboard (`panel.dashboardFilters`, `WidgetContext.filters`), preferencias persistentes de widgets (`panel.widgetPreferences`, `saveWidgetPreferences`), `panel.headerSlot`, autorización avanzada (`scope` async, `policies.authorize`, `canRecord`, `canPerformRecord`), escalabilidad de relaciones (`some`, búsqueda de candidatos, polling `refreshSeconds`) y `registerLocaleMessages`. Adoptado en BookingCore con `dashild upgrade`, `dashild doctor` 0 errores/0 avisos y typecheck/tests verdes; sin bloqueos atribuibles a Dashild.
- **`0.1.0-alpha.29` — publicado e integrado el 2026-12-28:** corrige la regresión de tipos de `alpha.28` (glue generado tipado con `CurrentUser` y firmas de método compatibles con `WidgetPreferencesAdapter`/`PanelDefinition.headerSlot`/`PageDefinition`), actualiza `create-dashild` a `tar@^8.2.3` con extracción endurecida, separa publicación y promoción de canales (`latest` no se mueve automáticamente en prereleases; política `alpha`→`beta`→`rc`→`0.1.0` estable) e incluye `dashild skill install`. Integrado en BookingCore con `pnpm dashild upgrade --to 0.1.0-alpha.29`, doctor 0/0 y skill instalada.
- **`0.1.0-alpha.28` — publicado e integrado el 2026-12-27:** cierra #25 (feedback/persistencia de `widgetPreferences` y scoped client), #26 (`ChartDataset.label` como `LocalizedText`), #27 (`TUser` en `PageRenderContext`/`PageDefinition` y páginas genéricas) y #28 (accesibilidad del dashboard/shell: caption/scope, alternativa de gráficos, label de `dateRange`, contraste AA, skip link nativo `#dashild-main-content`). Integrado en BookingCore con `pnpm dashild upgrade --to 0.1.0-alpha.28`: `@dashild/{core,admin,cli,prisma}@0.1.0-alpha.28`, `dashild.json` `stackVersion` alpha.28, metadata Prisma regenerado, `pnpm dashild doctor` 0/0 en 6 recursos, `pnpm-workspace.yaml` con alpha.28 en `minimumReleaseAgeExclude` y denegación de builds opcionales `@parcel/watcher`/`@swc/core`; `jsonFieldWidgetPreferences({ model:"User", field:"dashboardPreferences" })` en `panel.ts`, `saveWidgetPreferencesAction` con `WidgetPreferencesSaveResult`/`runtime.saveWidgetPreferences`, navegación `PageDefinition<TUser>`, `panel-a11y.tsx` retirado y `panel-a11y.css` conserva solo `:focus-visible` del panel y reglas de CalendarKit.

Verificación histórica de la actualización integrada (`alpha.28`, 2026-12-27): `pnpm dashild doctor` 0 errores/0 avisos (6 recursos), `pnpm typecheck`, `pnpm lint`, unit 245/245, integración 134/134 en una pasada (`/tmp/a28-integration.log`), E2E Norte 48 passed/1 skipped en 6.1 min y E2E Centro 17 passed/1 skipped en 2.2 min, builds Norte/Centro exit 0, `db:verify` `ok:true`/`issues:[]`, audit sin vulnerabilidades; Docker real validado localmente con Docker+PostgreSQL 16 (no staging).

**Estado vigente (2026-12-28):** BookingCore integra `0.1.0-alpha.29` (`dashild doctor` 0/0 en 6 recursos; skill oficial instalada) y la versión de desarrollo es `1.0.0-dev.1`. **Evidencia tras `alpha.29` (bloque A):** integración **142/142** en una pasada con PG16 alineado, `db:verify`/`release:verify`/typecheck/lint/doctor verdes; unit **256/256** y builds Norte/Centro **exit 0**; E2E real pendiente (specs actualizados al modelo único, no ejecutados). La verificación `alpha.28` se mantiene como evidencia histórica. `BC-CIERRE-A` implementado, verificado en integración y revisado por Sergio (apto sin bloqueantes P0 ni regresiones; P1-1 y P2-1…P2-4 corregidos con pruebas de regresión), con E2E real pendientes; `BC-CIERRE-B…E` en ejecución; H7 independiente iniciado; H7 completo pendiente; `0.1.0` estable sigue siendo requisito para comercializar.
