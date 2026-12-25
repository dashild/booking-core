type PrismaLikeError = {
  code?: unknown;
  meta?: {
    driverAdapterError?: {
      cause?: {
        code?: unknown;
        originalCode?: unknown;
      };
      code?: unknown;
      originalCode?: unknown;
    };
  };
};

/**
 * Detecta una violación de exclusión PostgreSQL (SQLSTATE 23P01) a través del
 * código estructurado del adaptador Prisma, sin inspeccionar el texto/mensaje
 * ni nombres de constraints.
 */
export function isExclusionViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const typed = error as PrismaLikeError;
  const adapter = typed.meta?.driverAdapterError;
  const cause = adapter?.cause;
  const codes = [
    cause?.code,
    cause?.originalCode,
    adapter?.code,
    adapter?.originalCode,
  ];
  return codes.some((code) => code === "23P01");
}
