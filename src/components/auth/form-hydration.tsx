"use client";

import { useTranslations } from "next-intl";
import { useId, useSyncExternalStore, type ReactNode } from "react";

import { Spinner } from "@dashild/admin/ui/spinner";

const subscribe = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

/**
 * Devuelve `false` durante el render SSR/hidratación y `true` después de que
 * React complete la hidratación en el cliente.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
}

/**
 * Bloquea los controles nativos del formulario hasta que React hidrata.
 *
 * Evita pulsaciones, teclas y envíos implícitos o explícitos antes de que los
 * handlers estén activos; el navegador aplica `disabled` en el fieldset y no
 * se depende de propiedades privadas de React ni de esperas fijas.
 */
export function HydrationFieldset({
  hydrated,
  className,
  children,
}: {
  hydrated: boolean;
  className?: string;
  children: ReactNode;
}) {
  const t = useTranslations("auth.form");
  const busyId = useId();
  return (
    <>
      <fieldset
        data-slot="form-gate"
        data-hydrated={hydrated ? "true" : "false"}
        disabled={!hydrated}
        aria-busy={hydrated ? undefined : true}
        aria-describedby={hydrated ? undefined : busyId}
        aria-label={t("label")}
        className={[
          "m-0 min-w-0 border-0 p-0",
          hydrated
            ? ""
            : "[&_button:disabled]:opacity-80 [&_input:disabled]:opacity-80 [&_select:disabled]:opacity-80 [&_textarea:disabled]:opacity-80",
          className ?? "",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {children}
      </fieldset>
      <p
        id={busyId}
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-slot="form-status"
        className={
          hydrated
            ? "sr-only"
            : "flex min-h-5 items-center gap-2 text-xs text-muted-foreground"
        }
      >
        {hydrated ? (
          t("ready")
        ) : (
          <>
            <Spinner
              aria-hidden="true"
              className="size-3.5 motion-reduce:animate-none"
            />
            {t("loading")}
          </>
        )}
      </p>
    </>
  );
}
