export interface SecurityActionState {
  status: "idle" | "success" | "error";
  message?: string;
  totpURI?: string;
  backupCodes?: string[];
}

export const INITIAL_SECURITY_ACTION_STATE: SecurityActionState = {
  status: "idle",
};
