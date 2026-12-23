import Link from "next/link";

import { definePage } from "@dashild/core";

import {
  addBusinessClosure,
  addManualBlock,
  addStaffAbsence,
  addStaffHour,
  deleteBusinessClosure,
  deleteManualBlock,
  deleteStaffAbsence,
  deleteStaffHour,
} from "../actions/availability";
import { dateInTimeZone } from "../../domain/availability";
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

export const availabilityPage = definePage({
  slug: "availability",
  label: "Disponibilidad",
  icon: "calendar",
  group: "Negocio",
  order: 40,
  canView: ({ user }) =>
    user.roles?.some((role) => role === "owner" || role === "receptionist" || role === "staff") ?? false,

  async render({ user, path, searchParams }) {
    const isManager = user.roles?.some((role) => role === "owner" || role === "receptionist") ?? false;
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

    const [hours, absences, blocks, closures] = await Promise.all([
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
    ]);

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
      </div>
    );
  },
});
