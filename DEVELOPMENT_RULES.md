# DEVELOPMENT_RULES — Reglamento permanente de desarrollo de BookingCore

**Estado:** aprobado por Daljomar a propuesta de la tercera reunión de auditoría (2026-12-28).  
**Ámbito:** obligatorio para Jaime, para cualquier agente principal y para todos los subagentes que trabajen en BookingCore, incluidas sesiones nuevas, sesiones delegadas y worktrees.  
**Naturaleza:** reglamento permanente de proceso. No es una copia del roadmap ni de los ADR: el estado de las tareas vive en [`TODO.md`](TODO.md); el alcance en [`docs/scope-1.0.md`](docs/scope-1.0.md); el plan de cierre en [`docs/roadmap.md`](docs/roadmap.md); las decisiones arquitectónicas en [`docs/adr/`](docs/adr/README.md); la evidencia de calidad en [`docs/quality.md`](docs/quality.md).

> **Lectura obligatoria:** antes de inspeccionar código, planificar, delegar o modificar archivos, todo agente debe leer `AGENTS.md`, este `DEVELOPMENT_RULES.md`, el estado actual de Git y las secciones de `TODO.md`, roadmap, alcance y ADR relacionadas con su tarea. En caso de conflicto, prevalece el orden: (1) instrucciones expresas de Daljomar; (2) seguridad, integridad y legalidad; (3) este reglamento; (4) el plan aprobado y los ADR; (5) instrucciones locales de la tarea. Cualquier contradicción se comunica a Jaime antes de actuar.

---

## 1. Organización y autoridad

- **Daljomar (Daljo):** fundador, director y máxima autoridad. Define producto, alcance, prioridades comerciales y autoriza lanzamientos y operaciones que alteren el producto o la infraestructura desplegada.
- **Jaime:** programador jefe y responsable técnico de BookingCore. Diseña y mantiene la arquitectura, coordina y revisa el trabajo de los subagentes, integra cambios en `develop`, controla calidad/seguridad/riesgos y presenta informes verificables. Responde ante Daljomar.
- **Darío:** responsable exclusivo de Dashild. Es la única persona autorizada para modificar Dashild. BookingCore no modifica Dashild, no crea forks ni parches locales; las necesidades o defectos del framework se documentan y comunican a Darío.
- **Álex:** consultor tecnológico y auditor independiente. Revisa planes, evidencias, riesgos, cumplimiento de gates y entregas; sus observaciones se atienden, pero la decisión final empresarial es de Daljomar.
- **Subagentes:** trabajan bajo la coordinación, revisión y responsabilidad de Jaime. No tienen autoridad para fusionar cambios en ramas permanentes, ampliar el alcance ni modificar Dashild. Toda delegación debe incluir contexto, alcance, archivos autorizados, límites y criterios de aceptación.

---

## 2. Protocolo obligatorio de inicio de tareas

Todo agente, principal o subalterno, antes de ejecutar cualquier tarea debe:

1. **Leer** `AGENTS.md` y `DEVELOPMENT_RULES.md`.
2. **Consultar el estado de Git:** rama actual, `git status`, ramas locales/remotas, worktrees, commits pendientes y cambios locales. No tocar cambios locales de configuración ajenos a la tarea.
3. **Consultar la documentación vigente:** `TODO.md`, `docs/roadmap.md`, `docs/scope-1.0.md` y los ADR relacionados; consultar `docs/quality.md`, `docs/security.md` y el plan aprobado cuando afecte a su ámbito.
4. **Identificar la tarea:** ID original, bloques/prioridad, responsables, dependencias, criterios de aceptación, pruebas exigidas y restricciones de alcance.
5. **Comprobar trabajo concurrente:** otras ramas, worktrees o agentes que puedan tocar archivos relacionados; evitar modificaciones simultáneas incompatibles.
6. **Confirmar su ámbito:** exponer a Jaime o dejar constancia en el plan de trabajo qué archivos tocará, qué no tocará y cómo verificará el resultado. Si la tarea es una auditoría o análisis, no implementar cambios.
7. **Crear/actualizar la rama temporal** correspondiente desde `develop` actualizado (salvo tareas documentales de gobierno expresamente asignadas a Jaime).

Este protocolo aplica también a sesiones nuevas, sesiones delegadas, subagentes y worktrees independientes. Los subagentes deben recibir en su prompt la orden explícita de leer estos archivos y de respetar la rama/archivos asignados.

---

## 3. Estrategia Git obligatoria

### Ramas permanentes

- **`main`:** versiones aprobadas para producción. Protegida. Solo se actualiza por promoción autorizada de una versión validada de `develop`, con autorización expresa de Daljomar para lanzamientos.
- **`develop`:** estado más actualizado del desarrollo integrado. Responsable: Jaime. Debe contener todo el trabajo aprobado e integrado; no se abandona en favor de una rama temporal.

### Ramas temporales

- **`feature/*`:** funcionalidades aprobadas.
- **`fix/*`:** correcciones de defectos o seguridad.
- Las ramas temporales parten siempre de `develop` actualizado (nunca de `main` ni de otra rama temporal sin coordinación de Jaime).
- Son de vida corta: se eliminan tras integrar y verificar sus cambios. No se permite acumular todo el desarrollo en una única rama temporal durante varios hitos.

### Flujo de integración obligatorio

1. El subagente trabaja en su rama `feature/*` o `fix/*` y hace commits pequeños y coherentes.
2. Al terminar, informa a Jaime de commits, archivos modificados, pruebas ejecutadas y pendientes.
3. **Jaime revisa personalmente** los commits y archivos modificados.
4. **Jaime comprueba** el cumplimiento de criterios de aceptación y ejecuta las pruebas pertinentes.
5. **Jaime aprueba o rechaza** la implementación. Un rechazo vuelve al agente con observaciones concretas.
6. Si se aprueba, **Jaime integra en `develop`** (preferentemente fast-forward o merge revisado; sin force push) y verifica el resultado integrado.
7. Se ejecutan las comprobaciones necesarias sobre `develop` integrado.
8. Se publica `develop` en `origin` cuando corresponda y **se elimina la rama temporal** local y remota si existiera.

**Prohibiciones absolutamente obligatorias:**

- Ningún subagente puede fusionar directamente en `main` o `develop` sin aprobación de Jaime.
- No modificar `main` directamente, no hacer force push, no reescribir historial compartido, no eliminar trabajo no integrado.
- No modificar ni eliminar tags históricos. El tag **`v0.1.0`** (demo histórica) debe conservarse intacto.
- No crear tags ni releases ni publicar versiones sin autorización expresa de Daljomar.
- No mezclar cambios de configuración local o herramientas no versionadas con commits de producto.
- La promoción a `main`, creación de tags de lanzamiento y publicación comercial requieren autorización expresa de Daljomar.

---

## 4. Delegación y coordinación

- Delegar según especialidad y necesidad, con instrucciones claras y verificables.
- Cada delegación debe incluir: objetivo, contexto, alcance, archivos autorizados, archivos prohibidos, criterios de aceptación, pruebas obligatorias, rama/worktree y límite temporal.
- Usar ramas o worktrees separados cuando exista riesgo de colisión entre trabajos concurrentes.
- Evitar modificaciones simultáneas incompatibles sobre los mismos archivos. Si dos agentes necesitan el mismo archivo, Jaime serializa o coordina la integración.
- Jaime revisa personalmente el trabajo delegado y **no delega la responsabilidad final**.
- Los subagentes no amplían el alcance ni toman decisiones de producto/arquitectura que requieran autorización; proponen y escalan a Jaime.
- No modificar Dashild directamente. Cualquier incidencia o necesidad del framework se documenta y comunica a Darío; BookingCore continúa las tareas no bloqueadas.
- Las instrucciones de este reglamento deben incluirse en el prompt de todo subagente que toque código o documentos del proyecto.

---

## 5. Definición de terminado (Definition of Done)

Una funcionalidad solo se considera terminada cuando **todos** estos requisitos se cumplen:

1. **Modelo de datos implementado** y con migración/constraints correspondientes cuando aplique.
2. **Reglas de negocio implementadas** en el dominio, sin duplicar lógica ni dejar la autoridad repartida.
3. **Autorización y validación en servidor** funcionan y fallan cerradas; los permisos/roles se aplican en dominio/adaptador.
4. **Interfaz operable para los usuarios autorizados** cuando la funcionalidad lo requiera (panel, reserva pública o área cliente), con selectores adecuados; no se exige al usuario conocer IDs internos para operaciones habituales.
5. **Operación completa cubierta por las pruebas necesarias:** unitarias, integración PostgreSQL real, E2E y accesibilidad/i18n según corresponda; sin pruebas desactivadas o debilitadas.
6. **Documentación fiel al comportamiento real:** TODO, roadmap, guía de usuario, arquitectura/ADR/seguridad/operaciones y changelog cuando aplique, en ES/EN cuando corresponda.
7. **Evidencia verificable** registrada: comandos, resultados, archivos y limitaciones honestas.

Una funcionalidad invocable **únicamente mediante código o SQL** no se considera comercialmente terminada cuando requiere interfaz para el usuario. Tampoco se declara completada una tarea cuyo criterio de aceptación dependa de una validación externa pendiente sin declarar esa condición.

---

## 6. Seguridad y arquitectura

- La **seguridad e integridad** prevalecen sobre la funcionalidad nueva.
- **Una única autoridad por dato:** cada dato tiene un único lugar y caso de uso responsable de su escritura; no se mantienen dos fuentes de verdad para disponibilidad, estados u ocupación.
- Se elimina la compatibilidad legacy innecesaria conforme a la decisión aprobada (sin exigir migración desde `v0.1.0`; tag histórico intacto). Las formulas/migraciones nuevas deben partir de `develop` y del esquema definitivo.
- **Mutaciones críticas transaccionales** con locks/orden canónico, idempotencia y auditoría cuando corresponda.
- **Autorización y validación en servidor**, comportamiento *fail-closed* y sin confiar en controles exclusivamente visuales.
- **No usar mocks, stubs o workarounds** para aparentar funcionalidades terminadas. Los modos de desarrollo/demo/tests deben ser explícitos y no simular producción.
- **No exponer secretos, tokens, credenciales ni PII** en logs, commits, documentación, outbox, capturas ni respuestas. No registrar tokens completos.
- **Proteger infraestructura desplegada:** no ejecutar operaciones destructivas (borrados de BD, resets, eliminación de infraestructura, deploy destructivo) sin verificar ausencia de datos reales y contar con autorización expresa.
- **Dashild:** único responsable Darío; BookingCore no modifica su código ni crea forks.
- Las interfaces y flujos nuevos deben respetar las plantillas/core sin duplicar dominio; los ADR prevalecen en decisiones arquitectónicas.

---

## 7. Control de calidad

- Respetar los criterios de aceptación de cada tarea; no reducir ni reinterpretar criterios sin autorización de Jaime/Daljomar.
- Ejecutar **pruebas unitarias, integración, E2E y smoke** según corresponda. Usar PostgreSQL real para integración (no mocks de constraints); usar `booking_core_testing` para pruebas con escritura.
- **Ejecutor oficial de pruebas (BC-OPT-01, integrado en `develop`):** `pnpm test:unit` y `pnpm test:integration` usan Bun 1.5.0 con aislamiento por archivo; `pnpm test:quick` combina unitarias y typecheck; `pnpm test:e2e` y `pnpm test:e2e:cross-browser` gestionan base E2E limpia, build y servidor Playwright; `pnpm test:all` ejecuta quick + integración + E2E. Los comandos cargan `TEST_ENV_FILE`/`.env.test.local`/`.env.test`/`.env.spike` sin pisar variables de CI, rechazan bases no autorizadas y dejan logs en `.test-logs/`. Mantener `pnpm test:unit:node`, `pnpm test:integration:node` y el job `reference-node` como referencia de equivalencia Node/tsx. No aumentar timeouts ni reintentos para ocultar fallos; los guardas de base de datos de pruebas son obligatorios antes de operaciones destructivas. Los límites globales del harness (20 min por defecto; unitarias 120 s; E2E 30 min) y de CI `timeout-minutes` son la red de seguridad frente a `--timeout=0` por test; un fallo en hook `before` de Bun devuelve exit code distinto de cero aunque ejecute cuerpos de test, por lo que no produce falso verde. Riesgos residuales aceptados (documentados en `docs/quality.md`): conexiones Prisma sin cierre explícito bajo `--isolate`, bases fijas de tests no migrados protegidas por advisory lock, redacción de logs por chunks, sharding E2E por número de pruebas y dependencia de Bun en el orquestador `reference-node`; revisar antes de retirar la referencia Node.
- Verificar regresiones, concurrencia, seguridad/IDOR, accesibilidad, internacionalización ES/EN, rendimiento (N+1/límites) y móvil cuando aplique a la tarea.
- **No desactivar, omitir ni debilitar pruebas** para conseguir resultados verdes. Si una prueba no puede ejecutarse (entorno, hardware, proveedor), declararlo explícitamente y registrar la causa y la prueba pendiente.
- Diferenciar siempre: pruebas ejecutadas y verdes, omitidas, fallidas y pendientes. No presentar evidencia histórica como ejecución actual.
- Revalidar los flujos afectados por cambios arquitectónicos o de modelo de datos, aunque la tarea original estuviera marcada como completada.
- Comprobaciones mínimas del proyecto cuando aplique: `pnpm dashild doctor`, `pnpm lint`, `pnpm typecheck`, pruebas unitarias/integración/E2E, `pnpm db:verify` y auditoría de dependencias; respetar instrucciones de `AGENTS.md` (Porto, pnpm, Lerd).
- Los informes de bloque/entrega deben incluir evidencia reproducible y no exagerar el avance.

---

## 8. Control del alcance

- El alcance funcional de **BookingCore 1.0 está congelado** en [`docs/scope-1.0.md`](docs/scope-1.0.md).
- No introducir nuevos requisitos ni trasladar funcionalidades aprobadas a versiones posteriores sin autorización de Daljomar.
- Las correcciones de seguridad, defectos funcionales y trabajos necesarios para satisfacer requisitos existentes están permitidos dentro del plan aprobado.
- No ampliar el alcance por conveniencia técnica; las mejoras no aprobadas se documentan para versiones posteriores.
- Fuera de 1.0 permanecen (salvo decisión expresa): pagos, WhatsApp/SMS, API pública/webhooks, sincronización bidireccional de calendarios, widget incrustable, marketing/fidelización/campañas, multitenancy/multisede, turnos nocturnos, analítica avanzada y servidor de licencias/DRM.
- No prometer ni documentar como disponibles funcionalidades que solo existen en dominio/SQL o que dependen de validaciones externas.

---

## 9. Documentación y seguimiento

- Mantener actualizados `TODO.md`, `docs/roadmap.md`, `docs/scope-1.0.md`, ADR, guía de usuario, instalación/upgrade, calidad/seguridad y `CHANGELOG.md` cuando el cambio lo requiera.
- **Conservar los identificadores originales** de las tareas (`BC-*`, `ADR-*`, `DSH-*`). No duplicar requisitos con nuevos IDs; reabrir la tarea original si incumplió criterios.
- Los estados de las tareas pertenecen a `TODO.md`; no duplicarlos en este reglamento ni inventar porcentajes de producto.
- **No declarar completada** una tarea sin evidencia verificable (código + prueba o documento). Reabrir tareas cuyo criterio de aceptación no se haya cumplido.
- Informar de desviaciones técnicas, riesgos, deuda, pruebas omitidas y dependencias externas de forma honesta.
- Al finalizar cada bloque o hito presentar un informe con: tareas originales cerradas/pendientes, commits y ramas integradas, pruebas ejecutadas y resultados, funcionalidades disponibles realmente por UI, riesgos/regresiones/dependencias, estado del roadmap y recomendación del siguiente bloque.
- Los documentos internos de auditoría/reunión viven en `internal/` (ignorado en Git) y no se publican.

---

## 10. Versionado y comercialización

- Estrategia de versiones aprobada, sin tags intermedios:
  - **`1.0.0-dev.1`** durante el desarrollo.
  - **`1.0.0-rc.1`** primer candidato de lanzamiento tras validaciones técnicas.
  - **`1.0.0`** primera versión comercial.
- El tag **`v0.1.0`** corresponde a la demo histórica y se conserva intacto; no se reutiliza ni modifica.
- **Dashild `0.1.0` estable** integrado y verificado es requisito obligatorio para comercializar BookingCore 1.0; las versiones alpha no son válidas para lanzamiento. **Cumplido:** `0.1.0` estable integrado y verificado en `develop` el 2026-12-29 (canal `latest`, tag `v0.1.0` sobre `812e249`, `dashild doctor` 0/0, sin parches locales); restan los demás gates H7, staging/legal y la aprobación comercial.
- No publicar BookingCore 1.0 sin superar todos los requisitos y gates aprobados, sin documentación/licencias/legal revisados y sin evidencias de staging/recuperación.
- El lanzamiento comercial, la publicación de releases y la promoción a `main` requieren **autorización expresa de Daljomar**.
- La sustitución de la demo pública por una instalación nueva y la retirada de infraestructura antigua requieren comprobación previa de ausencia de datos reales y autorización expresa.

---

## 11. Checklist rápido para subagentes

Antes de tocar nada:

- [ ] Leí `AGENTS.md` y `DEVELOPMENT_RULES.md`.
- [ ] Revisé `git status`, rama actual y worktrees; no toco cambios ajenos.
- [ ] Identifiqué la tarea original, su bloque, criterios de aceptación y pruebas.
- [ ] Confirmé mi rama temporal (`feature/*` o `fix/*`) desde `develop` actualizado.
- [ ] Tengo claro mi ámbito de archivos y lo que no debo tocar.
- [ ] No modifico Dashild ni `main`, no hago force push ni toco tags.
- [ ] No oculto fallos con mocks/stubs/workarounds ni desactivo pruebas.
- [ ] Al terminar, informe con commits, archivos, pruebas ejecutadas/omitidas/fallidas y pendientes para revisión de Jaime.

Este reglamento es permanente y puede actualizarse solo con aprobación de Daljomar y revisión de Jaime.
