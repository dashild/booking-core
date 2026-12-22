import { defineResource } from "@dashild/core";

export const notificationResource = defineResource({
  model: "BookingNotification",
  policy: { scope: "instance" },
  navigation: {
    label: "Notificaciones",
    slug: "notifications",
    group: "Operación",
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
      { field: "kind", label: "Tipo", format: "badge" },
      {
        field: "status",
        label: "Estado",
        format: "badge",
        tone: { pending: "accent", sent: "green", failed: "danger" },
      },
      { field: "recipient", label: "Destinatario" },
      { field: "subject", label: "Asunto" },
      { field: "attempts", label: "Intentos", format: "number", sortable: true },
      { field: "lastError", label: "Último error" },
    ],
    filters: [
      { field: "status", type: "enum", label: "Estado" },
      { field: "kind", type: "enum", label: "Tipo" },
    ],
    actions: [
      { name: "view" },
      {
        name: "resendNotification",
        label: "Reenviar",
        placement: "row",
        requires: "resendNotification",
        icon: "mail",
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
