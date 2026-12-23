# Calidad verificada — diciembre 2026

## Pruebas automáticas

| Suite | Comando | Resultado |
| --- | --- | --- |
| Unitarias | `pnpm test:unit` | 26/26 |
| Integración PostgreSQL | `source .env.spike && pnpm test:integration` | 8/8 |
| E2E Chromium (20 pruebas) | `pnpm test:e2e` | 20/20 |
| E2E modo demo (2 pruebas) | `DEMO_MODE=true` + `E2E_DEMO_MODE=true pnpm test:e2e:demo` | 2/2 |
| Cross-browser Firefox | `pnpm test:e2e:cross-browser -- --project=firefox` | 1/1 |
| Build de producción (estándar y demo) | `pnpm build` | correcto |
| Dashild | `pnpm dashild doctor` | 5 recursos, 0 avisos |

Las pruebas de integración cubren carreras de reserva con GiST, propiedad de reservas, reprogramación y cancelación, vinculación de cuentas, invitaciones, reprogramación desde el panel, notificaciones (deduplicación, reintentos, aviso al negocio, reenvío manual), recordatorios, rate limiting por IP y el reset demo atómico sobre una base temporal (aislamiento por host, datos relativos representativos e invalidación de sesiones activas).

WebKit no arranca en el host local Arch Linux porque el binario de Playwright para Ubuntu requiere `libicu74`, `libxml2` y `libjxl` con ABI de Ubuntu. El workflow `.github/workflows/ci.yml` instala Chromium, Firefox y WebKit con `--with-deps` en `ubuntu-latest` y ejecuta `pnpm test:e2e:cross-browser` para cubrir Safari/WebKit en CI.

## Accesibilidad

- Auditoría automática con `@axe-core/playwright` y etiquetas WCAG 2.0/2.1 A y AA:
  - 0 violaciones en `/`, `/reservar`, páginas legales, `/creditos` y accesos de cliente.
  - 0 violaciones graves o críticas en login y páginas del panel Dashild.
- Enlace “Saltar al contenido” como primer foco con teclado y `id="contenido"` en las páginas públicas y de cliente.
- `prefers-reduced-motion` desactiva animaciones, transiciones y scroll suave.
- Contraste ajustado en textos secundarios del área pública y del avatar/panel.
- Limitación upstream conocida: el sidebar de Dashild `0.1.0-alpha.19`/`alpha.20` genera avisos moderados `region` de axe (contenido fuera de landmarks). No es bloqueante y se corrige aguas arriba en el shell del panel.

## Lighthouse / Core Web Vitals (producción, móvil)

Medido con Lighthouse 13.9.1 contra https://booking.lidaka.xyz el 22 de diciembre de 2026:

| Página | Rendimiento | Accesibilidad | Buenas prácticas | SEO | LCP | CLS | TBT |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `/` | 90 | 100 | 100 | 100 | 1,9 s | 0,003 | 390 ms |
| `/reservar` | 90 | 100 | 100 | 100 | 0,9 s | 0,003 | 370 ms |

Medidas aplicadas: hero con `srcset` WebP y `fetchPriority="high"`, preload del hero y fuentes locales, fuentes `font-display: swap`, imágenes con dimensiones y `loading="lazy"`, y CSS crítico mínimo fuera del panel.

## Seguridad

- `pnpm audit --prod --audit-level high`: sin vulnerabilidades conocidas tras fijar `mysql2 >=3.27.0` en `pnpm-workspace.yaml`.
- Cabeceras de producción verificadas con `curl -I`: CSP, HSTS, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` y `Permissions-Policy`.
- Matriz de autorización cubierta en `tests/unit/policies.test.ts`; `customer` recibe 404 en `/dashboard`.
- Límites de intentos adicionales para login, recuperación, verificación y restablecimiento en Better Auth, además de los límites por IP en PostgreSQL para reserva/registro/invitación/reprogramación.
- Modo demo: aislamiento fail-closed por `DEMO_ALLOWED_DB_HOSTS`, bloqueo de endpoints auth sensibles y de ascensos a owner, ficha del administrador demo inactiva, correos reales suprimidos, rate limiting adicional en escrituras/subidas, `noindex`/`robots.txt` sin indexación y reset solo ejecutable por la Scheduled Function (sin ruta pública). Cubierto por tests unitarios, de integración y E2E de demo.

## Scheduled Function en producción

- Recurso desplegado: `booking-notifications` con `schedule: "*/5 * * * *"` (confirmado vía API de Netlify).
- Logs de producción: ejecuciones correctas cada 5 minutos con `{"ok":true,"remindersQueued":0,"delivered":0}`, duración ~0,8 s y ~218 MB de memoria por ejecución.
- Uso de Netlify consultado el 22/12/2026: 4.165 / 125.000 invocaciones de funciones y 2.524 / 360.000 segundos de runtime en el ciclo, sin acercarse a los límites.
