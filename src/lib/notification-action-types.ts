export interface NotificationTemplatePreviewState {
  subject: string;
  text: string;
  html: string;
  locale: string;
  source: string;
}

export interface NotificationActionState {
  status: "idle" | "success" | "error";
  message?: string;
  preview?: NotificationTemplatePreviewState;
  version?: number;
}

export const INITIAL_NOTIFICATION_ACTION_STATE: NotificationActionState = {
  status: "idle",
};
