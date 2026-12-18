import { defineResource } from "@dashild/core";

export const staffResource = defineResource({
  model: "Staff",
  policy: { scope: "instance" },
  navigation: {
    label: "Personal",
    slug: "staff",
    group: "Operación",
    icon: "user",
  },
  table: {
    searchable: ["firstName", "lastName", "email", "specialty"],
    pageSize: 25,
    mobileCards: {
      primary: "firstName",
      secondary: ["lastName", "specialty", "email", "active", "publiclyBookable"],
    },
    columns: [
      { field: "firstName", label: "Nombre", sortable: true },
      { field: "lastName", label: "Apellidos", sortable: true },
      { field: "specialty", label: "Cargo o especialidad" },
      { field: "email", label: "Correo" },
      { field: "active", label: "Activo", format: "badge" },
      { field: "publiclyBookable", label: "Reservable online", format: "badge" },
      { field: "displayOrder", label: "Orden", format: "number", sortable: true },
    ],
    filters: [
      { field: "active", type: "boolean", label: "Activo" },
      { field: "publiclyBookable", type: "boolean", label: "Reservable online" },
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
        field: "photoUrl",
        type: "text",
        label: "URL de la fotografía",
        rules: { max: 2048, pattern: "^https://[^\\s]+$" },
      },
      { field: "phone", type: "text", label: "Teléfono", rules: { max: 32 } },
      { field: "email", type: "email", label: "Correo electrónico" },
      { field: "specialty", type: "text", label: "Cargo o especialidad", rules: { max: 120 } },
      { field: "bio", type: "textarea", label: "Descripción profesional", rules: { max: 4000 } },
      {
        field: "color",
        type: "text",
        label: "Color del calendario",
        default: "#315FAA",
        rules: { required: true, pattern: "^#[a-fA-F0-9]{6}$" },
      },
      { field: "active", type: "boolean", label: "Activo", default: true },
      {
        field: "publiclyBookable",
        type: "boolean",
        label: "Disponible para reservas públicas",
        default: true,
      },
      {
        field: "displayOrder",
        type: "number",
        label: "Orden",
        default: 0,
        rules: { required: true, min: 0, max: 10_000 },
      },
      {
        field: "services",
        type: "relation",
        relation: "services",
        display: "name",
        multiple: true,
        label: "Servicios",
      },
    ],
  },
});
