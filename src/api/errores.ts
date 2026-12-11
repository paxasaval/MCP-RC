/** Código opcional para que el instalador distinga la causa sin interpretar el texto. */
export type CodigoError = "CREDENCIALES" | "SIN_ACCESO" | "CAMBIAR_CLAVE" | "RECHAZO_SSO" | "RED_SSO" | "RED_API";

/** Error con un mensaje pensado para mostrarse tal cual al usuario (vía Claude). */
export class RcError extends Error {
  constructor(
    message: string,
    public codigo?: CodigoError,
  ) {
    super(message);
  }
}
