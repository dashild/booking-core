import Link from "next/link";
import { redirect } from "next/navigation";

import { CustomerRegisterForm } from "../../../components/account/customer-register-form";
import { prisma } from "../../../lib/prisma";
import { getCurrentUser } from "../../../lib/session";

export const dynamic = "force-dynamic";

export default async function CustomerRegisterPage() {
  const user = await getCurrentUser();
  if (user) redirect(user.role === "customer" ? "/cuenta" : "/dashboard");
  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { publicRegistration: true, name: true, email: true, phone: true },
  });

  return (
    <main id="contenido" className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.28em] text-[#f59e0b]">
          Área de cliente
        </p>
        <h1 id="register-heading" className="barber-display mt-1 text-5xl leading-none text-[#f8f3ea] sm:text-6xl">
          Crear cuenta
        </h1>
        <p className="mt-3 text-sm text-[#e7e1d6]/65">
          Crea tu cuenta para reservar y gestionar tus citas en {settings?.name ?? "el negocio"}.
        </p>
      </div>
      {settings?.publicRegistration ? (
        <section className="rounded-2xl border border-white/10 bg-[#171717] p-5 sm:p-6">
          <CustomerRegisterForm />
        </section>
      ) : (
        <section className="flex flex-col gap-4 rounded-2xl border border-dashed border-white/15 bg-[#171717] p-5 text-sm text-[#e7e1d6]/75 sm:p-6">
          <p>
            El registro público de clientes está cerrado ahora mismo. Si necesitas una
            cuenta, contacta con el negocio.
          </p>
          <div className="flex flex-col gap-2">
            {settings?.phone ? (
              <a href={`tel:${settings.phone}`} className="inline-flex min-h-11 items-center font-semibold text-[#f59e0b]">
                Teléfono: {settings.phone}
              </a>
            ) : null}
            {settings?.email ? (
              <a href={`mailto:${settings.email}`} className="inline-flex min-h-11 items-center break-all font-semibold text-[#f59e0b]">
                Correo: {settings.email}
              </a>
            ) : null}
            <Link href="/" className="inline-flex min-h-11 items-center text-sm underline underline-offset-4 hover:text-[#f59e0b]">
              Volver al inicio
            </Link>
          </div>
        </section>
      )}
      <p className="text-center text-sm text-[#e7e1d6]/65">
        ¿Ya tienes cuenta?{" "}
        <Link href="/cuenta/login" className="inline-flex min-h-11 items-center font-semibold text-[#f59e0b] underline underline-offset-4">
          Inicia sesión
        </Link>
      </p>
    </main>
  );
}
