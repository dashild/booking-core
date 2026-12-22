import Link from "next/link";

import { AccountNotice } from "../../../components/account/account-ui";
import { linkCustomerForVerifiedUser } from "../../../domain/customer-accounts";
import { getCurrentUser } from "../../../lib/session";

export const dynamic = "force-dynamic";

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function errorMessage(code?: string): string {
  if (code === "TOKEN_EXPIRED") {
    return "El enlace de verificación ha caducado. Vuelve a iniciar sesión para recibir uno nuevo.";
  }
  if (code === "INVALID_TOKEN" || code === "USER_NOT_FOUND") {
    return "El enlace de verificación no es válido. Vuelve a iniciar sesión para recibir uno nuevo.";
  }
  return "No se pudo verificar el correo. Inténtalo de nuevo o solicita un enlace nuevo.";
}

export default async function CustomerVerifyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const error = first(params.error);
  const user = await getCurrentUser();
  if (user?.role === "customer" && user.emailVerified) {
    await linkCustomerForVerifiedUser(user.id).catch(() => null);
  }
  const verified = Boolean(user?.role === "customer" && user.emailVerified);

  return (
    <main id="contenido" className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.28em] text-[#f59e0b]">
          Área de cliente
        </p>
        <h1 className="barber-display mt-1 text-5xl leading-none text-[#f8f3ea]">
          Verificación de correo
        </h1>
      </div>
      <section className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-[#171717] p-5 sm:p-6">
        {error ? (
          <>
            <AccountNotice tone="error">{errorMessage(error)}</AccountNotice>
            <Link
              href="/cuenta/login"
              className="inline-flex min-h-12 items-center justify-center rounded-full bg-[#f59e0b] px-5 text-sm font-extrabold uppercase tracking-wider text-[#0b0b0c] hover:bg-[#fbbf24]"
            >
              Ir a iniciar sesión
            </Link>
          </>
        ) : verified ? (
          <>
            <AccountNotice>
              Tu correo está verificado. Ya puedes gestionar tus citas.
            </AccountNotice>
            <Link
              href="/cuenta"
              className="inline-flex min-h-12 items-center justify-center rounded-full bg-[#f59e0b] px-5 text-sm font-extrabold uppercase tracking-wider text-[#0b0b0c] hover:bg-[#fbbf24]"
            >
              Entrar en mi cuenta
            </Link>
          </>
        ) : (
          <>
            <AccountNotice tone="info">
              Abre el enlace que te enviamos por correo para verificar tu cuenta. Si
              ya lo has abierto, inicia sesión.
            </AccountNotice>
            <Link
              href="/cuenta/login"
              className="inline-flex min-h-12 items-center justify-center rounded-full bg-[#f59e0b] px-5 text-sm font-extrabold uppercase tracking-wider text-[#0b0b0c] hover:bg-[#fbbf24]"
            >
              Ir a iniciar sesión
            </Link>
          </>
        )}
      </section>
    </main>
  );
}
