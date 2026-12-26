import Link from "next/link";

import { AccountNav } from "../../../components/account/account-nav";
import { ClaimHistoryForm } from "../../../components/account/claim-history-form";
import { ClaimLegacyForm } from "../../../components/account/claim-legacy-form";
import { requireCustomerUser } from "../../../lib/account";

export const dynamic = "force-dynamic";

export default async function CustomerClaimPage() {
  await requireCustomerUser("/cuenta/reclamar");
  return (
    <>
      <AccountNav />
      <main id="contenido" className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-10 sm:px-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.28em] text-[#f59e0b]">
            Tu cuenta
          </p>
          <h1 id="claim-heading" className="barber-display mt-1 text-5xl leading-none text-[#f8f3ea] sm:text-6xl">
            Reclamar historial
          </h1>
          <p className="mt-3 text-sm text-[#e7e1d6]/65">
            Si reservaste como invitado antes de crear tu cuenta, puedes reclamar esa
            reserva solo si ya verificaste su correo y coincide con el de tu cuenta.
          </p>
        </div>
        <section className="rounded-2xl border border-white/10 bg-[#171717] p-5 sm:p-6">
          <h2 className="barber-display text-3xl leading-none text-[#f8f3ea]">
            Reclamar por correo o ficha
          </h2>
          <p className="mb-4 mt-2 text-sm text-[#e7e1d6]/65">
            Introduce el correo o el identificador de una ficha anterior. Te enviaremos
            un código para confirmar que es tuya.
          </p>
          <ClaimLegacyForm />
        </section>
        <section className="rounded-2xl border border-white/10 bg-[#171717] p-5 sm:p-6">
          <h2 className="barber-display text-3xl leading-none text-[#f8f3ea]">
            Reclamar desde una reserva
          </h2>
          <p className="mb-4 mt-2 text-sm text-[#e7e1d6]/65">
            Si ya verificaste el correo de una reserva de invitado, puedes vincularla
            indicando su referencia.
          </p>
          <ClaimHistoryForm />
        </section>
        <Link
          href="/cuenta"
          className="inline-flex min-h-11 items-center text-sm font-semibold text-[#f59e0b] underline underline-offset-4 hover:text-[#fbbf24]"
        >
          Volver a mi cuenta
        </Link>
      </main>
    </>
  );
}
