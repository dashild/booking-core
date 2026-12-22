import Link from "next/link";

export default function NotFound() {
  return (
    <div className="barber-page flex min-h-svh items-center justify-center bg-[#0b0b0c] p-6 text-[#f4efe6]">
      <main className="flex w-full max-w-lg flex-col gap-4 rounded-2xl border border-white/10 bg-[#171717] p-6">
        <p className="text-xs font-bold uppercase tracking-[0.28em] text-[#f59e0b]">
          Error 404
        </p>
        <h1 className="barber-display text-6xl leading-none text-[#f8f3ea]">
          Esta página no existe
        </h1>
        <p className="text-sm leading-relaxed text-[#e7e1d6]/70">
          Puede que el enlace haya cambiado o que la página se haya movido. Vuelve
          al inicio o entra en tu cuenta para gestionar tus citas.
        </p>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/"
            className="inline-flex min-h-12 items-center rounded-full bg-[#f59e0b] px-5 text-sm font-extrabold uppercase tracking-wider text-[#0b0b0c]"
          >
            Volver al inicio
          </Link>
          <Link
            href="/cuenta"
            className="inline-flex min-h-12 items-center rounded-full border border-white/15 px-5 text-sm font-semibold text-[#f4efe6]"
          >
            Mi cuenta
          </Link>
        </div>
      </main>
    </div>
  );
}
