import assert from "node:assert/strict";
import test from "node:test";

import { translateDomainMessage } from "../../src/i18n/translate-domain-error";
import {
  defaultLocale,
  locales,
  matchAcceptLanguage,
  matchLocale,
  normalizeLocale,
  resolveAppLocale,
  resolveUserLocale,
} from "../../src/i18n/config";
import en from "../../src/messages/en.json";
import es from "../../src/messages/es.json";

type Catalog = Record<string, unknown>;

function isRecord(value: unknown): value is Catalog {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function collectLeaves(
  value: unknown,
  prefix = "",
  leaves = new Map<string, string>(),
): Map<string, string> {
  if (isRecord(value)) {
    for (const [key, child] of Object.entries(value)) {
      collectLeaves(child, prefix ? `${prefix}.${key}` : key, leaves);
    }
  } else {
    assert.equal(typeof value, "string", `La clave ${prefix} debe ser texto`);
    leaves.set(prefix, value as string);
  }
  return leaves;
}

function placeholders(message: string): string[] {
  return [...message.matchAll(/\{([A-Za-z0-9_]+)(?=[,}])/g)]
    .map((match) => match[1])
    .sort();
}

function richTags(message: string): string[] {
  return [...message.matchAll(/<\/?([A-Za-z][A-Za-z0-9]*)\s*>/g)]
    .map((match) => match[1])
    .sort();
}

const esLeaves = collectLeaves(es);
const enLeaves = collectLeaves(en);

test("catálogos i18n: paridad exacta de claves anidadas ES/EN", () => {
  const esKeys = [...esLeaves.keys()].sort();
  const enKeys = [...enLeaves.keys()].sort();
  assert.deepEqual(enKeys, esKeys);
});

test("catálogos i18n: valores no vacíos y marcadores ICU consistentes", () => {
  for (const [locale, leaves] of [
    ["es", esLeaves],
    ["en", enLeaves],
  ] as const) {
    for (const [key, value] of leaves) {
      assert.ok(value.trim().length > 0, `Valor vacío en ${locale}: ${key}`);
      assert.equal(
        value.includes("\u0000"),
        false,
        `Carácter inválido en ${locale}: ${key}`,
      );
    }
  }
  for (const [key, esValue] of esLeaves) {
    const enValue = enLeaves.get(key);
    assert.ok(enValue !== undefined, `Falta ${key} en inglés`);
    assert.deepEqual(
      placeholders(enValue),
      placeholders(esValue),
      `Marcadores ICU distintos en ${key}`,
    );
    assert.deepEqual(
      richTags(enValue),
      richTags(esValue),
      `Etiquetas enriquecidas distintas en ${key}`,
    );
  }
});

test("catálogos i18n: namespaces base y claves críticas existen", () => {
  const requiredNamespaces = [
    "common",
    "public",
    "account",
    "panel",
    "calendar",
    "notifications",
    "privacy",
    "security",
    "csv",
    "errors",
  ];
  const catalog = es as Catalog;
  const english = en as Catalog;
  for (const namespace of requiredNamespaces) {
    assert.ok(isRecord(catalog[namespace]), `Falta namespace ${namespace} en ES`);
    assert.ok(isRecord(english[namespace]), `Falta namespace ${namespace} en EN`);
  }

  const criticalKeys = [
    "common.nav.skipToContent",
    "common.nav.myAccount",
    "common.nav.bookAppointment",
    "common.actions.backHomeArrow",
    "common.bookingStatus.pending",
    "common.bookingStatus.confirmed",
    "common.bookingStatus.in_progress",
    "common.bookingStatus.completed",
    "common.bookingStatus.cancelled",
    "common.bookingStatus.no_show",
    "common.bookingStatus.interrupted",
    "common.bookingStatus.expired",
    "common.language.label",
    "common.language.save",
    "common.language.error",
    "public.hero.titleLine1",
    "public.services.title",
    "templates.norte-barberia.hero.titleLine1",
    "templates.norte-barberia.gallery.images.chair",
    "templates.centro-estetica.hero.titleLine1",
    "templates.centro-estetica.meta.titleWithCity",
    "templates.centro-estetica.gallery.images.facial",
    "public.footer.legal.privacy",
    "public.location.openMaps",
    "account.nav.bookings",
    "account.auth.loginTitle",
    "account.auth.emailLabel",
    "account.auth.accountEmailLabel",
    "account.bookings.title",
    "account.bookings.upcomingEmpty",
    "account.bookings.historyEmpty",
    "account.bookingDetail.back",
    "panel.actions.linkAccount",
    "panel.resources.customerAccountEmail",
    "calendar.views.month",
    "notifications.statuses.pending",
    "notifications.kinds.booking_confirmed",
    "notifications.reminders.minutesBefore",
    "privacy.requests.title",
    "privacy.consents.purposes.marketing",
    "privacy.export.download",
    "security.sessions.revokeAll",
    "security.mfa.title",
    "security.stepUp.required",
    "csv.import.confirm",
    "csv.export.download",
    "errors.invalidLocale",
    "errors.codes.SLOT_UNAVAILABLE",
    "public.legal.pages.privacy.title",
    "public.legal.pages.terms.sections.changes.cancelAllowed",
    "public.legal.pages.cookies.sections.used.items.theme",
    "public.legal.pages.legalNotice.sections.identification.intro",
    "public.legal.pages.credits.sections.templateAssets.intro",
    "public.booking.title",
    "public.booking.viewTimes",
    "public.booking.confirm",
    "public.booking.accountPrompt",
    "public.confirmation.registeredTitle",
    "public.confirmation.statuses.pending",
    "public.guest.addToCalendar",
    "public.verify.title",
    "common.localeOptions.es",
    "account.notifications.title",
    "account.notifications.summaryNone",
    "account.preferences.title",
    "account.preferences.consentsTitle",
    "notifications.panel.title",
    "notifications.panel.myNotifications",
    "notifications.actions.saved",
    "notifications.management.channelAndVersion",
    "privacy.customer.title",
    "privacy.customer.legalLinks",
    "privacy.panel.title",
    "privacy.actions.requestCreated",
    "panel.extensions.title",
    "panel.extensions.publicModeSummary",
    "panel.extensions.contact.verificationCode",
    "panel.account.title",
    "panel.account.roleAndEmailHelp",
    "security.stepUp.centerTitle",
    "security.mfa.setupStep1",
    "security.sessions.timeline",
    "security.actions.tooManyAttempts",
    "security.notices.mfaEnabled",
    "auth.login.title",
    "auth.login.emailLabel",
    "auth.login.passwordLabel",
    "auth.forgot.title",
    "auth.reset.title",
    "auth.twoFactor.title",
    "auth.customer.loginTitle",
    "auth.customer.registerTitle",
    "auth.customer.forgotSubmit",
    "auth.customer.resetSubmit",
    "auth.customer.verifyTitle",
    "auth.customer.acceptSubmit",
    "account.claim.send",
    "account.claim.submit",
    "account.bookings.cancelDialog.confirm",
    "account.bookings.reschedule.confirm",
    "account.bookingDetail.reasonLabel",
    "panel.media.uploadFile",
    "panel.appearance.fontSample",
    "panel.roles.staffOption",
    "panel.bookingCreate.create",
    "calendar.loadingBookings",
    "public.demoBanner.title",
    "errors.pages.notFoundTitle",
    "errors.domain.booking.slotUnavailable",
    "errors.domain.extension.customerNotFound",
    "errors.domain.csv.invalidContent",
    "errors.domain.privacy.requestNotFound",
    "errors.domain.auth.stepUpRequired",
    "errors.domain.auth.mfaEnrollmentRequired",
    "errors.domain.auth.permissionDenied",
  ];
  for (const key of criticalKeys) {
    assert.ok(esLeaves.has(key), `Falta clave crítica ES: ${key}`);
    assert.ok(enLeaves.has(key), `Falta clave crítica EN: ${key}`);
  }
});

test("catálogos i18n: textos ES existentes se preservan para pruebas", () => {
  assert.equal(es.common.actions.backHomeArrow, "← Volver al inicio");
  assert.equal(es.common.nav.skipToContent, "Saltar al contenido");
  assert.equal(es.common.nav.myAccount, "Mi cuenta");
  assert.equal(es.common.nav.bookAppointment, "Reservar cita");
  assert.equal(es.account.auth.loginTitle, "Iniciar sesión");
  assert.equal(es.account.auth.emailLabel, "Correo electrónico");
  assert.equal(es.account.auth.accountEmailLabel, "Correo de la cuenta");
  assert.equal(es.panel.resources.customerAccountEmail, "Correo de la cuenta");
  assert.equal(es.account.bookings.title, "Mis citas");
  assert.equal(es.account.bookings.upcomingEmpty, "No tienes citas próximas.");
  assert.equal(es.account.bookings.historyEmpty, "Todavía no hay citas anteriores.");
  assert.equal(es.account.bookingDetail.back, "← Volver a mis citas");
  assert.equal(es.public.hero.titleLine1, "Corte clásico.");
  assert.equal(es.public.services.title, "Servicios y precios");
  assert.equal(es.templates["norte-barberia"].hero.titleLine1, "Corte clásico.");
  assert.equal(es.templates["norte-barberia"].services.title, "Servicios y precios");
  assert.equal(es.templates["centro-estetica"].hero.eyebrow, "Centro de estética");
  assert.equal(es.templates["centro-estetica"].hero.titleLine1, "Tu piel,");
  assert.equal(es.common.bookingStatus.pending, "Pendiente");
  assert.equal(es.common.bookingStatus.confirmed, "Confirmada");
  assert.equal(es.common.bookingStatus.in_progress, "En curso");
  assert.equal(es.common.bookingStatus.completed, "Completada");
  assert.equal(es.common.bookingStatus.cancelled, "Cancelada");
  assert.equal(es.common.bookingStatus.no_show, "No presentado");
  assert.equal(es.common.bookingStatus.interrupted, "Interrumpida");
  assert.equal(es.common.bookingStatus.expired, "Caducada");
  assert.equal(es.public.legal.pages.privacy.title, "Política de privacidad");
  assert.equal(es.public.legal.pages.terms.title, "Términos y condiciones");
  assert.equal(es.public.legal.pages.cookies.title, "Política de cookies");
  assert.equal(es.public.legal.pages.legalNotice.title, "Aviso legal");
  assert.equal(es.public.legal.pages.credits.title, "Créditos y licencias");
  assert.equal(es.public.booking.title, "Reservar cita");
  assert.equal(es.public.booking.viewTimes, "Ver horas");
  assert.equal(es.public.booking.confirm, "Confirmar reserva");
  assert.equal(es.public.confirmation.registeredTitle, "Reserva registrada");
  assert.equal(es.public.guest.addToCalendar, "Añadir al calendario (.ics)");
  assert.equal(es.public.verify.title, "Verificar correo");
  assert.equal(es.account.notifications.title, "Notificaciones");
  assert.equal(es.account.preferences.title, "Preferencias de contacto");
  assert.equal(es.notifications.panel.myNotifications, "Mis notificaciones");
  assert.equal(es.privacy.customer.title, "Privacidad");
  assert.equal(es.privacy.panel.requestsTitle, "Solicitudes de privacidad");
  assert.equal(es.panel.extensions.title, "Clientes: extensiones");
  assert.equal(es.panel.account.title, "Mi cuenta");
  assert.equal(es.security.title, "Seguridad");
  assert.equal(es.security.mfa.title, "Verificación en dos pasos");
  assert.equal(es.security.mfa.disable, "Desactivar verificación en dos pasos");
  assert.equal(
    es.security.sessions.confirmRevokeAll,
    "Confirmo que quiero cerrar todas mis sesiones",
  );
  assert.equal(es.security.policy.save, "Guardar política");
  assert.equal(es.auth.login.title, "Iniciar sesión");
  assert.equal(es.auth.login.emailLabel, "Email");
  assert.equal(es.auth.login.passwordLabel, "Contraseña");
  assert.equal(es.auth.customer.emailLabel, "Correo electrónico");
  assert.equal(es.auth.customer.loginSubmit, "Iniciar sesión");
  assert.equal(es.auth.customer.registerTitle, "Crear cuenta");
  assert.equal(
    es.auth.customer.forgotSubmit,
    "Enviar enlace de recuperación",
  );
  assert.equal(es.auth.customer.resetTitle, "Nueva contraseña");
  assert.equal(es.auth.customer.resetSubmit, "Guardar contraseña");
  assert.equal(es.account.claim.send, "Enviar código");
  assert.equal(es.account.claim.submit, "Reclamar historial");
  assert.equal(es.account.bookings.cancelDialog.trigger, "Cancelar cita");
  assert.equal(es.public.demoBanner.title, "Demo pública");
  assert.equal(es.errors.pages.notFoundTitle, "Esta página no existe");
});

test("i18n: translateDomainMessage traduce errores de dominio ES/EN y conserva fallback", () => {
  const representative = [
    ["La franja seleccionada ya no está disponible.", "The selected slot is no longer available."],
    ["Cliente no encontrado.", "Customer not found."],
    ["El contenido CSV no es válido.", "The CSV content is not valid."],
    ["Solicitud de privacidad no encontrada.", "Privacy request not found."],
    ["La clave de plantilla no es válida.", "The template key is not valid."],
    ["Necesitas volver a verificar tu identidad para realizar esta acción.", "You need to verify your identity again to perform this action."],
    ["Debes activar la verificación en dos pasos en Seguridad antes de continuar.", "You must enable two-step verification in Security before continuing."],
    ["No tienes permiso para realizar esta acción.", "You do not have permission to perform this action."],
    ["Falta el destino de la lista de espera.", "The waiting list target is missing."],
    ["El rango de fechas preferido no es válido.", "The preferred date range is invalid."],
    ["Alguna plaza no es cancelable.", "At least one place cannot be cancelled."],
    ["La serie no genera ninguna ocurrencia válida.", "The series does not generate any valid occurrences."],
  ] as const;
  for (const [spanish, english] of representative) {
    assert.equal(translateDomainMessage("es", spanish), spanish);
    assert.equal(translateDomainMessage("en", spanish), english);
    assert.equal(translateDomainMessage("en-US", spanish), english);
  }
  assert.equal(
    translateDomainMessage("en", "No quedan plazas suficientes (3 disponibles)."),
    "Not enough places remain (3 available).",
  );
  assert.equal(
    translateDomainMessage("en", "Indica el correo del beneficiario."),
    "Enter the beneficiary email address.",
  );
  assert.equal(translateDomainMessage("en", "Mensaje dinámico 123."), "Mensaje dinámico 123.");
  assert.equal(translateDomainMessage("fr-FR", "Cliente no encontrado."), "Cliente no encontrado.");
  assert.equal(translateDomainMessage("en", "Customer not found."), "Customer not found.");
  assert.equal(translateDomainMessage("en", ""), "");
});

test("i18n: normalización de locales regionales y fallback a español", () => {
  assert.deepEqual([...locales], ["es", "en"]);
  assert.equal(defaultLocale, "es");

  assert.equal(normalizeLocale("es"), "es");
  assert.equal(normalizeLocale("es-ES"), "es");
  assert.equal(normalizeLocale("es_ES"), "es");
  assert.equal(normalizeLocale("ES-es"), "es");
  assert.equal(normalizeLocale("en"), "en");
  assert.equal(normalizeLocale("en-US"), "en");
  assert.equal(normalizeLocale("en_GB"), "en");
  assert.equal(normalizeLocale("fr-FR"), "es");
  assert.equal(normalizeLocale("fr-FR", "en"), "en");
  assert.equal(normalizeLocale(""), "es");
  assert.equal(normalizeLocale(null), "es");

  assert.equal(matchLocale("es-419"), "es");
  assert.equal(matchLocale("en-AU"), "en");
  assert.equal(matchLocale("fr-FR"), null);
  assert.equal(matchLocale(undefined), null);
});

test("i18n: Accept-Language respeta pesos y descarta idiomas no soportados", () => {
  assert.equal(matchAcceptLanguage("es-MX,es;q=0.9,en;q=0.8"), "es");
  assert.equal(matchAcceptLanguage("fr-FR,en-US;q=0.8,es;q=0.5"), "en");
  assert.equal(matchAcceptLanguage("pt-BR,fr;q=0.7"), null);
  assert.equal(matchAcceptLanguage("en;q=0, es;q=0.4"), "es");
  assert.equal(matchAcceptLanguage(""), null);
  assert.equal(matchAcceptLanguage(undefined), null);
});

test("i18n: resolución de locale cookie → negocio → cabecera → es", () => {
  assert.equal(
    resolveAppLocale({
      cookieLocale: "en",
      businessLocale: "es-ES",
      acceptLanguage: "es-ES,es;q=0.9",
    }),
    "en",
  );
  assert.equal(
    resolveAppLocale({
      cookieLocale: null,
      businessLocale: "en-US",
      acceptLanguage: "es-ES,es;q=0.9",
    }),
    "en",
  );
  assert.equal(
    resolveAppLocale({
      cookieLocale: null,
      businessLocale: null,
      acceptLanguage: "en-GB,en;q=0.9",
    }),
    "en",
  );
  assert.equal(resolveAppLocale({}), "es");
  assert.equal(
    resolveAppLocale({
      cookieLocale: "fr-FR",
      businessLocale: "de-DE",
      acceptLanguage: "it-IT",
    }),
    "es",
  );
});

test("i18n: locale de usuario/panel prevalece sobre fallback", () => {
  assert.equal(resolveUserLocale("en-US", "es-ES"), "en");
  assert.equal(resolveUserLocale(null, "en-GB"), "en");
  assert.equal(resolveUserLocale("fr-FR", "es-ES"), "es");
  assert.equal(resolveUserLocale("", null), "es");
  assert.equal(resolveUserLocale(undefined, "en"), "en");
});
