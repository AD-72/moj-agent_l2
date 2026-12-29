const BASE_URL = "http://localhost:3000";

const event = {
  event_id: "evt-bad-secret",
  type: "nowa_opinia",
  data: {
    klient: "Test",
    ocena: 1,
    tresc: "To wywołanie powinno zostać odrzucone (401).",
  },
};

try {
  const res = await fetch(`${BASE_URL}/api/webhook`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer niepoprawny-sekret-testowy",
    },
    body: JSON.stringify(event),
  });

  const body = await res.json().catch(() => null);
  console.log(`Status HTTP: ${res.status}`);
  console.log("Odpowiedź:", body?.error ?? JSON.stringify(body));
} catch {
  console.error(`Nie udało się połączyć z serwerem ${BASE_URL}. Sprawdź, czy działa npm run dev.`);
  process.exit(1);
}
