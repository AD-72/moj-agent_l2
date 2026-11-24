// Identyfikatory rozmów, które ta karta przeglądarki sama założyła (przycisk „Nowa rozmowa”, pierwsze wejście bez adresu).
// Takiej rozmowy nie ma jeszcze w bazie aż do pierwszej wiadomości, więc serwer odpowiada na nią „Nie znaleziono”.
// Dzięki temu czat odróżnia własną nową rozmowę od identyfikatora wpisanego w adresie ręcznie (cudzego albo zmyślonego):
// ten drugi pokazuje „Nie znaleziono”. To tylko wygoda interfejsu: o dostępie do danych decyduje serwer i RLS.
// Tylko przeglądarka. sessionStorage może nie działać (tryb prywatny), więc każdy dostęp jest w try/catch.

const KEY = "nowe-rozmowy";
const MAX = 50;

function read(): string[] {
  try {
    const raw = sessionStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function markNewConversation(id: string): void {
  try {
    const list = read().filter((x) => x !== id);
    list.push(id);
    sessionStorage.setItem(KEY, JSON.stringify(list.slice(-MAX)));
  } catch {
    // brak sessionStorage: nic nie zapamiętujemy
  }
}

export function isOwnNewConversation(id: string): boolean {
  return read().includes(id);
}

// Po wylogowaniu i zalogowaniu nie zostaje nic po poprzedniej osobie.
export function forgetNewConversations(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // ignorujemy
  }
}
