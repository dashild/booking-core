import { AccountNav } from "../../../components/account/account-nav";
import { ProfileForm } from "../../../components/account/profile-form";
import { getCustomerAccount } from "../../../lib/account";

export const dynamic = "force-dynamic";

export default async function CustomerProfilePage() {
  const { user, customer } = await getCustomerAccount("/cuenta/perfil");
  return (
    <>
      <AccountNav />
      <main id="contenido" className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-10 sm:px-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.28em] text-[#f59e0b]">
            Tu cuenta
          </p>
          <h1 id="profile-heading" className="barber-display mt-1 text-5xl leading-none text-[#f8f3ea] sm:text-6xl">
            Mi perfil
          </h1>
          <p className="mt-3 text-sm text-[#e7e1d6]/65">
            Estos datos se usan para identificarte en tus reservas.
          </p>
        </div>
        {!customer ? (
          <p className="rounded-2xl border border-dashed border-white/15 bg-[#171717] p-4 text-sm text-[#e7e1d6]/70">
            Tu cuenta todavía no tiene perfil de cliente. Complétalo para poder reservar
            y gestionar tus citas.
          </p>
        ) : null}
        <section className="rounded-2xl border border-white/10 bg-[#171717] p-5 sm:p-6">
          <ProfileForm
            firstName={customer?.firstName ?? ""}
            lastName={customer?.lastName ?? ""}
            phone={customer?.phone ?? ""}
            email={user.email}
            completeProfile={!customer}
          />
        </section>
      </main>
    </>
  );
}
