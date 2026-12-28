# Dashboard widgets

The dashboard home renders **widgets** above the resource cards. A widget is one
file in `src/dashild/widgets/` registered in `panel.ts`. It runs on the server
and returns plain data.

## Create

```bash
pnpm dashild make:widget RevenueOverview --stats
pnpm dashild make:widget OrdersChart --chart bar
pnpm dashild make:widget LatestOrders --table
```

Flags: `--stats`/`--info`, `--chart [line|area|bar|pie|doughnut]`, `--table`,
`--width full|half|third|two-thirds`, `--no-register`, `--dry-run`. The default
is `stats`. The file is write-once.

Registration adds the import and `widgets: [revenueOverviewWidget]` to
`definePanel`.

## Types

**Stats** returns an array of cards:

```ts
export const revenueOverviewWidget = defineWidget({
  type: "stats",
  title: "Store overview",
  width: "full",
  async data({ db }) {
    const client = db as ScopedClient;
    const count = await client.order.count();
    return [
      {
        label: "Orders",
        value: count,
        description: "All orders",
        descriptionIcon: "shopping-cart",
        color: "info",
      },
    ];
  },
});
```

Item fields: `label`, `value`, `description`, `descriptionIcon`, `color`
(`default|info|success|warning|danger`), `chart` (sparkline numbers), `href`.

**Chart** returns labels and datasets:

```ts
export const ordersChartWidget = defineWidget({
  type: "chart",
  chart: "doughnut",
  title: "Orders by status",
  width: "half",
  async data({ db }) {
    return {
      labels: ["Pending", "Paid", "Shipped"],
      datasets: [{ label: "Orders", data: [1, 2, 3] }],
    };
  },
});
```

`chart` is `line`, `area`, `bar`, `pie` or `doughnut`. Pie/doughnut use the first
dataset. A dataset `color` is optional; omit it to use the palette. Dataset
`label` accepts `LocalizedText` (`string | { en, es }`) and is resolved with the
active panel locale for legends and the accessible chart data table. Chart
widgets expose a localized `role="img"` summary plus an expandable data table;
table widgets emit a caption and scoped row/column headers.

**Table** returns columns and rows:

```ts
export const latestOrdersWidget = defineWidget({
  type: "table",
  title: "Latest orders",
  width: "half",
  empty: "No orders yet.",
  columns: [
    { field: "number", label: "Number" },
    { field: "customer", label: "Customer", display: "name" },
    { field: "total", label: "Total", format: "currency", currency: "EUR" },
    { field: "createdAt", label: "Created", format: "datetime" },
  ],
  async data({ db }) {
    // Return rows. For a relation column, return { id, display }.
    return [];
  },
});
```

Columns use resource formats (`text`, `number`, `currency`, `date`, `datetime`,
`badge`, `json`). `display` flattens a relation.

## Context and security

`data({ db, user, locale, formatLocale, filters, now })`:

- `db` is Prisma extended with the user's policy scope. It is `unknown`; cast it
  to the delegates you use, exactly like an action handler. Never import Prisma
  directly for tenant data.
- `user` is the generic `CurrentUser` (cast for custom fields).
- `formatLocale` is the regional BCP 47 locale for `Intl` formatting.
- `filters` contains normalized values declared in `panel.dashboardFilters`.
- `now` is stable for ranges.

`canView: ({ user }) => boolean` hides a widget before `data()` runs. It is UI
only; the scope on `db` is the security boundary. A thrown error becomes a
generic “could not be loaded” card and is logged server-side.

## Dashboard filters and preferences

`panel.dashboardFilters` declares shared filters (`dateRange`, `text`, `select`,
`boolean`). For per-user `order`/`widths`/`hidden`, prefer the safe JSON-field
helper instead of passing an unconstrained base client:

```ts
import { definePanel, jsonFieldWidgetPreferences } from "@dashild/core";

export const panel = definePanel({
  // ...
  widgetPreferences: jsonFieldWidgetPreferences({
    model: "User",
    field: "dashboardPreferences",
  }),
});
```

The runtime executes it against its base Prisma client and enforces
`where: { [userField]: user.id }` (`userField` defaults to `"id"`), so every
role can save its own row without receiving a raw client. Custom adapters
receive the policy-scoped `{ user, db, preferences }` context.
`widgetPreferencesAction` may return `WidgetPreferencesSaveResult`
(`{ ok, message? }`); the customize form shows accessible status/alert feedback.
Legacy `void` actions are treated as success. `applyWidgetPreferences` and
`normalizeWidgetPreferences` are exported.

## Layout

`width`: `full` (stats/table default), `half` (chart default), `third`,
`two-thirds`. `sort`: lower first. Stats cards lay themselves out
automatically.

## Verify

```bash
pnpm dashild doctor
pnpm build
```

Open `/admin` while signed in and confirm the widget renders. Do not add a page
per widget; the dashboard already renders them.

## Mobile cards and custom widgets

Add `mobileCards: true` (or `{ primary, secondary }`) to a table widget to
render cards below `md` while keeping the table on desktop. A `type: "custom"`
widget can either return Server Components from `render({ db, user, locale, now })`
or expose `component` + serializable `data()` with `registerWidget` on the
client. `canView` always runs server-side before loading/rendering.
