export interface CommandResult<T = unknown> {
  report: T;
  exitCode: number;
  /** Salida de texto opcional cuando se pide formato humano. */
  human?: string;
  /** true si el comando ya escribió su salida (p. ej. backup binario a stdout). */
  streamed?: boolean;
}
