import { defineResource } from "@dashild/core";

export const customerResource = defineResource({
  model: "Customer",
  policy: { scope: "instance" },
  navigation: {
    label: "Clientes",
    slug: "customers",
    group: "Operaciones",
    order: 10,
    icon: "users",
  },
  table: {
    searchable: ["firstName", "lastName", "phone", "email"],
    pageSize: 25,
    mobileCards: {
      primary: "firstName",
      secondary: ["lastName", "phone", "email", "user", "onlineBookingBlocked", "active"],
    },
    columns: [
      { field: "firstName", label: "Nombre", sortable: true },
      { field: "lastName", label: "Apellidos", sortable: true },
      { field: "phone", label: "Teléfono", sortable: true },
      { field: "email", label: "Correo" },
      {
        field: "user",
        label: "Cuenta web",
        display: "emailVerified",
        cell: "customer-account-status",
      },
      {
        field: "onlineBookingBlocked",
        label: "Reservas online",
        format: "badge",
        labels: { true: "Bloqueadas", false: "Permitidas" },
        tone: { true: "danger", false: "success" },
      },
      { field: "active", label: "Activo", format: "badge", labels: { true: "Activo", false: "Inactivo" }, tone: { true: "success", false: "neutral" } },
      { field: "createdAt", label: "Alta", sortable: true, format: "date" },
    ],
    filters: [
      { field: "active", type: "boolean", label: "Activo" },
      { field: "onlineBookingBlocked", type: "boolean", label: "Reservas online bloqueadas" },
    ],
    actions: [
      { name: "view" },
      { name: "edit" },
      {
        name: "inviteCustomer",
        label: "Crear acceso / Invitar",
        placement: "row",
        requires: "manageCustomerAccounts",
        icon: "user-plus",
        variant: "outline",
        confirm:
          "Se creará una cuenta web para este cliente y se enviará una invitación por correo. ¿Continuar?",
      },
      {
        name: "linkCustomerAccount",
        label: "Vincular cuenta",
        placement: "row",
        requires: "manageCustomerAccounts",
        icon: "link",
        variant: "outline",
        form: [
          {
            field: "email",
            type: "email",
            label: "Correo de la cuenta",
            rules: { required: true, max: 254 },
          },
        ],
      },
      {
        name: "resendCustomerInvite",
        label: "Reenviar invitación",
        placement: "row",
        requires: "manageCustomerAccounts",
        icon: "send",
        variant: "outline",
      },
      {
        name: "blockCustomerOnline",
        label: "Bloquear reservas online",
        placement: "row",
        requires: "blockCustomerOnline",
        icon: "lock",
        variant: "destructive",
        confirm:
          "Se bloquearán solo las nuevas reservas online. El cliente conserva su cuenta, acceso e historial y el personal podrá seguir creando reservas manuales.",
        form: [
          {
            field: "reason",
            type: "textarea",
            label: "Motivo del bloqueo",
            rules: { required: true, max: 500 },
          },
          {
            field: "until",
            type: "date",
            label: "Bloquear hasta (incluido, opcional)",
            rules: { required: false },
          },
        ],
      },
      {
        name: "unblockCustomerOnline",
        label: "Reactivar reservas online",
        placement: "row",
        requires: "blockCustomerOnline",
        icon: "unlock",
        variant: "outline",
        form: [
          {
            field: "reason",
            type: "textarea",
            label: "Motivo (opcional)",
            rules: { required: false, max: 500 },
          },
        ],
      },
      {
        name: "unlinkCustomerAccount",
        label: "Desvincular cuenta",
        placement: "row",
        requires: "manageCustomerAccounts",
        icon: "unlink",
        variant: "destructive",
        confirm:
          "Se desvinculará la cuenta web de este cliente y se cerrarán sus sesiones. ¿Continuar?",
      },
      {
        name: "mergeCustomers",
        label: "Fusionar en otra ficha",
        placement: "row",
        requires: "mergeCustomers",
        icon: "merge",
        variant: "destructive",
        confirm:
          "La ficha actual quedará como registro fusionado y sus reservas, contactos y notas pasarán a la ficha destino. Si ambas tienen cuenta, primero deben confirmar ambos titulares. ¿Continuar?",
        form: [
          {
            field: "targetCustomerId",
            type: "text",
            label: "ID de la ficha destino",
            rules: { required: true, max: 64 },
          },
          {
            field: "reason",
            type: "textarea",
            label: "Motivo de la fusión",
            rules: { required: true, max: 500 },
          },
        ],
      },
      {
        name: "requestMergeConfirmations",
        label: "Solicitar códigos de fusión",
        placement: "row",
        requires: "mergeCustomers",
        icon: "send",
        variant: "outline",
        form: [
          {
            field: "targetCustomerId",
            type: "text",
            label: "ID de la ficha destino",
            rules: { required: true, max: 64 },
          },
          {
            field: "reason",
            type: "textarea",
            label: "Motivo de la fusión",
            rules: { required: true, max: 500 },
          },
        ],
      },
      {
        name: "reviewCustomerClaim",
        label: "Aprobar reclamación",
        placement: "row",
        requires: "reviewCustomerClaims",
        icon: "check",
        variant: "outline",
        form: [
          {
            field: "verificationId",
            type: "text",
            label: "ID de verificación",
            rules: { required: true, max: 64 },
          },
          {
            field: "note",
            type: "textarea",
            label: "Nota de revisión (opcional)",
            rules: { required: false, max: 500 },
          },
        ],
      },
      {
        name: "rejectCustomerClaim",
        label: "Rechazar reclamación",
        placement: "row",
        requires: "reviewCustomerClaims",
        icon: "x",
        variant: "outline",
        form: [
          {
            field: "verificationId",
            type: "text",
            label: "ID de verificación",
            rules: { required: true, max: 64 },
          },
          {
            field: "note",
            type: "textarea",
            label: "Nota de revisión (opcional)",
            rules: { required: false, max: 500 },
          },
        ],
      },
    ],
  },
  form: {
    fields: [
      {
        field: "firstName",
        type: "text",
        label: "Nombre",
        rules: { required: true, min: 1, max: 120, pattern: "\\S" },
      },
      {
        field: "lastName",
        type: "text",
        label: "Apellidos",
        rules: { required: true, min: 1, max: 120, pattern: "\\S" },
      },
      {
        field: "phone",
        type: "phone",
        label: "Teléfono",
        defaultCountry: "ES",
        rules: { required: true },
      },
      { field: "email", type: "email", label: "Correo electrónico" },
      {
        field: "internalNotes",
        type: "textarea",
        label: "Notas internas",
        rules: { max: 4000 },
      },
      { field: "active", type: "boolean", label: "Activo", default: true },
    ],
  },
});
