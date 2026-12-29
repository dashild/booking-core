import Link from "next/link";

import { definePage } from "@dashild/core";

import {
  addBusinessClosure,
  addManualBlock,
  addStaffAbsence,
  addStaffHour,
  deleteBusinessClosure,
  deleteManualBlock,
  deleteScheduleExceptionAction,
  deleteScheduleRuleAction,
  deleteScheduleSeasonAction,
  deleteStaffAbsence,
  deleteStaffHour,
  saveScheduleException,
  saveScheduleRule,
  saveScheduleSeason,
} from "../actions/availability";
import { dateInTimeZone } from "../../domain/availability";
import { analyzeScheduleImpact } from "../../domain/h3-schedules";
import { currentUserCan } from "../../domain/rbac";
import { DAY_NAMES, formatMinute } from "../../domain/settings";
import { prisma } from "../../lib/prisma";

const inputClass =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm";
const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const buttonClass =
  "inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90";
const deleteClass =
  "inline-flex min-h-11 items-center justify-center rounded-md border border-destructive/40 px-3 text-sm text-destructive hover:bg-destructive/10";

function DateTimeRow({
  startLabel,
  endLabel,
  prefix,
  defaultDate,
}: {
  startLabel: string;
  endLabel: string;
  prefix: string;
  defaultDate: string;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className={labelClass}>
        <span>{startLabel}</span>
        <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_8rem]">
          <input type="date" name="startDate" defaultValue={defaultDate} required className={inputClass} />
          <input type="time" name="startTime" defaultValue="09:00" required className={inputClass} />
        </div>
      </label>
      <label className={labelClass}>
        <span>{endLabel}</span>
        <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_8rem]">
          <input type="date" name="endDate" defaultValue={defaultDate} required className={inputClass} />
          <input type="time" name="endTime" defaultValue="10:00" required className={inputClass} />
        </div>
      </label>
      <input type="hidden" name={`${prefix}Range`} value="1" />
    </div>
  );
}


type StaffOption = { id: string; firstName: string; lastName: string };
type ResourceOption = { id: string; name: string };
type WeeklyRange = { dayOfWeek: number; opensMinute: number; closesMinute: number };

function weeklyFromJson(value: unknown): WeeklyRange[] {
  if (!Array.isArray(value)) return [];
  const result: WeeklyRange[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    const dayOfWeek = Number(row.dayOfWeek);
    const opensMinute = Number(row.opensMinute);
    const closesMinute = Number(row.closesMinute);
    if (
      Number.isInteger(dayOfWeek) &&
      dayOfWeek >= 0 &&
      dayOfWeek <= 6 &&
      Number.isInteger(opensMinute) &&
      Number.isInteger(closesMinute) &&
      opensMinute >= 0 &&
      closesMinute <= 1440 &&
      opensMinute < closesMinute
    ) {
      result.push({ dayOfWeek, opensMinute, closesMinute });
    }
  }
  return result.sort(
    (left, right) =>
      ((left.dayOfWeek === 0 ? 7 : left.dayOfWeek) -
        (right.dayOfWeek === 0 ? 7 : right.dayOfWeek)) ||
      left.opensMinute - right.opensMinute,
  );
}

function formatWeekly(weekly: readonly WeeklyRange[]): string {
  if (weekly.length === 0) return "Sin franjas";
  return weekly
    .map(
      (range) =>
        `${DAY_NAMES[range.dayOfWeek]} ${formatMinute(range.opensMinute)}–${formatMinute(range.closesMinute)}`,
    )
    .join(" · ");
}

function inputTime(minute: number): string {
  return minute >= 1440 ? "" : formatMinute(minute);
}

function scopeText(
  scopeType: string,
  staffId: string | null,
  resourceId: string | null,
  allStaff: readonly StaffOption[],
  resources: readonly ResourceOption[],
): string {
  if (scopeType === "STAFF") {
    const member = allStaff.find((item) => item.id === staffId);
    return `Profesional · ${member ? `${member.firstName} ${member.lastName}` : staffId ?? "—"}`;
  }
  if (scopeType === "RESOURCE") {
    const resource = resources.find((item) => item.id === resourceId);
    return `Recurso · ${resource?.name ?? resourceId ?? "—"}`;
  }
  return "Negocio";
}

function ScopeFields({
  staffList,
  resources,
  scopeType = "BUSINESS",
  staffId = "",
  resourceId = "",
}: {
  staffList: readonly StaffOption[];
  resources: readonly ResourceOption[];
  scopeType?: string;
  staffId?: string | null;
  resourceId?: string | null;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <label className={labelClass}>
        <span>Ámbito</span>
        <select name="scopeType" defaultValue={scopeType} className={inputClass}>
          <option value="BUSINESS">Negocio</option>
          <option value="STAFF">Profesional</option>
          <option value="RESOURCE">Recurso</option>
        </select>
      </label>
      <label className={labelClass}>
        <span>Profesional</span>
        <select name="staffId" defaultValue={staffId ?? ""} className={inputClass}>
          <option value="">Ninguno</option>
          {staffList.map((member) => (
            <option key={member.id} value={member.id}>
              {member.firstName} {member.lastName}
            </option>
          ))}
        </select>
      </label>
      <label className={labelClass}>
        <span>Recurso</span>
        <select name="resourceId" defaultValue={resourceId ?? ""} className={inputClass}>
          <option value="">Ninguno</option>
          {resources.map((resource) => (
            <option key={resource.id} value={resource.id}>
              {resource.name}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function WeeklyFields({
  weekly = [],
  idPrefix,
}: {
  weekly?: readonly WeeklyRange[];
  idPrefix: string;
}) {
  const days = [1, 2, 3, 4, 5, 6, 0];
  return (
    <div className="flex flex-col gap-2 rounded-lg border p-3">
      <p className="text-xs font-medium text-muted-foreground">
        Franjas semanales de la temporada (hasta dos por día; deja ambas horas vacías para no abrir ese día)
      </p>
      <div className="grid gap-2">
        {days.map((day) => {
          const ranges = weekly.filter((range) => range.dayOfWeek === day);
          return (
            <div key={`${idPrefix}-${day}`} className="grid items-start gap-2 sm:grid-cols-[6.5rem_minmax(0,1fr)]">
              <span className="pt-2 text-sm font-medium">{DAY_NAMES[day]}</span>
              <div className="grid gap-2 sm:grid-cols-2">
                {[0, 1].map((slot) => {
                  const range = ranges[slot];
                  return (
                    <div key={slot} className="grid grid-cols-2 gap-1.5">
                      <input
                        id={`${idPrefix}-day-${day}-open-${slot}`}
                        type="time"
                        name={`day-${day}-open-${slot}`}
                        defaultValue={range ? inputTime(range.opensMinute) : ""}
                        aria-label={`${DAY_NAMES[day]} apertura ${slot === 0 ? "1" : "2"}`}
                        className={inputClass}
                      />
                      <input
                        id={`${idPrefix}-day-${day}-close-${slot}`}
                        type="time"
                        name={`day-${day}-close-${slot}`}
                        defaultValue={range ? inputTime(range.closesMinute) : ""}
                        aria-label={`${DAY_NAMES[day]} cierre ${slot === 0 ? "1" : "2"}`}
                        className={inputClass}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export const availabilityPage = definePage({
  slug: "availability",
  label: "Disponibilidad",
  icon: "calendar",
  group: "Negocio",
  order: 40,
  canView: ({ user }) => currentUserCan(user, "availability.view"),

  async render({ user, path, searchParams }) {
    const isManager = currentUserCan(user, "availability.manage");
    const settings = await prisma.businessSettings.findUnique({
      where: { id: 1 },
      select: { timezone: true, locale: true },
    });
    const timezone = settings?.timezone ?? "Europe/Madrid";
    const locale = settings?.locale ?? "es-ES";
    const today = dateInTimeZone(new Date(), timezone);
    const format = new Intl.DateTimeFormat(locale, {
      timeZone: timezone,
      dateStyle: "short",
      timeStyle: "short",
    });

    const staffList = await prisma.staff.findMany({
      where: { active: true },
      orderBy: [{ displayOrder: "asc" }, { firstName: "asc" }],
      select: { id: true, firstName: true, lastName: true },
    });
    let selectedStaffId = typeof searchParams.staffId === "string" ? searchParams.staffId : "";
    if (!isManager) {
      const own = await prisma.staff.findFirst({
        where: { userId: user.id },
        select: { id: true },
      });
      selectedStaffId = own?.id ?? "";
    }
    if (!isManager || !staffList.some((member) => member.id === selectedStaffId)) {
      selectedStaffId = staffList.find((member) => member.id === selectedStaffId)?.id ?? (isManager ? staffList[0]?.id ?? "" : selectedStaffId);
    }
    const selectedStaff = staffList.find((member) => member.id === selectedStaffId);

    const [
      hours,
      absences,
      blocks,
      closures,
      resources,
      scheduleRules,
      scheduleSeasons,
      scheduleExceptions,
      allStaff,
    ] = await Promise.all([
      selectedStaffId
        ? prisma.staffHour.findMany({
            where: { staffId: selectedStaffId },
            orderBy: [{ dayOfWeek: "asc" }, { opensMinute: "asc" }],
          })
        : Promise.resolve([]),
      selectedStaffId
        ? prisma.staffAbsence.findMany({
            where: { staffId: selectedStaffId },
            orderBy: { startsAt: "desc" },
            take: 100,
          })
        : Promise.resolve([]),
      prisma.manualBlock.findMany({
        where: selectedStaffId
          ? { OR: [{ staffId: null }, { staffId: selectedStaffId }] }
          : {},
        orderBy: { startsAt: "desc" },
        take: 100,
        include: { staff: { select: { firstName: true, lastName: true } } },
      }),
      isManager
        ? prisma.businessClosure.findMany({ orderBy: { startsAt: "desc" }, take: 100 })
        : Promise.resolve([]),
      isManager
        ? prisma.resource.findMany({
            where: { active: true, archivedAt: null },
            orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
            select: { id: true, name: true },
          })
        : Promise.resolve([] as ResourceOption[]),
      isManager
        ? prisma.scheduleRule.findMany({
            orderBy: [{ scopeType: "asc" }, { dayOfWeek: "asc" }, { opensMinute: "asc" }],
            take: 200,
          })
        : Promise.resolve([]),
      isManager
        ? prisma.scheduleSeason.findMany({
            orderBy: [{ startsOn: "asc" }, { name: "asc" }],
            take: 200,
          })
        : Promise.resolve([]),
      isManager
        ? prisma.scheduleException.findMany({
            orderBy: [{ date: "desc" }, { createdAt: "desc" }],
            take: 200,
          })
        : Promise.resolve([]),
      isManager
        ? prisma.staff.findMany({
            orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
            select: { id: true, firstName: true, lastName: true },
          })
        : Promise.resolve([] as StaffOption[]),
    ]);
    const impactDateRaw =
      typeof searchParams.impactDate === "string" ? searchParams.impactDate.trim() : "";
    const impactStaffIdRaw =
      typeof searchParams.impactStaffId === "string" ? searchParams.impactStaffId.trim() : "";
    let scheduleImpact: Awaited<ReturnType<typeof analyzeScheduleImpact>> | null = null;
    let scheduleImpactError: string | null = null;
    if (isManager && /^\d{4}-\d{2}-\d{2}$/.test(impactDateRaw)) {
      try {
        scheduleImpact = await analyzeScheduleImpact({
          date: impactDateRaw,
          timezone,
          staffId: impactStaffIdRaw || null,
        });
      } catch (impactError) {
        console.error("No se pudo analizar el impacto del horario", {
          error: impactError instanceof Error ? impactError.message : String(impactError),
        });
        scheduleImpactError = "No se pudo analizar el impacto del horario.";
      }
    }

    const saved = searchParams.saved === "1";
    const error = typeof searchParams.error === "string" ? searchParams.error : undefined;

    return (
      <div className="flex min-w-0 max-w-4xl flex-col gap-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Disponibilidad</h1>
            <p className="text-sm text-muted-foreground">
              Horarios individuales, ausencias, bloqueos y cierres. Zona horaria del negocio: {timezone}.
            </p>
          </div>
          <Link href={`${path}/calendar`} className="inline-flex min-h-11 items-center rounded-md border px-3 text-sm hover:bg-muted">
            Ver calendario
          </Link>
        </div>

        {saved ? (
          <p role="status" className="rounded-md border border-primary/30 bg-primary/10 px-3 py-2 text-sm">Cambios guardados.</p>
        ) : null}
        {error ? (
          <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>
        ) : null}

        {isManager ? (
          <form action={`${path}/availability`} method="get" className="flex flex-wrap items-end gap-2">
            <label className={labelClass}>
              <span>Profesional</span>
              <select name="staffId" defaultValue={selectedStaffId} className={`${inputClass} min-w-52`}>
                {staffList.length === 0 ? <option value="">Sin personal activo</option> : null}
                {staffList.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.firstName} {member.lastName}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="inline-flex min-h-11 items-center rounded-md border px-3 text-sm hover:bg-muted">Seleccionar</button>
          </form>
        ) : null}

        {!selectedStaffId ? (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            No hay un perfil profesional activo disponible.
          </p>
        ) : (
          <>
            <section aria-labelledby="hours-heading" className="flex flex-col gap-3">
              <div>
                <h2 id="hours-heading" className="text-lg font-medium">Horario de {selectedStaff?.firstName} {selectedStaff?.lastName}</h2>
                <p className="text-sm text-muted-foreground">Sin franjas propias se aplica el horario general del negocio.</p>
              </div>
              {hours.length === 0 ? (
                <p className="text-sm text-muted-foreground">Usa el horario general del negocio.</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {hours.map((hour) => (
                    <li key={hour.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                      <span>{DAY_NAMES[hour.dayOfWeek]} · {formatMinute(hour.opensMinute)}–{formatMinute(hour.closesMinute)}</span>
                      <form action={deleteStaffHour}>
                        <input type="hidden" name="id" value={hour.id} />
                        <button type="submit" className={deleteClass}>Eliminar</button>
                      </form>
                    </li>
                  ))}
                </ul>
              )}
              <form action={addStaffHour} className="grid gap-3 rounded-lg border p-4 sm:grid-cols-2">
                <input type="hidden" name="staffId" value={selectedStaffId} />
                <label className={labelClass}>
                  <span>Día</span>
                  <select name="dayOfWeek" defaultValue="1" className={inputClass}>
                    {[1, 2, 3, 4, 5, 6, 0].map((day) => (
                      <option key={day} value={day}>{DAY_NAMES[day]}</option>
                    ))}
                  </select>
                </label>
                <div className="hidden sm:block" />
                <label className={labelClass}>
                  <span>Apertura</span>
                  <input type="time" name="opensMinute" defaultValue="09:00" required className={inputClass} />
                </label>
                <label className={labelClass}>
                  <span>Cierre</span>
                  <input type="time" name="closesMinute" defaultValue="18:00" required className={inputClass} />
                </label>
                <div className="sm:col-span-2">
                  <button type="submit" className={buttonClass}>Añadir franja</button>
                </div>
              </form>
            </section>

            <section aria-labelledby="absence-heading" className="flex flex-col gap-3">
              <h2 id="absence-heading" className="text-lg font-medium">Vacaciones y ausencias</h2>
              {absences.length === 0 ? (
                <p className="text-sm text-muted-foreground">Sin ausencias registradas.</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {absences.map((absence) => (
                    <li key={absence.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                      <span>
                        {absence.kind === "vacation" ? "Vacaciones" : "Ausencia"} · {format.format(absence.startsAt)} – {format.format(absence.endsAt)}
                        {absence.notes ? ` · ${absence.notes}` : ""}
                      </span>
                      <form action={deleteStaffAbsence}>
                        <input type="hidden" name="id" value={absence.id} />
                        <button type="submit" className={deleteClass}>Eliminar</button>
                      </form>
                    </li>
                  ))}
                </ul>
              )}
              <form action={addStaffAbsence} className="flex flex-col gap-3 rounded-lg border p-4">
                <input type="hidden" name="staffId" value={selectedStaffId} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className={labelClass}>
                    <span>Tipo</span>
                    <select name="kind" defaultValue="vacation" className={inputClass}>
                      <option value="vacation">Vacaciones</option>
                      <option value="absence">Ausencia</option>
                    </select>
                  </label>
                  <label className={labelClass}>
                    <span>Notas (opcional)</span>
                    <input name="notes" maxLength={1000} className={inputClass} />
                  </label>
                </div>
                <DateTimeRow startLabel="Inicio de la ausencia" endLabel="Fin de la ausencia" prefix="absence" defaultDate={today} />
                <div>
                  <button type="submit" className={buttonClass}>Añadir ausencia</button>
                </div>
              </form>
            </section>
          </>
        )}

        <section aria-labelledby="block-heading" className="flex flex-col gap-3">
          <div>
            <h2 id="block-heading" className="text-lg font-medium">Bloqueos manuales</h2>
            <p className="text-sm text-muted-foreground">Bloquea franjas para un profesional o para todo el negocio.</p>
          </div>
          {blocks.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin bloqueos registrados.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {blocks.map((block) => (
                <li key={block.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                  <span>
                    {block.staff ? `${block.staff.firstName} ${block.staff.lastName}` : "Todo el negocio"} · {format.format(block.startsAt)} – {format.format(block.endsAt)}
                    {block.reason ? ` · ${block.reason}` : ""}
                  </span>
                  <form action={deleteManualBlock}>
                    <input type="hidden" name="id" value={block.id} />
                    <button type="submit" className={deleteClass}>Eliminar</button>
                  </form>
                </li>
              ))}
            </ul>
          )}
          <form action={addManualBlock} className="flex flex-col gap-3 rounded-lg border p-4">
            {isManager ? (
              <label className={labelClass}>
                <span>Profesional</span>
                <select name="staffId" defaultValue="" className={inputClass}>
                  <option value="">Todo el negocio</option>
                  {staffList.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.firstName} {member.lastName}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <input type="hidden" name="staffId" value={selectedStaffId} />
            )}
            <label className={labelClass}>
              <span>Motivo (opcional)</span>
              <input name="reason" maxLength={1000} className={inputClass} />
            </label>
            <DateTimeRow startLabel="Inicio del bloqueo" endLabel="Fin del bloqueo" prefix="block" defaultDate={today} />
            <div>
              <button type="submit" className={buttonClass}>Bloquear franja</button>
            </div>
          </form>
        </section>

        {isManager ? (
          <section aria-labelledby="closure-heading" className="flex flex-col gap-3">
            <div>
              <h2 id="closure-heading" className="text-lg font-medium">Festivos y cierres excepcionales</h2>
              <p className="text-sm text-muted-foreground">Los cierres afectan a todos los profesionales en la franja indicada.</p>
            </div>
            {closures.length === 0 ? (
              <p className="text-sm text-muted-foreground">Sin cierres registrados.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {closures.map((closure) => (
                  <li key={closure.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                    <span>{closure.reason} · {format.format(closure.startsAt)} – {format.format(closure.endsAt)}</span>
                    <form action={deleteBusinessClosure}>
                      <input type="hidden" name="id" value={closure.id} />
                      <button type="submit" className={deleteClass}>Eliminar</button>
                    </form>
                  </li>
                ))}
              </ul>
            )}
            <form action={addBusinessClosure} className="flex flex-col gap-3 rounded-lg border p-4">
              <label className={labelClass}>
                <span>Motivo del cierre</span>
                <input name="reason" required maxLength={500} className={inputClass} />
              </label>
              <DateTimeRow startLabel="Inicio del cierre" endLabel="Fin del cierre" prefix="closure" defaultDate={today} />
              <div>
                <button type="submit" className={buttonClass}>Añadir cierre</button>
              </div>
            </form>
          </section>
        ) : null}

        {isManager ? (
          <>
            <section id="horarios-avanzados" aria-labelledby="schedule-rules-heading" className="flex flex-col gap-3">
              <div>
                <h2 id="schedule-rules-heading" className="text-lg font-medium">Reglas semanales de horario</h2>
                <p className="text-sm text-muted-foreground">
                  Precedencia: excepción de fecha &gt; temporada activa &gt; regla semanal &gt; horario base. Los cierres del negocio prevalecen salvo excepción positiva expresa.
                </p>
              </div>
              {scheduleRules.length === 0 ? (
                <p className="text-sm text-muted-foreground">Sin reglas semanales configuradas.</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {scheduleRules.map((rule) => (
                    <li key={rule.id} className="rounded-lg border p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          {scopeText(rule.scopeType, rule.staffId, rule.resourceId, allStaff, resources)} · {DAY_NAMES[rule.dayOfWeek]}{" "}
                          {formatMinute(rule.opensMinute)}–{formatMinute(rule.closesMinute)}
                          {rule.active ? "" : " · Inactiva"}
                        </span>
                      </div>
                      <details className="mt-2">
                        <summary className="cursor-pointer text-xs font-medium text-muted-foreground">Editar regla</summary>
                        <div className="mt-3 flex flex-col gap-3">
                          <form action={saveScheduleRule} className="flex flex-col gap-3 rounded-lg border p-3">
                            <input type="hidden" name="id" value={rule.id} />
                            <input type="hidden" name="returnStaffId" value={selectedStaffId} />
                            <ScopeFields
                              staffList={staffList}
                              resources={resources}
                              scopeType={rule.scopeType}
                              staffId={rule.staffId}
                              resourceId={rule.resourceId}
                            />
                            <div className="grid gap-3 sm:grid-cols-3">
                              <label className={labelClass}>
                                <span>Día</span>
                                <select name="dayOfWeek" defaultValue={String(rule.dayOfWeek)} className={inputClass}>
                                  {[1, 2, 3, 4, 5, 6, 0].map((day) => (
                                    <option key={day} value={day}>{DAY_NAMES[day]}</option>
                                  ))}
                                </select>
                              </label>
                              <label className={labelClass}>
                                <span>Apertura</span>
                                <input type="time" name="opensMinute" defaultValue={formatMinute(rule.opensMinute)} required className={inputClass} />
                              </label>
                              <label className={labelClass}>
                                <span>Cierre</span>
                                <input type="time" name="closesMinute" defaultValue={inputTime(rule.closesMinute)} required className={inputClass} />
                              </label>
                            </div>
                            <label className="inline-flex items-center gap-2 text-sm">
                              <input type="checkbox" name="active" defaultChecked={rule.active} />
                              <span>Regla activa</span>
                            </label>
                            <div>
                              <button type="submit" className={buttonClass}>Guardar regla</button>
                            </div>
                          </form>
                          <form action={deleteScheduleRuleAction}>
                            <input type="hidden" name="id" value={rule.id} />
                            <input type="hidden" name="returnStaffId" value={selectedStaffId} />
                            <button type="submit" className={deleteClass}>Eliminar regla</button>
                          </form>
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
              )}
              <details className="rounded-lg border p-3">
                <summary className="cursor-pointer text-sm font-medium">Añadir regla semanal</summary>
                <form action={saveScheduleRule} className="mt-3 flex flex-col gap-3">
                  <input type="hidden" name="returnStaffId" value={selectedStaffId} />
                  <ScopeFields staffList={staffList} resources={resources} />
                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className={labelClass}>
                      <span>Día</span>
                      <select name="dayOfWeek" defaultValue="1" className={inputClass}>
                        {[1, 2, 3, 4, 5, 6, 0].map((day) => (
                          <option key={day} value={day}>{DAY_NAMES[day]}</option>
                        ))}
                      </select>
                    </label>
                    <label className={labelClass}>
                      <span>Apertura</span>
                      <input type="time" name="opensMinute" defaultValue="09:00" required className={inputClass} />
                    </label>
                    <label className={labelClass}>
                      <span>Cierre</span>
                      <input type="time" name="closesMinute" defaultValue="18:00" required className={inputClass} />
                    </label>
                  </div>
                  <div>
                    <button type="submit" className={buttonClass}>Añadir regla</button>
                  </div>
                </form>
              </details>
            </section>

            <section id="temporadas" aria-labelledby="schedule-seasons-heading" className="flex flex-col gap-3">
              <div>
                <h2 id="schedule-seasons-heading" className="text-lg font-medium">Temporadas de horario</h2>
                <p className="text-sm text-muted-foreground">Las temporadas activas sustituyen la regla semanal del ámbito dentro de sus fechas.</p>
              </div>
              {scheduleSeasons.length === 0 ? (
                <p className="text-sm text-muted-foreground">Sin temporadas configuradas.</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {scheduleSeasons.map((season) => {
                    const weekly = weeklyFromJson(season.weekly);
                    return (
                      <li key={season.id} className="rounded-lg border p-3 text-sm">
                        <div>
                          <strong>{season.name}</strong> · {scopeText(season.scopeType, season.staffId, season.resourceId, allStaff, resources)} ·{" "}
                          {season.startsOn.toISOString().slice(0, 10)} – {season.endsOn.toISOString().slice(0, 10)}
                          {season.active ? "" : " · Inactiva"}
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">{formatWeekly(weekly)}</p>
                        <details className="mt-2">
                          <summary className="cursor-pointer text-xs font-medium text-muted-foreground">Editar temporada</summary>
                          <div className="mt-3 flex flex-col gap-3">
                            <form action={saveScheduleSeason} className="flex flex-col gap-3 rounded-lg border p-3">
                              <input type="hidden" name="id" value={season.id} />
                              <input type="hidden" name="returnStaffId" value={selectedStaffId} />
                              <label className={labelClass}>
                                <span>Nombre de la temporada</span>
                                <input name="name" defaultValue={season.name} required maxLength={160} className={inputClass} />
                              </label>
                              <ScopeFields
                                staffList={staffList}
                                resources={resources}
                                scopeType={season.scopeType}
                                staffId={season.staffId}
                                resourceId={season.resourceId}
                              />
                              <div className="grid gap-3 sm:grid-cols-2">
                                <label className={labelClass}>
                                  <span>Inicio</span>
                                  <input type="date" name="startsOn" defaultValue={season.startsOn.toISOString().slice(0, 10)} required className={inputClass} />
                                </label>
                                <label className={labelClass}>
                                  <span>Fin</span>
                                  <input type="date" name="endsOn" defaultValue={season.endsOn.toISOString().slice(0, 10)} required className={inputClass} />
                                </label>
                              </div>
                              <WeeklyFields weekly={weekly} idPrefix={`season-${season.id}`} />
                              <label className="inline-flex items-center gap-2 text-sm">
                                <input type="checkbox" name="active" defaultChecked={season.active} />
                                <span>Temporada activa</span>
                              </label>
                              <div>
                                <button type="submit" className={buttonClass}>Guardar temporada</button>
                              </div>
                            </form>
                            <form action={deleteScheduleSeasonAction}>
                              <input type="hidden" name="id" value={season.id} />
                              <input type="hidden" name="returnStaffId" value={selectedStaffId} />
                              <button type="submit" className={deleteClass}>Eliminar temporada</button>
                            </form>
                          </div>
                        </details>
                      </li>
                    );
                  })}
                </ul>
              )}
              <details className="rounded-lg border p-3">
                <summary className="cursor-pointer text-sm font-medium">Añadir temporada</summary>
                <form action={saveScheduleSeason} className="mt-3 flex flex-col gap-3">
                  <input type="hidden" name="returnStaffId" value={selectedStaffId} />
                  <label className={labelClass}>
                    <span>Nombre de la temporada</span>
                    <input name="name" required maxLength={160} className={inputClass} />
                  </label>
                  <ScopeFields staffList={staffList} resources={resources} />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className={labelClass}>
                      <span>Inicio</span>
                      <input type="date" name="startsOn" defaultValue={today} required className={inputClass} />
                    </label>
                    <label className={labelClass}>
                      <span>Fin</span>
                      <input type="date" name="endsOn" defaultValue={today} required className={inputClass} />
                    </label>
                  </div>
                  <WeeklyFields idPrefix="new-season" />
                  <div>
                    <button type="submit" className={buttonClass}>Añadir temporada</button>
                  </div>
                </form>
              </details>
            </section>

            <section id="excepciones-horario" aria-labelledby="schedule-exceptions-heading" className="flex flex-col gap-3">
              <div>
                <h2 id="schedule-exceptions-heading" className="text-lg font-medium">Excepciones de fecha</h2>
                <p className="text-sm text-muted-foreground">Aperturas o cierres puntuales con motivo y autorización; prevalecen sobre temporada y regla semanal. No modifican reservas existentes.</p>
              </div>
              {scheduleExceptions.length === 0 ? (
                <p className="text-sm text-muted-foreground">Sin excepciones de fecha configuradas.</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {scheduleExceptions.map((exception) => (
                    <li key={exception.id} className="rounded-lg border p-3 text-sm">
                      <div>
                        <strong>{exception.date.toISOString().slice(0, 10)}</strong> · {scopeText(exception.scopeType, exception.staffId, exception.resourceId, allStaff, resources)} ·{" "}
                        {exception.kind === "open"
                          ? `Apertura ${exception.opensMinute !== null ? formatMinute(exception.opensMinute) : "—"}–${exception.closesMinute !== null ? formatMinute(exception.closesMinute) : "—"}`
                          : "Cerrado"}
                        {exception.active ? "" : " · Inactiva"}
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">{exception.reason}</p>
                      <details className="mt-2">
                        <summary className="cursor-pointer text-xs font-medium text-muted-foreground">Editar excepción</summary>
                        <div className="mt-3 flex flex-col gap-3">
                          <form action={saveScheduleException} className="flex flex-col gap-3 rounded-lg border p-3">
                            <input type="hidden" name="id" value={exception.id} />
                            <input type="hidden" name="returnStaffId" value={selectedStaffId} />
                            <ScopeFields
                              staffList={staffList}
                              resources={resources}
                              scopeType={exception.scopeType}
                              staffId={exception.staffId}
                              resourceId={exception.resourceId}
                            />
                            <div className="grid gap-3 sm:grid-cols-3">
                              <label className={labelClass}>
                                <span>Fecha</span>
                                <input type="date" name="date" defaultValue={exception.date.toISOString().slice(0, 10)} required className={inputClass} />
                              </label>
                              <label className={labelClass}>
                                <span>Tipo</span>
                                <select name="kind" defaultValue={exception.kind} className={inputClass}>
                                  <option value="closed">Cerrado</option>
                                  <option value="open">Apertura excepcional</option>
                                </select>
                              </label>
                              <label className={labelClass}>
                                <span>Motivo</span>
                                <input name="reason" defaultValue={exception.reason} required maxLength={500} className={inputClass} />
                              </label>
                            </div>
                            <div className="grid gap-3 sm:grid-cols-2">
                              <label className={labelClass}>
                                <span>Apertura (solo tipo apertura)</span>
                                <input type="time" name="opensMinute" defaultValue={exception.opensMinute !== null ? formatMinute(exception.opensMinute) : ""} className={inputClass} />
                              </label>
                              <label className={labelClass}>
                                <span>Cierre (solo tipo apertura)</span>
                                <input type="time" name="closesMinute" defaultValue={exception.closesMinute !== null ? inputTime(exception.closesMinute) : ""} className={inputClass} />
                              </label>
                            </div>
                            <label className="inline-flex items-center gap-2 text-sm">
                              <input type="checkbox" name="active" defaultChecked={exception.active} />
                              <span>Excepción activa</span>
                            </label>
                            <div>
                              <button type="submit" className={buttonClass}>Guardar excepción</button>
                            </div>
                          </form>
                          <form action={deleteScheduleExceptionAction}>
                            <input type="hidden" name="id" value={exception.id} />
                            <input type="hidden" name="returnStaffId" value={selectedStaffId} />
                            <button type="submit" className={deleteClass}>Eliminar excepción</button>
                          </form>
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
              )}
              <details className="rounded-lg border p-3">
                <summary className="cursor-pointer text-sm font-medium">Añadir excepción de fecha</summary>
                <form action={saveScheduleException} className="mt-3 flex flex-col gap-3">
                  <input type="hidden" name="returnStaffId" value={selectedStaffId} />
                  <ScopeFields staffList={staffList} resources={resources} />
                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className={labelClass}>
                      <span>Fecha</span>
                      <input type="date" name="date" defaultValue={today} required className={inputClass} />
                    </label>
                    <label className={labelClass}>
                      <span>Tipo</span>
                      <select name="kind" defaultValue="closed" className={inputClass}>
                        <option value="closed">Cerrado</option>
                        <option value="open">Apertura excepcional</option>
                      </select>
                    </label>
                    <label className={labelClass}>
                      <span>Motivo</span>
                      <input name="reason" required maxLength={500} className={inputClass} />
                    </label>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className={labelClass}>
                      <span>Apertura (solo tipo apertura)</span>
                      <input type="time" name="opensMinute" className={inputClass} />
                    </label>
                    <label className={labelClass}>
                      <span>Cierre (solo tipo apertura)</span>
                      <input type="time" name="closesMinute" className={inputClass} />
                    </label>
                  </div>
                  <div>
                    <button type="submit" className={buttonClass}>Añadir excepción</button>
                  </div>
                </form>
              </details>
            </section>

            <section id="impacto" aria-labelledby="schedule-impact-heading" className="flex flex-col gap-3">
              <div>
                <h2 id="schedule-impact-heading" className="text-lg font-medium">Análisis de impacto del horario</h2>
                <p className="text-sm text-muted-foreground">Comprueba qué reservas quedarían fuera del horario efectivo en una fecha. No modifica reservas.</p>
              </div>
              <form action={`${path}/availability#impacto`} method="get" className="flex flex-wrap items-end gap-3 rounded-lg border p-4">
                <input type="hidden" name="staffId" value={selectedStaffId} />
                <label className={labelClass}>
                  <span>Fecha a analizar</span>
                  <input type="date" name="impactDate" defaultValue={impactDateRaw || today} required className={inputClass} />
                </label>
                <label className={labelClass}>
                  <span>Profesional</span>
                  <select name="impactStaffId" defaultValue={impactStaffIdRaw} className={inputClass}>
                    <option value="">Todos</option>
                    {staffList.map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.firstName} {member.lastName}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="submit" className={buttonClass}>Analizar impacto</button>
              </form>
              {scheduleImpactError ? (
                <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{scheduleImpactError}</p>
              ) : null}
              {scheduleImpact ? (
                <div className="rounded-lg border p-4 text-sm" role="status">
                  <p className="font-medium">
                    Fecha {scheduleImpact.date}: {scheduleImpact.impacted.length} reserva(s) afectada(s).
                  </p>
                  {scheduleImpact.impacted.length > 0 ? (
                    <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-xs text-muted-foreground">
                      {scheduleImpact.impacted.map((row) => (
                        <li key={row.bookingId}>
                          {row.reference}: {row.reason}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-xs text-muted-foreground">Ninguna reserva queda fuera del horario efectivo con estos cambios.</p>
                  )}
                </div>
              ) : null}
            </section>
          </>
        ) : null}
      </div>
    );
  },
});
