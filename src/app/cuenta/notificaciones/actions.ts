"use server";

import { revalidatePath } from "next/cache";

import { getCustomerAccount } from "../../../lib/account";
import {
  dismissOwnerNotification,
  markAllOwnerNotificationsRead,
  markOwnerNotificationRead,
} from "../../../lib/notification-center";
import { parseEntityId } from "../../../lib/notification-ui";

const PATH = "/cuenta/notificaciones";

async function requireCustomerOwner() {
  const { user, customer } = await getCustomerAccount(PATH);
  return {
    owner: {
      userId: user.id,
      customerId: customer?.id ?? null,
    },
    actorUserId: user.id,
  };
}

export async function markNotificationReadAction(formData: FormData): Promise<void> {
  const id = parseEntityId(formData.get("id"));
  if (!id) return;
  const { owner, actorUserId } = await requireCustomerOwner();
  try {
    await markOwnerNotificationRead(owner, id, actorUserId);
  } catch (error) {
    console.error("No se pudo marcar la notificación como leída", {
      error: error instanceof Error ? error.message : String(error),
    });
  }
  revalidatePath(PATH);
}

export async function markAllNotificationsReadAction(): Promise<void> {
  const { owner } = await requireCustomerOwner();
  try {
    await markAllOwnerNotificationsRead(owner);
  } catch (error) {
    console.error("No se pudieron marcar las notificaciones como leídas", {
      error: error instanceof Error ? error.message : String(error),
    });
  }
  revalidatePath(PATH);
}

export async function dismissNotificationAction(formData: FormData): Promise<void> {
  const id = parseEntityId(formData.get("id"));
  if (!id) return;
  const { owner } = await requireCustomerOwner();
  try {
    await dismissOwnerNotification(owner, id);
  } catch (error) {
    console.error("No se pudo descartar la notificación", {
      error: error instanceof Error ? error.message : String(error),
    });
  }
  revalidatePath(PATH);
}
