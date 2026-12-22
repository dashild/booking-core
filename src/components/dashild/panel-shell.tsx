"use client";

import { Suspense, useEffect } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ChevronsUpDown,
  LogOut,
  Monitor,
  Moon,
  Sun,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";

import {
  BrandMark,
  PanelTheme,
  TimezoneProvider,
  maxWidthClass,
  resourceIcon,
  useIcons,
  type ThemeMode,
} from "@dashild/admin";
import { translate, type Locale, type PanelColor } from "@dashild/core";
import { Avatar, AvatarFallback } from "@dashild/admin/ui/avatar";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@dashild/admin/ui/breadcrumb";
import { Button } from "@dashild/admin/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@dashild/admin/ui/dropdown-menu";
import { Separator } from "@dashild/admin/ui/separator";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
} from "@dashild/admin/ui/sidebar";
import { Toaster } from "@dashild/admin/ui/sonner";
import { TooltipProvider } from "@dashild/admin/ui/tooltip";

export interface PanelNavGroup {
  label: string;
  resources: Array<{
    label: string;
    url: string;
    icon?: string;
    kind?: string;
  }>;
}

export interface PanelShellProps {
  title: string;
  path: string;
  section: string;
  theme: ThemeMode;
  primary?: PanelColor;
  themeToggle?: boolean;
  nextPath: string;
  maxContentWidth?: "sm" | "md" | "lg" | "xl" | "full";
  sidebarCollapsible?: "icon" | "offcanvas" | "none";
  groups: PanelNavGroup[];
  user: { name: string; email: string };
  signOut?: () => Promise<void>;
  themeAction?: (formData: FormData) => Promise<void>;
  locale?: Locale;
  timezone: string;
  accountHref?: string;
  brand?: { name?: string; logo?: string };
  children: ReactNode;
}

const ACTIVE_LINK_CLASS =
  "data-[active=true]:bg-sidebar-primary! data-[active=true]:text-sidebar-primary-foreground! data-[active=true]:hover:bg-sidebar-primary/90! data-[active=true]:hover:text-sidebar-primary-foreground!";

function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function FlashToast({ locale }: { locale: Locale }) {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  useEffect(() => {
    const flash = searchParams.get("flash");
    if (!flash) return;
    toast.success(
      translate(locale, flash === "deleted" ? "shell.deleted" : "shell.saved"),
    );
    const next = new URLSearchParams(searchParams.toString());
    next.delete("flash");
    router.replace(next.size > 0 ? `${pathname}?${next}` : pathname, {
      scroll: false,
    });
  }, [locale, pathname, router, searchParams]);
  return null;
}

function SidebarNav({
  path,
  groups,
  locale,
}: {
  path: string;
  groups: PanelNavGroup[];
  locale: Locale;
}) {
  const icons = useIcons();
  const pathname = usePathname();
  return (
    <>
      {groups.map((group) => (
        <SidebarGroup key={group.label}>
          <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
          <SidebarMenu>
            {group.resources.map((resource) => {
              const Icon = resourceIcon(resource.icon, icons);
              const isDashboard = resource.url === path;
              const isActive = isDashboard
                ? pathname === path
                : pathname === resource.url ||
                  pathname.startsWith(`${resource.url}/`);
              return (
                <SidebarMenuItem key={`${group.label}-${resource.url}`}>
                  <SidebarMenuButton
                    asChild
                    isActive={isActive}
                    tooltip={resource.label}
                    className={ACTIVE_LINK_CLASS}
                  >
                    <Link href={resource.url}>
                      <Icon />
                      <span>
                        {isDashboard
                          ? translate(locale, "shell.dashboard")
                          : resource.label}
                      </span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              );
            })}
          </SidebarMenu>
        </SidebarGroup>
      ))}
    </>
  );
}

function UserMenu({
  name,
  email,
  signOut,
  locale,
  accountHref,
}: {
  name: string;
  email: string;
  signOut?: () => Promise<void>;
  locale: Locale;
  accountHref: string;
}) {
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              size="lg"
              className="data-[state=open]:bg-sidebar-accent"
            >
              <Avatar className="size-8 rounded-lg">
                <AvatarFallback className="rounded-lg">
                  {initials(name) || <UserRound className="size-4" />}
                </AvatarFallback>
              </Avatar>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">{name}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {email}
                </span>
              </div>
              <ChevronsUpDown className="ml-auto" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-56"
            side="right"
            align="end"
            sideOffset={8}
          >
            <DropdownMenuLabel className="font-normal">
              <div className="flex flex-col gap-1">
                <p className="text-sm font-medium">{name}</p>
                <p className="text-xs text-muted-foreground">{email}</p>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <a href={accountHref}>
                <UserRound />
                {translate(locale, "shell.account")}
              </a>
            </DropdownMenuItem>
            {signOut ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <form action={signOut} className="w-full">
                    <button
                      type="submit"
                      className="flex w-full cursor-pointer items-center gap-2"
                    >
                      <LogOut />
                      {translate(locale, "shell.signOut")}
                    </button>
                  </form>
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

function PanelSidebar({
  title,
  path,
  groups,
  user,
  signOut,
  locale,
  accountHref,
  brand,
  collapsible = "icon",
}: {
  title: string;
  path: string;
  groups: PanelNavGroup[];
  user: { name: string; email: string };
  signOut?: () => Promise<void>;
  locale: Locale;
  accountHref: string;
  brand?: { name?: string; logo?: string };
  collapsible?: "icon" | "offcanvas" | "none";
}) {
  const brandLogo = brand?.logo ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={brand.logo}
      alt=""
      aria-hidden="true"
      className="size-8 rounded-lg object-cover"
    />
  ) : (
    <BrandMark className="size-8!" />
  );
  return (
    <Sidebar collapsible={collapsible}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" className="cursor-default">
              {brandLogo}
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">{brand?.name ?? title}</span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarNav path={path} groups={groups} locale={locale} />
      </SidebarContent>
      <SidebarFooter>
        <UserMenu
          name={user.name}
          email={user.email}
          signOut={signOut}
          locale={locale}
          accountHref={accountHref}
        />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

function PanelHeader({
  section,
  path,
  theme,
  themeToggle,
  nextPath,
  themeAction,
  locale,
}: {
  section: string;
  path: string;
  theme: ThemeMode;
  themeToggle: boolean;
  nextPath: string;
  themeAction?: (formData: FormData) => Promise<void>;
  locale: Locale;
}) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
      <SidebarTrigger className="-ml-1" />
      <Separator orientation="vertical" className="mr-1 h-4" />
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem className="hidden md:block">
            <BreadcrumbLink asChild>
              <Link href={path}>{translate(locale, "shell.administration")}</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator className="hidden md:block" />
          <BreadcrumbItem>
            <BreadcrumbPage>{section}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      {themeToggle && themeAction ? (
        <form action={themeAction} className="ml-auto">
          <input type="hidden" name="next" value={nextPath} />
          <Button
            type="submit"
            variant="ghost"
            size="icon"
            aria-label={translate(locale, "shell.changeTheme")}
          >
            {theme === "dark" ? (
              <Sun />
            ) : theme === "system" ? (
              <Monitor />
            ) : (
              <Moon />
            )}
          </Button>
        </form>
      ) : null}
    </header>
  );
}

export function PanelShell({
  title,
  path,
  section,
  theme,
  primary,
  themeToggle = false,
  nextPath,
  maxContentWidth,
  sidebarCollapsible,
  groups,
  user,
  signOut,
  themeAction,
  locale = "es",
  timezone,
  accountHref = "/dashboard/cuenta",
  brand,
  children,
}: PanelShellProps) {
  return (
    <TimezoneProvider timezone={timezone}>
      <PanelTheme mode={theme} primary={primary}>
        <TooltipProvider>
          <SidebarProvider>
            <PanelSidebar
              title={title}
              path={path}
              groups={groups}
              user={user}
              signOut={signOut}
              locale={locale}
              accountHref={accountHref}
              brand={brand}
              collapsible={sidebarCollapsible}
            />
            <SidebarInset>
              <PanelHeader
                section={section}
                path={path}
                theme={theme}
                themeToggle={themeToggle}
                nextPath={nextPath}
                themeAction={themeAction}
                locale={locale}
              />
              <div
                className={`mx-auto w-full flex-1 p-4 md:p-6 ${maxWidthClass(maxContentWidth)}`}
              >
                {children}
              </div>
            </SidebarInset>
          </SidebarProvider>
        </TooltipProvider>
        <Suspense fallback={null}>
          <FlashToast locale={locale} />
        </Suspense>
        <Toaster theme={theme} />
      </PanelTheme>
    </TimezoneProvider>
  );
}
