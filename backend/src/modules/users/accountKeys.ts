export function normalizeAccountKey(value: string): string {
  return value.trim().normalize("NFC").toLowerCase();
}
