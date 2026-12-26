export type CustomerExtensionActionState = {
  status: "idle" | "success" | "error";
  message?: string;
  verificationId?: string;
  verificationCode?: string;
  verificationToken?: string;
  expiresAt?: string;
  beneficiaryToken?: string;
  beneficiaryExpiresAt?: string;
};

export const INITIAL_CUSTOMER_EXTENSION_ACTION_STATE = {
  status: "idle",
} as const satisfies CustomerExtensionActionState;
