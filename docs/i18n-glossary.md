# Glosario y guía de estilo i18n (ES/EN)

**Alcance:** catálogos `src/messages/es.json` y `src/messages/en.json` de Booking Core
(namespaces `common`, `public`, `account`, `panel`, `calendar`, `notifications`,
`privacy`, `security`, `csv`, `errors`). Este documento es una referencia de
traducción y localización; no modifica reglas de dominio ni contratos técnicos.

**Regla base:** ambos catálogos deben mantener **paridad exacta de claves**,
valores no vacíos y los mismos marcadores ICU. Cualquier cambio de estructura o
de clave compartida se coordina con Francisco (interfaces) y se valida con
`tests/unit/i18n.test.ts`.

## 1. Glosario de dominio

| Concepto | Español (ES) | Inglés (EN) | Notas de uso |
| --- | --- | --- | --- |
| Reserva (registro/entidad) | reserva | booking | Panel, estados internos, mensajes de sistema. |
| Cita (cliente) | cita | appointment | Textos de cara al cliente: «Mis citas», «Reservar cita». |
| Reservar cita | reservar cita / reservar | book appointment / book | Botones y CTA. En contextos cortos, «Reservar». |
| Servicio | servicio | service | Catálogo y reserva. |
| Profesional | profesional | professional | Persona que atiende. Evitar «empleado» o «barbero» en textos genéricos. |
| Equipo (recurso staff) | equipo | team | Recurso del panel; no confundir con el rol técnico `staff`. |
| Cliente | cliente | customer | Persona que reserva. Usar «usuario» solo para cuentas de acceso técnico. |
| Usuario | usuario | user | Cuenta de acceso al panel. |
| Negocio | negocio | business | Instalación/empresa que usa Booking Core. |
| Panel | panel | panel | Panel de administración (Dashild). |
| Cuenta | cuenta | account | Cuenta de cliente o de panel. |
| Sesión (autenticación) | sesión | session | No confundir con «sesión grupal». |
| Sesión grupal | sesión grupal | group session | Reserva de plaza en grupo. |
| Iniciar / cerrar sesión | iniciar sesión / cerrar sesión | sign in / sign out | Mantener literal «Iniciar sesión» (protegido por pruebas). |
| Revocar sesión | revocar sesión | revoke session | Acción administrativa o de seguridad. |
| Consentimiento | consentimiento | consent | Preferir «consentimiento»; no usar «permiso» para finalidades. |
| Finalidad | finalidad | purpose | Base del consentimiento. |
| Solicitud de privacidad | solicitud de privacidad | privacy request | Incluye acceso, rectificación, supresión, etc. |
| Acceso | acceso | access | Derecho/solicitud de privacidad. |
| Rectificación | rectificación | rectification | Corregir datos. |
| Supresión | supresión | erasure | No usar «borrado» en textos legales/de privacidad. |
| Portabilidad | portabilidad | portability | Exportación de datos. |
| Limitación | limitación | restriction | Solicitud de restricción del tratamiento. |
| Oposición | oposición | objection | Solicitud de oposición. |
| Anonimización | anonimización | anonymization | Irreversible; no confundir con «seudonimización». |
| Exportación | exportación | export | Datos personales o CSV según contexto. |
| Retención / conservación | retención (política, retención legal) / conservación de datos (título) | retention / data retention | Mantener «retención legal» = legal hold. |
| Notificación | notificación | notification | Interna o por email. |
| Recordatorio | recordatorio | reminder | Recordatorio de cita. |
| Plantilla | plantilla | template | Plantilla de notificación versionada. |
| Verificación en dos pasos | verificación en dos pasos | two-step verification | Término de interfaz; TOTP/MFA como términos técnicos. |
| Verificación adicional (step-up) | verificación adicional | step-up verification | Reautenticación para acciones sensibles. |
| Código de recuperación | código de recuperación | recovery code | Un solo uso. |
| Política de seguridad | política de seguridad | security policy | Configuración del negocio. |
| Estado de reserva | pendiente, confirmada, en curso, completada, cancelada, no presentado, interrumpida, caducada | pending, confirmed, in progress, completed, cancelled, no-show, interrupted, expired | Concordancia ES con «cita» (femenino). «No presentado» es literal protegido. |
| Disponibilidad | disponibilidad | availability | Horarios y huecos. |
| Hueco | hueco | slot | Hueco libre/ocupado. |
| Reprogramar / cancelar | reprogramar / cancelar | reschedule / cancel | En inglés, usar «cancelled» (doble l) de forma coherente. |
| CSV (importar/exportar) | importar / exportar CSV | import / export CSV | Mantener «CSV» en mayúsculas. |
| Lote de importación | lote de importación | import job | Estado `preview` / `completed` / `failed`. |
| Fila / cabecera | fila / cabecera | row / header | Vista previa y errores de CSV. |
| Vista previa | vista previa | preview | Importación CSV. |
| Correo electrónico | correo electrónico | email address | «Correo de la cuenta» = account email (literal protegido). |
| Idioma de interfaz | idioma de la interfaz / idioma | interface language / language | Independiente del formato regional. |
| Formato regional | formato regional (moneda, fecha, zona horaria) | regional format (currency, date, time zone) | Se controla con ajustes del negocio, no con el idioma de interfaz. |
| Zona horaria | zona horaria | time zone | No traducir identificadores IANA. |

### Correspondencia de estados de dominio (referencia)

- **Reserva:** `pending`, `confirmed`, `in_progress`, `completed`, `cancelled`,
  `no_show`, `interrupted`, `expired`.
- **Solicitud de privacidad:** `pending`, `review`, `approved`, `rejected`,
  `executing`, `completed`, `cancelled`. Los catálogos conservan además
  `reviewing` y `executed` por compatibilidad con borradores previos.
- **Tipos de solicitud de privacidad:** `export`, `rectification`, `erasure`,
  `anonymization`, `access`, `portability`. Se conservan `restriction` y
  `objection` como claves heredadas.
- **Notificaciones:** estados `pending`, `sent`, `failed`, `superseded`,
  `dead_letter`; tipos de plantilla `booking_created`, `booking_confirmed`,
  `booking_modified`, `booking_cancelled`, `booking_reminder`. La clave
  `booking_received` se mantiene como alias compatible.
- **CSV:** modos `atomic` / `partial`; estados de fila `valid`, `error`,
  `duplicate`, `imported`; estados de lote `preview`, `completed`, `failed`,
  `expired`.
- **Consentimientos:** finalidades `service`, `marketing`, `cookies`.

## 2. Reglas de estilo

### Tono y tratamiento
- **ES:** tuteo cercano y profesional («tú», «tu cita», «elige»). No usar
  «usted» ni voseo en la interfaz. En textos comerciales de plantilla se permite
  el tono de marca existente, sin inventar promesas ni condiciones.
- **EN:** directo, neutral y natural; «you», sin coloquialismos innecesarios.
- Los textos legales/privacy deben ser neutros y prudentes: describen lo que
  el sistema hace o el negocio ha aprobado, nunca amplían derechos ni plazos.

### Botones, etiquetas y acciones
- **ES:** infinitivo («Guardar», «Cancelar», «Reservar cita», «Iniciar sesión»).
  En instrucciones dentro de frases, imperativo en tú («Revisa», «Elige»).
- **EN:** imperativo/base form («Save», «Cancel», «Book appointment»,
  «Sign in»).
- Sin punto final en botones, etiquetas, títulos ni estados. Las frases
  completas y mensajes de error sí llevan punto final.
- Estados y badges pueden ir capitalizados como valor de etiqueta; dentro de una
  frase, minúscula.

### Mensajes de error y avisos
- **ES:** «No se pudo…» + siguiente paso cuando exista; validación:
  «Revisa los campos marcados.». No culpar al usuario ni mostrar códigos
  técnicos; los códigos de dominio se traducen en `errors.codes.*`.
- **EN:** «Could not…» + next step; «Check the highlighted fields.». Evitar
  pasivas rebuscadas y jerga técnica.
- Diferenciar error (`error`), aviso (`warning`) y confirmación (`notice`/
  `saved`). No anunciar éxito antes de completar la operación.
- Mantener literales ES asegurados por pruebas/E2E (`Iniciar sesión`,
  `Reservar cita`, `Mis citas`, `Saltar al contenido`, `No presentado`,
  estados de reserva, `← Volver al inicio`, etc.). Cambiarlos exige actualizar
  pruebas y coordinarlo.

### Emails y notificaciones
- El idioma del email/plantilla sigue el idioma del destinatario, no el del
  administrador ni el idioma de interfaz del panel.
- Asunto con patrón `Evento · {reference}` (punto medio con espacios).
- Saludo: ES `Hola {name}:` / genérico `Hola:`; EN `Hi {name},` / `Hello,`.
- No incluir tokens, contraseñas, secretos ni PII innecesaria en asuntos,
  cuerpos o plantillas. Respetar la allowlist de variables del dominio.
- Los campos de texto plano no llevan HTML; el cuerpo HTML se sanea y no se
  introduce marcado activo desde traducciones.

### Tipografía y puntuación
- ES: signos de apertura `¿…?` y `¡…!`, puntos suspensivos con carácter `…`,
  separador ` · `, flechas `←`/`→` literales cuando existan.
- EN: apóstrofo recto coherente con el catálogo (`we'll`, `It's`); no mezclar
  comillas tipográficas con rectas sin motivo. Español sin comillas inglesas.
- Nombres propios y siglas sin traducir: Google Maps, WhatsApp, Unsplash, HTML,
  CSV, IP, SMS, TOTP, ICS.
- No añadir ni quitar espacios alrededor de marcadores o flechas.

## 3. Placeholders, ICU y HTML

- **No traducir ni renombrar marcadores:** `{name}`, `{reference}`, `{count}`,
  `{days}`, `{minutes}`, `{hours}`, `{date}`, `{business}`, etc. El conjunto de
  marcadores debe coincidir exactamente entre ES y EN (lo verifica la prueba de
  paridad).
- Si se usa ICU, conservar su sintaxis; por ejemplo:
  `{count, plural, one {# fila} other {# filas}}`. No anidar plurales ni usar
  `select` salvo necesidad real y con revisión técnica.
- No concatenar fragmentos traducidos para formar frases: usar una clave con
  frase completa y marcadores. No insertar etiquetas HTML ni contenido activo
  en cadenas traducidas; si hace falta formato enriquecido, usar el mecanismo
  aprobado de `next-intl` y revisión técnica.
- Escapar correctamente comillas y barras invertidas en JSON; no usar caracteres
  de control ni valores vacíos.
- Mantener los nombres de clave (`camelCase` en general; `snake_case` en
  `common.bookingStatus` y claves de plantilla/eventos que reflejan el dominio).

## 4. Textos legales y revisión profesional

Los textos de privacidad, términos, cookies, consentimiento, aviso legal,
retención y bases jurídicas son **traducciones de contenido aprobado**, no
asesoramiento legal. Trinidad no es abogada ni traductora jurada y **no
certifica validez legal, equivalencia jurídica ni cumplimiento normativo**.
Cualquier texto legal ES/EN debe someterse a **revisión jurídica profesional**
en la jurisdicción aplicable antes de publicarse; las ambigüedades se marcan
para revisión de Lidia/Dolores y la aprobación final corresponde a Daljomar.
No inventar bases jurídicas, derechos, plazos de retención ni fórmulas de
consentimiento.

## 5. Validación

```bash
pnpm exec tsx --test tests/unit/i18n.test.ts
pnpm test:unit
```

Comprobar además JSON válido, paridad de claves, placeholders y ausencia de
valores vacíos. Los cambios en catálogos se limitan a `src/messages/es.json`,
`src/messages/en.json` y esta guía; cualquier cambio de estructura i18n o de
código requiere aprobación técnica de Francisco.
