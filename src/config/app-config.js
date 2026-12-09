// Ustawienia aplikacji w jednym miejscu (§4.1). Parametry stworka są osobno, w creature/creature-config.js.

export const APP_CONFIG = Object.freeze({
  sheet: Object.freeze({
    // Proporcje kartki (szerokość / wysokość). Stałe niezależnie od ekranu i orientacji (D-14),
    // żeby rysunek wyglądał tak samo u gościa i u hosta. Wartość tymczasowa — ostateczną ustala K-1 (E2-01).
    aspectRatio: 3 / 4,
  }),
  log: Object.freeze({
    // Ten sam komunikat wypisywany najwyżej raz na to okno; kolejny wpis podaje liczbę pominiętych.
    repeatWindowMs: 10_000,
    // Ile różnych komunikatów logger pamięta naraz — chroni pamięć, gdy błędy mają zmienną treść.
    maxTrackedKeys: 200,
  }),
});
