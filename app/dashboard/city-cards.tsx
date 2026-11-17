import { CARD_TITLES, type TravelCardId } from "@/lib/travel-types";
import { SOURCES, type Slot } from "@/lib/travel-client";
import styles from "./dashboard.module.css";

type CardState = "ok" | "loading" | "missing";

function cardState(slot: Slot): CardState {
  if (slot === "loading") return "loading";
  return slot.status === "ok" ? "ok" : "missing";
}

const STATE_LABEL: Record<CardState, string> = { ok: "OK", loading: "Ładuję…", missing: "Brak danych" };

// Jedna karta: stan „OK”, „Ładuję…” albo „Brak danych”, wartość z jednostką, źródło i godzina pobrania.
// `side` (tryb „Porównaj”) ustawia kolejność karty na wąskim ekranie, gdzie miasta układają się jedno pod drugim.
export function CardView({ id, slot, side }: { id: TravelCardId; slot: Slot; side?: "A" | "B" }) {
  const state = cardState(slot);
  const card = slot === "loading" ? null : slot;
  return (
    <article className={styles.card} data-status={card?.status ?? "loading"} data-side={side} aria-busy={state === "loading"}>
      <div className={styles.cardHead}>
        <h3 className={styles.cardTitle}>{card ? card.title : CARD_TITLES[id]}</h3>
        <span className={styles.badge} data-state={state}>
          {STATE_LABEL[state]}
        </span>
      </div>

      {state === "loading" && (
        <div className={styles.skeleton} aria-hidden>
          <i />
          <i />
        </div>
      )}

      {card && card.status === "ok" && (
        <>
          <p className={id === "wikipedia" ? styles.valueText : styles.value}>{card.value}</p>
          {card.details.length > 0 && (
            <ul className={styles.details}>
              {card.details.map((d, i) => (
                <li key={i}>{d}</li>
              ))}
            </ul>
          )}
          {card.link && (
            <a className={styles.cardLink} href={card.link.url} target="_blank" rel="noopener noreferrer">
              {card.link.label}
            </a>
          )}
        </>
      )}

      {card && card.status === "error" && (
        <div className={styles.cardError} role="alert">
          <strong>Brak danych — spróbuj odświeżyć</strong>
          {card.message && <span>{card.message}</span>}
        </div>
      )}

      {card && card.status === "info" && <p className={styles.cardInfo}>{card.message}</p>}

      <p className={styles.cardFoot}>
        Źródło: {card ? card.source : SOURCES[id]}
        <br />
        {card && card.status === "error" ? "Sprawdzono" : "Pobrano"}: {card ? card.fetchedAt : "—"}
      </p>
    </article>
  );
}
