import { resetDemoData } from "../../src/domain/demo-reset";
import { isDemoMode, resolveDemoTemplateSlug } from "../../src/lib/demo";

/**
 * Netlify Scheduled Function: reinicia la demo pública cada 6 horas (00:00,
 * 06:00, 12:00 y 18:00 UTC). Para cambiar a 12 horas usa el paso /12 en el
 * cron (0 cada 12 horas). Solo actúa si DEMO_MODE=true; en otros entornos
 * termina sin tocar la base. La plantilla se elige con DEMO_TEMPLATE_SLUG
 * ("norte-barberia" por defecto o "centro-estetica").
 */
export default async function resetDemoHandler() {
  try {
    if (!isDemoMode()) {
      const summary = { ok: true, skipped: "DEMO_MODE no está activo" };
      console.log("demo-reset", summary);
      return Response.json(summary);
    }
    const templateSlug = resolveDemoTemplateSlug();
    const result = await resetDemoData({ templateSlug });
    console.log("demo-reset", result);
    return Response.json(result);
  } catch (error) {
    console.error(
      "demo-reset failed",
      error instanceof Error ? error.message : String(error),
    );
    return Response.json({ ok: false }, { status: 500 });
  }
}

export const config = {
  schedule: "0 */6 * * *",
};
