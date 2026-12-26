export interface LocaleActionState {
  status: "idle" | "success" | "error";
  locale?: string;
}
