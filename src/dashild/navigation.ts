import type {
  CurrentUser,
  Locale,
  PageDefinition,
  PanelDefinition,
  PoliciesDefinition,
  ResourceDefinition,
} from "@dashild/core";
import { resolveLocalized, translate } from "@dashild/core";
import { canPerform, resolvePolicy } from "@dashild/core/server";
import type { NavGroup, NavResource } from "@dashild/admin";

interface NavEntry extends NavResource {
  order: number;
  sequence: number;
}

/**
 * Filters panel resources/pages by the current user's policies and builds the
 * sidebar groups with the same ordering rules as Dashild (navigation groups,
 * dashboard entry, resource/page order and declaration order).
 */
export async function loadPanelNavigation<TUser extends CurrentUser>(
  panel: PanelDefinition<TUser>,
  policies: PoliciesDefinition<TUser>,
  user: TUser,
  locale: Locale,
): Promise<{
  visibleResources: ResourceDefinition[];
  visiblePages: PageDefinition<TUser>[];
  groups: NavGroup[];
}> {
  const visibleResources: ResourceDefinition[] = [];
  for (const resource of panel.resources) {
    const resolved = await resolvePolicy(resource, policies, user);
    if (!resolved.ok) continue;
    if (!(await canPerform(resolved.policy, "view"))) continue;
    visibleResources.push(resource);
  }

  const visiblePages: PageDefinition<TUser>[] = [];
  for (const page of panel.pages ?? []) {
    const visible = page.canView !== undefined
      ? Boolean(await page.canView({ user, locale }))
      : true;
    if (visible) visiblePages.push(page);
  }

  const groupsMap = new Map<string, { label: string; entries: NavEntry[] }>();
  let sequence = 0;
  const add = (groupLabel: string, entry: Omit<NavEntry, "sequence">) => {
    const group = groupsMap.get(groupLabel) ?? { label: groupLabel, entries: [] };
    group.entries.push({ ...entry, sequence: sequence++ });
    groupsMap.set(groupLabel, group);
  };

  const navigation = panel.navigation?.dashboard ?? {};
  if (navigation.show !== false) {
    add(resolveLocalized(navigation.group, locale, translate(locale, "shell.panel")), {
      label: resolveLocalized(
        navigation.label,
        locale,
        translate(locale, "shell.dashboard"),
      ),
      url: panel.path,
      icon: navigation.icon ?? "layout-dashboard",
      kind: "dashboard",
      order: navigation.order ?? 0,
    });
  }

  for (const resource of visibleResources) {
    add(resolveLocalized(resource.navigation.group, locale, "General"), {
      label: resolveLocalized(resource.navigation.label, locale),
      url: `${panel.path}/${resource.navigation.slug}`,
      ...(resource.navigation.icon ? { icon: resource.navigation.icon } : {}),
      kind: "resource",
      order: resource.navigation.order ?? 0,
    });
  }

  for (const page of visiblePages) {
    add(resolveLocalized(page.group, locale, "General"), {
      label: resolveLocalized(page.label, locale),
      url: `${panel.path}/${page.slug}`,
      ...(page.icon ? { icon: page.icon } : {}),
      kind: "page",
      order: page.order ?? 0,
    });
  }

  const groups: NavGroup[] = [...groupsMap.values()].map((group) => ({
    label: group.label,
    resources: [...group.entries]
      .sort((left, right) => left.order - right.order || left.sequence - right.sequence)
      .map((entry) => ({
        label: entry.label,
        url: entry.url,
        ...(entry.icon ? { icon: entry.icon } : {}),
        ...(entry.kind ? { kind: entry.kind } : {}),
      })),
  }));

  const preferredGroups = panel.navigation?.groups ?? [];
  if (preferredGroups.length > 0) {
    const groupOrder = new Map<string, number>();
    preferredGroups.forEach((label, index) => {
      const resolved = resolveLocalized(label, locale);
      if (!groupOrder.has(resolved)) groupOrder.set(resolved, index);
    });
    groups.sort((left, right) => {
      const leftOrder = groupOrder.get(left.label);
      const rightOrder = groupOrder.get(right.label);
      if (leftOrder !== undefined && rightOrder !== undefined) return leftOrder - rightOrder;
      if (leftOrder !== undefined) return -1;
      if (rightOrder !== undefined) return 1;
      return 0;
    });
  }

  return { visibleResources, visiblePages, groups };
}
