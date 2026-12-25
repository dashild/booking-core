import { defineResource } from "@dashild/core";

/**
 * Recurso interno para las cuentas de Better Auth.
 *
 * Se registra solo en el runtime (`resources.ts` → `createRuntime`), no en
 * `panel.resources`, así que no aparece en navegación ni rutas del panel. Su
 * único propósito es que Dashild pueda validar `Staff.user` bajo una política
 * (DSH-A) cuando el hook crea o vincula la cuenta. Las cuentas se gestionan
 * mediante `Staff.panelRole` y los casos de uso de dominio; este recurso no
 * permite crear, editar ni borrar desde el panel.
 */
export const userResource = defineResource({
  model: "User",
  policy: { scope: "instance" },
  navigation: {
    label: "Cuentas",
    slug: "users",
    group: "Sistema",
    order: 999,
    icon: "user",
  },
  table: {
    columns: [
      { field: "name", label: "Nombre", sortable: true },
      { field: "email", label: "Correo" },
      { field: "role", label: "Rol" },
    ],
  },
  form: {
    fields: [],
  },
});
