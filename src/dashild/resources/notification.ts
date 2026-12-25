import { defineResource } from "@dashild/core";

export const notificationResource = defineResource({
  model: "NotificationMessage",
  policy: { scope: "instance" },
  navigation: {
    label: "Notificaciones",
    slug: "notifications",
    group: "Negocio",
    order: 30,
    icon: "mail",
  },
  table: {
    searchable: ["recipient", "subject"],
    pageSize: 25,
    mobileCards: {
      primary: "subject",
      secondary: ["recipient", "status", "kind", "booking", "attempts", "createdAt"],
    },
    columns: [
      { field: "createdAt", label: "Creada", format: "datetime", sortable: true },
      { field: "booking", label: "Reserva", display: "reference" },
      {
        field: "kind",
        label: "Tipo",
        format: "badge",
        labels: {
          booking_created: "Reserva creada",
          booking_confirmed: "Reserva confirmada",
          booking_modified: "Reserva modificada",
          booking_cancelled: "Reserva cancelada",
          booking_reminder: "Recordatorio",
        },
        tone: {
          booking_created: "info",
          booking_confirmed: "success",
          booking_modified: "warning",
          booking_cancelled: "danger",
          booking_reminder: "neutral",
        },
      },
      {
        field: "status",
        label: "Estado",
        format: "badge",
        labels: {
          pending: "Pendiente",
          sent: "Enviado",
          failed: "Fallido",
          superseded: "Reemplazado",
          dead_letter: "Cola de fallos (DLQ)",
        },
        tone: {
          pending: "warning",
          sent: "success",
          failed: "danger",
          superseded: "neutral",
          dead_letter: "danger",
        },
      },
      { field: "recipient", label: "Destinatario" },
      { field: "subject", label: "Asunto" },
      { field: "version", label: "Versión", format: "number", sortable: true },
      { field: "attempts", label: "Intentos", format: "number", sortable: true },
      { field: "lastError", label: "Último error" },
    ],
    filters: [
      {
        field: "status",
        type: "enum",
        label: "Estado",
        optionLabels: {
          pending: "Pendiente",
          sent: "Enviado",
          failed: "Fallido",
          superseded: "Reemplazado",
          dead_letter: "Cola de fallos (DLQ)",
        },
      },
      {
        field: "kind",
        type: "enum",
        label: "Tipo",
        optionLabels: {
          booking_created: "Reserva creada",
          booking_confirmed: "Reserva confirmada",
          booking_modified: "Reserva modificada",
          booking_cancelled: "Reserva cancelada",
          booking_reminder: "Recordatorio",
        },
      },
    ],
    actions: [
      { name: "view" },
      {
        name: "resendNotification",
        label: "Reenviar",
        placement: "row",
        requires: "resendNotification",
        icon: "send",
        variant: "outline",
        confirm: "Se volverá a enviar este correo al destinatario. ¿Continuar?",
      },
    ],
  },
  form: {
    fields: [
      { field: "recipient", type: "email", label: "Destinatario" },
      { field: "subject", type: "text", label: "Asunto" },
      { field: "text", type: "textarea", label: "Texto" },
      { field: "attempts", type: "number", label: "Intentos" },
    ],
  },
});
