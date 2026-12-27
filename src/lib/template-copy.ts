import { getTranslations } from "next-intl/server";

import type { TemplateDefinition } from "../templates/types";

export type TemplateCopyTranslator = (
  key: string,
  values?: Record<string, string | number>,
) => string;

/**
 * Traductor de solo lectura para el namespace `templates.<slug>` de la
 * plantilla activa. Se apoya en `next-intl` con la clave completa para no
 * acoplar el contrato de plantillas a los tipos literales de un catálogo
 * concreto; la paridad ES/EN y las claves obligatorias las validan los tests.
 */
export async function getTemplateTranslations(
  template: Pick<TemplateDefinition, "copyNamespace">,
): Promise<TemplateCopyTranslator> {
  const root = (await getTranslations()) as unknown as (
    key: string,
    values?: Record<string, string | number>,
  ) => string;
  const prefix = template.copyNamespace;
  return (key, values) => root(`${prefix}.${key}`, values);
}
