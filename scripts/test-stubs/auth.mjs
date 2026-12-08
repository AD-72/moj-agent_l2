// Atrapa lib/auth.ts na potrzeby testów dostępu do panelu: „zalogowaną osobę” ustawia test (globalThis.__authUser).
export async function getAuthUser() {
  return globalThis.__authUser ?? null;
}
