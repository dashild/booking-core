import Link from "next/link";
import { getTranslations } from "next-intl/server";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "@dashild/admin/ui/card";

import { LoginForm } from "../../components/dashild/login-form";
import {
  getDemoAdminCredentials,
  isDemoMode,
} from "../../lib/demo";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; activada?: string }>;
}) {
  const { next, activada } = await searchParams;
  const t = await getTranslations("auth.login");
  const demo = getDemoAdminCredentials();

  return (
    <main className="flex min-h-svh items-center justify-center p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <h1 className="font-heading text-base leading-snug font-medium">{t("title")}</h1>
          <CardDescription>
            {t("subtitle")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {activada === "1" ? (
            <p
              role="status"
              className="mb-4 rounded-md border border-primary/30 bg-primary/10 px-3 py-2 text-sm"
            >
              {t("activatedNotice")}
            </p>
          ) : null}
          {isDemoMode() && !demo ? (
            <p
              role="alert"
              className="mb-4 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {t("demoMissing")}
            </p>
          ) : null}
          <LoginForm next={next} demo={demo} demoResetLabel={t("demoResetDefault")} />
          <p className="mt-4 text-center text-xs text-muted-foreground">
            {t("customerPrompt")}{" "}
            <Link href="/cuenta/login" className="inline-flex min-h-11 items-center underline underline-offset-4">
              {t("customerAccess")}
            </Link>
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
