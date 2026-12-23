import { defineResource } from "@dashild/core";

export const serviceResource = defineResource({
  model: "Service",
  policy: { scope: "instance" },
  navigation: { label: "Servicios", slug: "services", group: "Negocio", order: 20, icon: "tag" },
  table: {
    searchable: ["name", "slug"],
    mobileCards: {
      primary: "name",
      secondary: ["priceCents", "durationMinutes", "active"],
    },
    columns: [
      { field: "name", label: "Nombre", sortable: true },
      { field: "color", label: "Color", format: "color" },
      {
        field: "priceCents",
        label: "Precio",
        sortable: true,
        format: "currency",
        currency: "EUR",
        minorUnits: true,
      },
      { field: "durationMinutes", label: "Duración (min)", sortable: true },
      { field: "active", label: "Activo", format: "badge", labels: { true: "Activo", false: "Inactivo" }, tone: { true: "success", false: "neutral" } },
    ],
    filters: [{ field: "active", type: "boolean", label: "Activo" }],
  },
  form: {
    fields: [
      { field: "name", type: "text", label: "Nombre", rules: { required: true, min: 1, max: 120, pattern: "\\S" } },
      { field: "slug", type: "text", label: "Slug", rules: { required: true, max: 120, pattern: "^[a-z0-9]+(?:-[a-z0-9]+)*$" } },
      { field: "description", type: "textarea", label: "Descripción", rules: { max: 2000 } },
      {
        field: "priceCents",
        type: "number",
        label: "Precio (€)",
        format: "currency",
        currency: "EUR",
        minorUnits: true,
        rules: { required: true, min: 0, max: 100_000 },
      },
      { field: "durationMinutes", type: "number", label: "Duración (min)", rules: { required: true, min: 1, max: 1440 } },
      { field: "bufferMinutes", type: "number", label: "Margen posterior (min)", default: 0, rules: { required: true, min: 0, max: 1440 } },
      {
        field: "imageUrl",
        type: "url",
        label: "Imagen",
        component: "image-field",
        allowRelative: true,
      },
      {
        field: "color",
        type: "color",
        label: "Color del calendario",
        presets: ["#D97706", "#B45309", "#0F766E", "#9A3412", "#0369A1", "#4D7C0F"],
      },
      { field: "active", type: "boolean", label: "Activo", default: true },
      { field: "displayOrder", type: "number", label: "Orden", default: 0, rules: { required: true, min: 0, max: 10_000 } },
    ],
  },
});
