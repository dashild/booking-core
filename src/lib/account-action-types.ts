export type AccountActionState = {
  status: "idle" | "success" | "error";
  message?: string;
  verificationId?: string;
};
