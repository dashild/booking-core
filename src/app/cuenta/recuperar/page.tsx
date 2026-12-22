import Link from "next/link";

import { CustomerForgotForm } from "../../../components/account/customer-forgot-form";

export const dynamic = "force-dynamic";

export default function CustomerForgotPage() {
  return (
    <main id="contenido" className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.28em] text-[#f59e0b]">
          Área de cliente
        </p>
        <h1 id="forgot-heading" className="barber-display mt-1 text-5xl leading-none text-[#f8f3ea]">
          Recuperar contraseña
        </h1>
        <p className="mt-3 text-sm text-[#e7e1d6]/65">
          Te enviaremos un enlace para elegir una contraseña nueva.
        </p>
      </div>
      <section className="rounded-2xl border border-white/10 bg-[#171717] p-5 sm:p-6">
        <CustomerForgotForm />
      </section>
      <p className="text-center text-xs text-[#e7e1d6]/70">
        <Link href="/cuenta/login" className="inline-flex min-h-11 items-center underline underline-offset-4 hover:text-[#f59e0b]">
          Volver al inicio de sesión
        </Link>
      </p>
    </main>
  );
}
