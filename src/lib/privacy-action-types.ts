export interface CustomerPrivacyActionState {
  status: "idle" | "success" | "error";
  message?: string;
  downloadUrl?: string;
  expiresAt?: string;
}

export const INITIAL_CUSTOMER_PRIVACY_ACTION_STATE: CustomerPrivacyActionState =
  { status: "idle" };

export interface PanelPrivacyActionState {
  status: "idle" | "success" | "error";
  message?: string;
  downloadUrl?: string;
  expiresAt?: string;
}

export const INITIAL_PANEL_PRIVACY_ACTION_STATE: PanelPrivacyActionState = {
  status: "idle",
};
