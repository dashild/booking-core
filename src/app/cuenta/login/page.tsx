import Link from "next/link";
import { redirect } from "next/navigation";

import { AccountNotice } from "../../../components/account/account-ui";
import { CustomerLoginForm } from "../../../components/account/customer-login-form";
import { getCurrentUser } from "../../../lib/session";

export const dynamic = "force-dynamic";

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function CustomerLoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getCurrentUser();
  if (user) redirect(user.role === "customer" ? "/cuenta" : "/dashboard");
  const params = await searchParams;
  const next = first(params.next);

  return (
    <main id="contenido" className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.28em] text-[#f59e0b]">
          Área de cliente
        </p>
        <h1 id="login-heading" className="barber-display mt-1 text-5xl leading-none text-[#f8f3ea]">
          Iniciar sesión
        </h1>
        <p className="mt-3 text-sm text-[#e7e1d6]/65">
          Accede para consultar, cancelar o reprogramar tus citas.
        </p>
      </div>
      {params.pendiente === "1" ? (
        <AccountNotice tone="error">
          Verifica tu correo antes de iniciar sesión. Revisa el enlace que te enviamos.
        </AccountNotice>
      ) : null}
      {params.restablecida === "1" ? (
        <AccountNotice>
          Contraseña actualizada. Ya puedes iniciar sesión con la nueva contraseña.
        </AccountNotice>
      ) : null}
      {params.activada === "1" ? (
        <AccountNotice>
          Cuenta activada. Ya puedes iniciar sesión con tu nueva contraseña.
        </AccountNotice>
      ) : null}
      <section className="rounded-2xl border border-white/10 bg-[#171717] p-5 sm:p-6">
        <CustomerLoginForm next={next} />
      </section>
      <p className="text-center text-xs text-[#e7e1d6]/70">
        ¿Trabajas en el negocio?{" "}
        <Link href="/login" className="inline-flex min-h-11 items-center underline underline-offset-4 hover:text-[#f59e0b]">
          Acceso al panel
        </Link>
      </p>
    </main>
  );
}
