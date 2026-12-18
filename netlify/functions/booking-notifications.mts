import {
  deliverPendingNotifications,
  processDueBookingReminders,
} from "../../src/lib/booking-notifications";

/**
 * Netlify Scheduled Function: envia recordatorios de citas confirmadas dentro
 * de los proximos 30 minutos y reintenta notificaciones pendientes.
 * Ejecutar cada 5 minutos: los recordatorios salen entre 25 y 30 minutos antes.
 */
export default async function bookingNotificationsHandler() {
  try {
    const reminders = await processDueBookingReminders();
    const delivered = await deliverPendingNotifications(25);
    const summary = { ok: true, ...reminders, delivered };
    console.log("booking-notifications", summary);
    return new Response(JSON.stringify(summary), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  } catch (error) {
    console.error("booking-notifications failed", error);
    return new Response(JSON.stringify({ ok: false }), {
      status: 500,
      headers: { "content-type": "application/json" },
    });
  }
}

export const config = {
  schedule: "*/5 * * * *",
};
