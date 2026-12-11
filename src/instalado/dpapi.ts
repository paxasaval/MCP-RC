// Cifrado de la contraseña con DPAPI de Windows (ámbito: usuario actual).
// Solo el mismo usuario de Windows, en el mismo equipo, puede descifrarla.
// Se usa PowerShell para no depender de módulos nativos; el secreto viaja por una
// variable de entorno del proceso hijo, nunca por la línea de comandos.
import { execFile } from "node:child_process";

function powershell(script: string, env: Record<string, string>): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
      { env: { ...process.env, ...env }, windowsHide: true, timeout: 30_000 },
      (error, stdout) => (error ? reject(error) : resolve(stdout.trim())),
    );
  });
}

// UTF-8 en la salida para no estropear contraseñas con tildes o eñes.
const UTF8 = "[Console]::OutputEncoding = [Text.Encoding]::UTF8;";

export const cifrar = (texto: string) =>
  powershell(`${UTF8} ConvertTo-SecureString $env:RC_SECRETO -AsPlainText -Force | ConvertFrom-SecureString`, {
    RC_SECRETO: texto,
  });

export const descifrar = (blob: string) =>
  powershell(
    `${UTF8} $s = ConvertTo-SecureString $env:RC_BLOB; ` +
      "[Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))",
    { RC_BLOB: blob },
  );
