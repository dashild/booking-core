import Link from "next/link";

import { AcceptInvitationForm } from "../../../components/account/accept-invitation-form";
import { AccountNotice } from "../../../components/account/account-ui";
import { getPendingInvitation } from "../../../domain/customer-invitations";

export const dynamic = "force-dynamic";

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function AcceptCustomerInvitationPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const token = first(params.token) ?? "";
  const invitation = await getPendingInvitation(token);
  const isTeam = Boolean(invitation && invitation.user.role !== "customer");
  const loginHref = isTeam ? "/login" : "/cuenta/login";
  const activeLoginHref = isTeam ? "/login?activada=1" : "/cuenta/login?activada=1";

  return (
    <main id="contenido" className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.28em] text-[#f59e0b]">
          {isTeam ? "Acceso al panel" : "Área de cliente"}
        </p>
        <h1 id="accept-heading" className="barber-display mt-1 text-5xl leading-none text-[#f8f3ea] sm:text-6xl">
          {isTeam ? "Activa tu cuenta de equipo" : "Activa tu cuenta"}
        </h1>
        <p className="mt-3 text-sm text-[#e7e1d6]/65">
          {isTeam
            ? "Crea tu contraseña para acceder al panel de administración del negocio."
            : "Crea tu contraseña para entrar en tu área de cliente y gestionar tus citas."}
        </p>
      </div>
      <section className="rounded-2xl border border-white/10 bg-[#171717] p-5 sm:p-6">
        {!invitation ? (
          <div className="flex flex-col gap-4">
            <AccountNotice tone="error">
              El enlace de invitación no es válido o ha caducado. Pide al negocio que te envíe uno nuevo.
            </AccountNotice>
            <Link
              href={loginHref}
              className="inline-flex min-h-12 items-center justify-center rounded-full border border-white/15 px-5 text-sm font-semibold text-[#f4efe6] transition-colors hover:border-[#f59e0b] hover:text-[#f59e0b]"
            >
              Ir a iniciar sesión
            </Link>
          </div>
        ) : invitation.user.emailVerified ? (
          <div className="flex flex-col gap-4">
            <AccountNotice>Esta cuenta ya está activada. Ya puedes iniciar sesión.</AccountNotice>
            <Link
              href={activeLoginHref}
              className="inline-flex min-h-12 items-center justify-center rounded-full bg-[#f59e0b] px-5 text-sm font-extrabold uppercase tracking-wider text-[#0b0b0c] hover:bg-[#fbbf24]"
            >
              Iniciar sesión
            </Link>
          </div>
        ) : (
          <AcceptInvitationForm
            token={token}
            email={invitation.user.email}
            name={invitation.user.name}
          />
        )}
      </section>
      <p className="text-xs leading-relaxed text-[#e7e1d6]/65">
        Al activar tu cuenta aceptas la{" "}
        <Link href="/privacidad" className="text-[#f59e0b] underline underline-offset-4">
          política de privacidad
        </Link>{" "}
        y las{" "}
        <Link href="/terminos" className="text-[#f59e0b] underline underline-offset-4">
          condiciones de reserva
        </Link>
        .
      </p>
    </main>
  );
}
