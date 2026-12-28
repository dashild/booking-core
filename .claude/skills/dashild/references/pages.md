# Custom pages

Use a page for a screen that is not a CRUD model (calendar, singleton settings,
report). Never create a fake Prisma model or a second route outside the panel.

```ts
// src/dashild/pages/calendar.tsx
import { definePage } from "@dashild/core";
import { prisma } from "../../lib/prisma";

export const calendarPage = definePage({
  slug: "calendar",
  label: "Calendar",
  icon: "calendar",
  group: "Clinic",
  canView: ({ user }) => Boolean(user.organizationId),
  async render({ user, locale, path, searchParams }) {
    const appointments = await prisma.appointment.findMany({
      where: { organizationId: user.organizationId ?? "__none__" },
    });
    return <Calendar appointments={appointments} basePath={path} />;
  },
});
```

Register it in `panel.ts` under `pages: [calendarPage]` (separate from
`resources`).

## Contract

- `PageDefinition<TUser>`, `PageRenderContext<TUser>` and
  `PageAuthorizationContext<TUser>` preserve an extended `CurrentUser`; call
  `definePage<AppUser>({...})` / `definePanel<AppUser>({...})` when `canView` or
  `render` needs app-only user fields. The default is `CurrentUser`.
- `slug` is one URL segment under `panel.path` (`/admin/<slug>`).
- `label`, `icon`, `group`, `order` feed the sidebar; pages share resource
  groups and merge with Dashboard/resources in the same group.
- `canView({ user, locale })` runs on the server every request. Returning false
  hides the nav item and makes a direct visit 404. It defaults to allowing any
  signed-in user.
- `render({ user, locale, path, searchParams })` runs only after authentication
  and `canView`; it can be async and return Server Components.
- Slugs are unique across resources and pages; duplicates throw a descriptive
  error (no silent shadowing). Unknown slugs are 404.
- Unauthenticated requests are redirected to login by `AdminPage`.

## Authorization

`canView` only protects viewing. Every Server Action the page uses must check
`getCurrentUser()` and the role/organization again. Scope database writes to the
authenticated user's organization. A hidden nav link is not authorization.

```ts
"use server";

export async function updateClinicSettings(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) throw new Error("Unauthenticated.");
  if (!user.roles?.includes("ADMIN")) throw new Error("Forbidden.");
  await prisma.organization.update({
    where: { id: user.organizationId! },
    data: { name: String(formData.get("name") ?? "") },
  });
  revalidatePath("/admin/settings");
}
```

## Form helpers

Use `defineFormPage<TUser>` / `PageForm` from `@dashild/admin` for settings and
singleton forms instead of hand-writing markup. `defineFormPage<TUser>` returns a
typed `PageDefinition<TUser>` and passes that user through `canView`/`load`. The
action receives `FormData`
and must authorize on the server; it may return `void`, redirect, or
`SaveResult` for field/root errors and success feedback. `defineFormPage`
resolves options for common fields (`locale`, `timezone`, `country`, `phone`)
from `context.locale`/`context.timezone`, including inside action forms and CSV
imports. `render` remains available for custom layouts.
