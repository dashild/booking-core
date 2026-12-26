import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";

import { CustomerRegisterForm } from "../../../components/account/customer-register-form";
import { prisma } from "../../../lib/prisma";
import { getCurrentUser } from "../../../lib/session";

export const dynamic = "force-dynamic";

export default async function CustomerRegisterPage() {
  const user = await getCurrentUser();
  if (user) redirect(user.role === "customer" ? "/cuenta" : "/dashboard");
  const t = await getTranslations("auth.customer");
  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { publicRegistration: true, name: true, email: true, phone: true },
  });

  return (
    <main id="contenido" className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.28em] text-[#f59e0b]">
          {t("areaEyebrow")}
        </p>
        <h1 id="register-heading" className="barber-display mt-1 text-5xl leading-none text-[#f8f3ea] sm:text-6xl">
          {t("registerTitle")}
        </h1>
        <p className="mt-3 text-sm text-[#e7e1d6]/65">
          {t("registerSubtitle", { business: settings?.name ?? "el negocio" })}
        </p>
      </div>
      {settings?.publicRegistration ? (
        <section className="rounded-2xl border border-white/10 bg-[#171717] p-5 sm:p-6">
          <CustomerRegisterForm />
        </section>
      ) : (
        <section className="flex flex-col gap-4 rounded-2xl border border-dashed border-white/15 bg-[#171717] p-5 text-sm text-[#e7e1d6]/75 sm:p-6">
          <p>
            {t("publicRegistrationClosed")}
          </p>
          <div className="flex flex-col gap-2">
            {settings?.phone ? (
              <a href={`tel:${settings.phone}`} className="inline-flex min-h-11 items-center font-semibold text-[#f59e0b]">
                {t("phonePrefix", { phone: settings.phone })}
              </a>
            ) : null}
            {settings?.email ? (
              <a href={`mailto:${settings.email}`} className="inline-flex min-h-11 items-center break-all font-semibold text-[#f59e0b]">
                {t("emailPrefix", { email: settings.email })}
              </a>
            ) : null}
            <Link href="/" className="inline-flex min-h-11 items-center text-sm underline underline-offset-4 hover:text-[#f59e0b]">
              {t("backHome")}
            </Link>
          </div>
        </section>
      )}
      <p className="text-center text-sm text-[#e7e1d6]/65">
        {t("alreadyHaveAccount")}{" "}
        <Link href="/cuenta/login" className="inline-flex min-h-11 items-center font-semibold text-[#f59e0b] underline underline-offset-4">
          {t("loginLink")}
        </Link>
      </p>
    </main>
  );
}
