"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Error de página:", error.message);
  }, [error]);

  return (
    <div className="barber-page flex min-h-svh items-center justify-center bg-[#0b0b0c] p-6 text-[#f4efe6]">
      <main className="flex w-full max-w-lg flex-col gap-4 rounded-2xl border border-white/10 bg-[#171717] p-6">
        <p className="text-xs font-bold uppercase tracking-[0.28em] text-[#f59e0b]">
          Error inesperado
        </p>
        <h1 className="barber-display text-5xl leading-none text-[#f8f3ea]">
          Algo no ha cargado
        </h1>
        <p className="text-sm leading-relaxed text-[#e7e1d6]/70">
          Ha ocurrido un problema al mostrar esta página. Puedes intentarlo de
          nuevo o volver al inicio.
        </p>
        {error.digest ? (
          <p className="text-xs text-[#e7e1d6]/45">Referencia: {error.digest}</p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={reset}
            className="inline-flex min-h-12 items-center rounded-full bg-[#f59e0b] px-5 text-sm font-extrabold uppercase tracking-wider text-[#0b0b0c]"
          >
            Reintentar
          </button>
          <Link
            href="/"
            className="inline-flex min-h-12 items-center rounded-full border border-white/15 px-5 text-sm font-semibold text-[#f4efe6]"
          >
            Volver al inicio
          </Link>
        </div>
      </main>
    </div>
  );
}
