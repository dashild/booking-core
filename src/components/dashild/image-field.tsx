"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRef, useState, useTransition } from "react";
import { LoaderCircle, Trash2, Upload } from "lucide-react";

import type { FieldRendererProps } from "@dashild/admin";

import { uploadMediaAsset } from "../../dashild/actions/media";
import { translateDomainMessage } from "../../i18n/translate-domain-error";

const inputClass =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function ImageField({ value, onChange, onBlur, id, name }: FieldRendererProps) {
  const t = useTranslations("panel.media");
  const locale = useLocale();
  const current = typeof value === "string" ? value : "";
  const fileInput = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    const formData = new FormData();
    formData.set("file", file);
    startTransition(async () => {
      try {
        const result = await uploadMediaAsset(formData);
        if (!result.ok) {
          setError(translateDomainMessage(locale, result.message));
          return;
        }
        onChange(result.url);
      } catch {
        setError(t("uploadError"));
      } finally {
        if (fileInput.current) fileInput.current.value = "";
      }
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <input type="hidden" id={id} name={name} value={current} readOnly />
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-muted">
          {current ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={current} alt={t("previewAlt")} className="size-full object-cover" />
          ) : (
            <Upload className="size-6 text-muted-foreground" aria-hidden="true" />
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <input
              ref={fileInput}
              id={`${id}-file`}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="sr-only"
              disabled={pending}
              onChange={(event) => handleFile(event.target.files?.[0])}
            />
            <label
              htmlFor={`${id}-file`}
              aria-disabled={pending}
              className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-input bg-background px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-within:ring-2 focus-within:ring-ring aria-disabled:pointer-events-none aria-disabled:opacity-60"
            >
              {pending ? (
                <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Upload className="size-4" aria-hidden="true" />
              )}
              {pending ? t("uploading") : t("uploadFile")}
            </label>
            {current ? (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  onChange("");
                  onBlur();
                }}
                className="inline-flex min-h-11 items-center gap-2 rounded-md border border-destructive/40 px-3 text-sm font-medium text-destructive transition-colors hover:bg-destructive/10"
              >
                <Trash2 className="size-4" aria-hidden="true" />
                {t("remove")}
              </button>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">
            {t("help")}
          </p>
        </div>
      </div>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        <span>{t("urlLabel")}</span>
        <input
          type="url"
          inputMode="url"
          value={current.startsWith("/media/") ? "" : current}
          placeholder={t("urlPlaceholder")}
          onChange={(event) => {
            setError(null);
            onChange(event.target.value);
          }}
          onBlur={onBlur}
          className={inputClass}
          aria-label={t("urlAria")}
        />
      </label>
      {current.startsWith("/media/") ? (
        <p className="text-xs text-muted-foreground">
          {t("uploadedNotice")}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
