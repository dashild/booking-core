# Resources

A resource describes one Prisma model: table, form, filters, navigation, and
actions. It is a serializable data file. Dashild renders it through one route;
there is no page to create.

## Anatomy

```ts
import { defineResource } from "@dashild/core";

export const customerResource = defineResource({
  model: "Customer",
  navigation: {
    label: "Customers",
    slug: "customers",
    group: "Sales",
    icon: "users",
    order: 10,
  },
  table: {
    searchable: ["name", "email"],
    pageSize: 25,
    columns: [
      { field: "name", sortable: true },
      { field: "email", sortable: true },
      {
        field: "status",
        format: "badge",
        tone: { ACTIVE: "green", LEAD: "danger" },
      },
      { field: "organization", display: "name", sortable: true },
    ],
    filters: [
      { field: "status", type: "enum" },
      { field: "organization", type: "relation", display: "name" },
    ],
  },
  form: {
    fields: [
      { field: "name", type: "text", rules: { required: true } },
      { field: "email", type: "email", rules: { required: true } },
      { field: "status", type: "select" },
      {
        field: "organization",
        type: "relation",
        relation: "organization",
        display: "name",
      },
      { field: "notes", type: "textarea" },
      { field: "tags", type: "relation", relation: "tags", multiple: true, display: "name" },
      { field: "avatar", type: "bytes" },
    ],
  },
  policy: { scope: "organization" },
});
```

`policy` is a marker. The string is arbitrary (`"organization"`, `"public"`,
`"author"`...); it only signals that the resource is protected. The real rules
live in `policies.ts`.

## Generate

```bash
pnpm dashild make:resource Customer
```

- Writes `src/dashild/resources/customer.ts` from the Prisma metadata.
- Registers it in `src/dashild/panel.ts`.
- Adds a fail-closed entry (`scope: () => null`) to `policies.ts`.
- Write-once: it never overwrites an existing resource.
- Options: `--dir`, `--metadata`, `--cwd`, `--dry-run`, `--no-register`.

After editing the schema, run `pnpm prisma generate` before `make:resource`.
`migrate dev` writes the migration but does not regenerate Dashild metadata on
Prisma 7.10, so the new models would be missing.

## Field types

| Type | Control |
| --- | --- |
| `text` | Input |
| `textarea` | Multiline input |
| `email` | Email input |
| `password` | Password input |
| `number` | Number input |
| `boolean` | Switch |
| `date` / `datetime` | Date pickers |
| `select` | Select (use for Prisma enums) |
| `relation` | Select; `multiple: true` for m2m |
| `json` | Textarea with JSON validation |
| `list` | JSON array (scalar lists) |
| `bytes` | File picker; base64 on the wire |
| `locale` | Localized locale select (normalizes BCP 47, e.g. `es-ES`) |
| `timezone` | Grouped IANA timezone select (e.g. `Europe/Madrid`) |
| `country` | Localized ISO 3166-1 alpha-2 select (e.g. `ES`) |
| `phone` | Country-prefix select + national input; stores E.164 (`+34612345678`) |
| `currency` | Localized ISO 4217 currency select (e.g. `EUR`) |
| `color` | Hex input + swatch presets + color-wheel dialog; stores `#RRGGBB` (`#RRGGBBAA` with `allowAlpha`) |
| `time` | Native time input; stores `HH:mm` (`HH:mm:ss` with `withSeconds`; `24:00` with `allowEndOfDay`) |
| `url` | URL input + safe preview link; `allowRelative` accepts `/path` |

`rules`: `required`, `min`, `max`, `pattern`. `default` sets an initial value.
`component` points to a field registered with `registerField`.

Numeric fields (`number`) accept the string a number input submits and convert
it on the server (`Int`/`Float` become numbers, `Decimal`/`BigInt` stay strings).
`min`/`max` compare numeric magnitude, not string length. Blank optional fields
stay empty (`null`), never `0`; use `required: true` when a value is mandatory.

Clearing an optional nonnumeric control in an edit form sends an explicit clear
(`NULL`, or disconnect for a relation); omitting a field from a partial update
leaves it unchanged. Required fields reject empty values and explicit `null`.

Common fields (`locale`, `timezone`, `country`, `phone`, `currency`) are stored
in Prisma `String` columns. Options are generated on the server in
`panel.locale`; limit them with `only`/`exclude` (and `defaultCountry` for
`phone` without an international prefix). Forms, action forms,
`defineFormPage`, direct `save()` and CSV import all normalize and validate them
the same way; `dashild doctor` warns about catalog typos. Cities/regions are
ordinary text fields.

Special string fields (`color`, `time`, `url`) share the same form/action/page/
CSV normalization:
- `color`: uppercase hex, optional `#`, expands `#RGB` → `#RRGGBB`; `allowAlpha`
  enables `#RRGGBBAA`/`#RGBA`; `presets: ["#315FAA", { value, label }]` adds
  quick swatches. Table `format: "color"` renders swatch + hex.
- `time`: strict `HH:mm` (`withSeconds` for `HH:mm:ss`), `allowEndOfDay` allows
  `24:00`/`24:00:00`; helpers `timeToMinutes`/`minutesToTime` are exported.
- `url`: `http`/`https` only; `allowRelative: true` accepts single-slash `/...`
  paths and rejects `//`. Table `format: "url"` renders a safe link.

## Mobile cards

Add `table.mobileCards: { primary: "name", secondary: ["email", "status"] }` to
opt into a card list below `md` while keeping the sortable table on desktop. It
reuses the server rows, search, filters, pagination, empty state, cell
renderers and permission-filtered row actions; `primary` is the card heading and
`secondary` lists the extra columns. Without `secondary`, every other column is
shown.

## Columns

`field`, `label`, `sortable`, `format`, `cell`, `display`, `tone`, `labels`, `currency`.

- `format`: `text`, `badge`, `number`, `currency`, `date`, `datetime`, `json`, `color`, `url`.
- `tone`: semantic `info`, `success`, `warning`, `danger`, `neutral`; aliases `accent`, `green`, `muted`, `danger`.
- `labels`: map raw badge values to text or `{ en, es }` (follows `panel.locale`).
- `Decimal` values arrive as strings; `format: "currency"` converts them for
  display. Custom cells must parse them.
- `display`: the related field shown for a relation (`name`, `title`...).
- `cell`: a component registered with `registerCell`.

`searchable` only accepts String columns. Pagination, sorting, and filters run on
the server.

## Filters

`boolean`, `enum`, `relation`, `text`, `number`, `date`. They render as a bar
above the table and submit a GET form, so the values stay in the URL. Relation
filters support many-to-one only; enum options come from the Prisma enum and
relation options are loaded per user (and scoped).

## Relations

- m2o: a column with `display`; in forms, `type: "relation"`, `relation: "<name>"`,
  `display`.
- o2m: the child model needs its own resource; the parent detail page shows a
  relation manager. Detach appears only when the FK is optional.
- m2m: `type: "relation"`, `multiple: true`; attach/detach on the detail page.

## Custom cells and fields

```bash
pnpm dashild ui:add avatar-cell --dir src/components/dashild
```

It copies a template and prints the registration call; it does not edit the
registry. Register on the client:

```tsx
"use client";

import {
  registerCell,
  registeredCells,
  registeredFields,
} from "@dashild/core";
import { RegistryProvider, type Registry } from "@dashild/admin";

import { AvatarCell } from "../components/dashild/avatar-cell";

registerCell("avatar", AvatarCell);

export function AppRegistryProvider({ children }: { children: React.ReactNode }) {
  return (
    <RegistryProvider
      cells={registeredCells() as Registry["cells"]}
      fields={registeredFields() as Registry["fields"]}
    >
      {children}
    </RegistryProvider>
  );
}
```

The casts are required: core keeps the renderer types loose so it does not
depend on React.

## Icons

Built-in names: `users`, `user`, `building`, `organization`, `file-text`,
`settings`, `database`, `folder`, `chart`, `layout-dashboard`, `package`,
`shopping-cart`, `tag`, `calendar`, `mail`, `briefcase`, `credit-card`, `truck`,
`layers`. Add more in `src/dashild/icons.tsx` with an icon library. Set `icon` on
any action; built-in `view`/`edit`/`delete` already include theirs.

## Minor-unit currency, date filters and action forms

- `{ field: "priceCents", format: "currency", currency: "EUR", minorUnits: true }`
  (or `scale: 2`) divides by `10^scale` in cells and edits major units in forms,
  sending stored minor units to the runtime.
- Filters support `type: "dateRange"` (`?fieldFrom=YYYY-MM-DD&fieldTo=YYYY-MM-DD`)
  and `type: "date"` with `presets: ["today","yesterday","week","month","last7","last30","last90"]`.
  Date/DateTime filters use the panel timezone day range instead of exact equality.
- Custom actions can declare `form: FieldDefinition[]`; Dashild shows a validated
  dialog and passes the collected values as `values` to the handler.
- Dashboard table widgets accept `mobileCards`; custom widgets use
  `defineWidget({ type: "custom", render })` (server) or `component` + `data`
  with `registerWidget`. See `references/widgets.md`.
- Runtime hooks live in `createDashildRuntime({ hooks: { Model: { beforeSave, beforeDelete } } })`;
  they run before validation/persistence for forms and CSV import and can reject
  with `{ ok: false, fieldErrors, message }`.
