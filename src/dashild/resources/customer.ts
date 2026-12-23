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
      secondary: ["lastName", "phone", "email", "user", "active"],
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
      { field: "active", label: "Activo", format: "badge", labels: { true: "Activo", false: "Inactivo" }, tone: { true: "success", false: "neutral" } },
      { field: "createdAt", label: "Alta", sortable: true, format: "date" },
    ],
    filters: [{ field: "active", type: "boolean", label: "Activo" }],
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
        name: "unlinkCustomerAccount",
        label: "Desvincular cuenta",
        placement: "row",
        requires: "manageCustomerAccounts",
        icon: "unlink",
        variant: "destructive",
        confirm:
          "Se desvinculará la cuenta web de este cliente y se cerrarán sus sesiones. ¿Continuar?",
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
