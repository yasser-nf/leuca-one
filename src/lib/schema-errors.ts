export function isSchemaMissing(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  const msg = `${error.code ?? ""} ${error.message ?? ""}`;
  return /PGRST20[245]|42P01|42883|does not exist|schema cache|Could not find the function|Could not find the table/i.test(
    msg
  );
}

export function errorText(err: unknown): string {
  if (err && typeof err === "object" && "message" in err && err.message) {
    return String(err.message);
  }
  if (err instanceof Error) return err.message;
  return "Erreur";
}
