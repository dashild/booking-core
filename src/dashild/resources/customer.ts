import { defineResource } from "@dashild/core";

export const customerResource = defineResource({
  model: "Customer",
  policy: { scope: "instance" },
  navigation: {
    label: "Clientes",
    slug: "customers",
    group: "Operación",
    icon: "users",
  },
  table: {
    searchable: ["firstName", "lastName", "phone", "email"],
    pageSize: 25,
    mobileCards: {
      primary: "firstName",
      secondary: ["lastName", "phone", "email", "active"],
    },
    columns: [
      { field: "firstName", label: "Nombre", sortable: true },
      { field: "lastName", label: "Apellidos", sortable: true },
      { field: "phone", label: "Teléfono", sortable: true },
      { field: "email", label: "Correo" },
      { field: "active", label: "Activo", format: "badge" },
      { field: "createdAt", label: "Alta", sortable: true, format: "date", cell: "businessDate" },
    ],
    filters: [{ field: "active", type: "boolean", label: "Activo" }],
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
        type: "text",
        label: "Teléfono",
        rules: { required: true, max: 32, pattern: "^\\+?[0-9 ]{6,32}$" },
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
