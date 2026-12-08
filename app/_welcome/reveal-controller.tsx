"use client";

import { useEffect } from "react";

// Pojawianie się sekcji przy przewijaniu. Cała strona powitalna jest zwykłym HTML-em widocznym od razu (także bez JavaScriptu
// i przy ograniczonych animacjach). Dopiero po załadowaniu ten komponent ukrywa elementy z atrybutem data-reveal, które są jeszcze
// POD ekranem (stan „armed”), i pokazuje je płynnie, gdy wejdą w widok (stan „shown”). To, co jest już na ekranie, zostaje bez zmian,
// więc nic nie miga ani nie znika sprzed oczu. Wygląd stanów jest w landing.module.css.
export default function RevealController() {
  useEffect(() => {
    if (!("IntersectionObserver" in window)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          (entry.target as HTMLElement).dataset.state = "shown";
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -10% 0px", threshold: 0.06 },
    );

    const items = document.querySelectorAll<HTMLElement>("[data-reveal]");
    for (const element of items) {
      if (element.getBoundingClientRect().top < window.innerHeight * 0.9) continue; // już widoczny: bez zmian
      element.dataset.state = "armed";
      observer.observe(element);
    }

    return () => observer.disconnect();
  }, []);

  return null;
}
