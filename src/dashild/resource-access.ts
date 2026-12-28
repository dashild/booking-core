import type { ResourceDefinition } from "@dashild/core";

import { currentUserCan } from "../domain/rbac";

function filterMobileCards(
  mobileCards: ResourceDefinition["table"]["mobileCards"],
  hiddenFields: ReadonlySet<string>,
): ResourceDefinition["table"]["mobileCards"] {
  if (!mobileCards || typeof mobileCards !== "object") return mobileCards;
  return {
    ...mobileCards,
    ...(mobileCards.secondary
      ? {
          secondary: mobileCards.secondary.filter(
            (field) => !hiddenFields.has(field),
          ),
        }
      : {}),
  };
}

function filterResource(
  resource: ResourceDefinition,
  hiddenColumns: ReadonlySet<string>,
  hiddenFormFields: ReadonlySet<string>,
): ResourceDefinition {
  if (hiddenColumns.size === 0 && hiddenFormFields.size === 0) return resource;
  const searchable = resource.table.searchable;
  return {
    ...resource,
    table: {
      ...resource.table,
      columns: resource.table.columns.filter(
        (column) => !hiddenColumns.has(column.field),
      ),
      ...(searchable
        ? {
            searchable: searchable.filter(
              (field) => !hiddenColumns.has(field),
            ),
          }
        : {}),
      mobileCards: filterMobileCards(resource.table.mobileCards, hiddenColumns),
    },
    form: {
      ...resource.form,
      fields: resource.form.fields.filter(
        (field) => !hiddenFormFields.has(field.field),
      ),
    },
  };
}

/**
 * Field-level permissions on the Dashild adapter: the resource definitions
 * sent to the panel hide contact/notes fields the user cannot view or edit.
 * The server write hooks and domain use cases enforce the same permissions
 * even if a field is submitted manually.
 */
export function resourceForUser(
  resource: ResourceDefinition,
  user: unknown,
): ResourceDefinition {
  if (resource.model === "Customer") {
    const canViewContact = currentUserCan(user, "customer.view_contact");
    const canEditContact = currentUserCan(user, "customer.edit_contact");
    const canViewNotes = currentUserCan(user, "customer.view_notes");
    const canEditNotes = currentUserCan(user, "customer.edit_notes");
    const hiddenColumns = new Set<string>([
      ...(!canViewContact ? ["phone", "email"] : []),
      ...(!canViewNotes ? ["internalNotes"] : []),
    ]);
    const hiddenFormFields = new Set<string>([
      ...(!canEditContact ? ["phone", "email"] : []),
      ...(!canEditNotes ? ["internalNotes"] : []),
    ]);
    return filterResource(resource, hiddenColumns, hiddenFormFields);
  }
  if (resource.model === "Staff") {
    const canViewContact = currentUserCan(user, "staff.view_contact");
    const hidden = canViewContact ? [] : ["phone", "email"];
    return filterResource(
      resource,
      new Set(hidden),
      new Set(hidden),
    );
  }
  if (resource.model === "Booking") {
    const canViewNotes = currentUserCan(user, "booking.view_notes");
    const canEditNotes = currentUserCan(user, "booking.edit_notes");
    return filterResource(
      resource,
      new Set(canViewNotes ? [] : ["customerNotes", "internalNotes"]),
      new Set(canEditNotes ? [] : ["customerNotes", "internalNotes"]),
    );
  }
  return resource;
}

export function resourcesForUser(
  resources: readonly ResourceDefinition[],
  user: unknown,
): ResourceDefinition[] {
  return resources.map((resource) => resourceForUser(resource, user));
}
