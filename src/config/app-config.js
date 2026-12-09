// Ustawienia aplikacji w jednym miejscu (§4.1). Parametry stworka są osobno, w creature/creature-config.js.

export const APP_CONFIG = Object.freeze({
  sheet: Object.freeze({
    // Pusta kartka przyjmuje proporcje (szerokość / wysokość) wolnego miejsca na ekranie gościa,
    // ale tylko w tych granicach (D-14): skrajnie wydłużona kartka byłaby u hosta wąskim paskiem.
    minAspect: 1 / 2,
    maxAspect: 2,
    // Krótszy bok kartki w jednostkach logicznych (K-1); dłuższy wynika z proporcji. Stała skala
    // pozwala silnikowi stworka wyrażać rozmiary w jednostkach rysunku, bez zależności od ekranu.
    shortSide: 1000,
  }),
  drawing: Object.freeze({
    // Współrzędne zaokrąglane do 0,1 jednostki: to ułamek piksela nawet na dużym ekranie hosta,
    // a zapis w sieci jest krótszy i gość ma dokładnie te same liczby co host.
    coordinateDecimals: 1,
    // Limity całego rysunku: chronią pamięć i łącze, a u hosta odrzucają podejrzane dane z sieci.
    // Zwykły stworek to kilkadziesiąt kresek i kilka tysięcy punktów.
    maxStrokes: 1000,
    maxPoints: 20_000,
    // Największy identyfikator kreski (K-1): daleko poza zasięgiem jednej sesji, a licznik po wczytaniu
    // obcej migawki nie dojdzie do granicy dokładnych liczb całkowitych (tam identyfikatory by się powtarzały).
    maxStrokeId: 1_000_000_000,
    // Najdłuższa nazwa roli kreski (K-1).
    maxRoleLength: 32,
    // Najmniejszy odstęp kolejnych punktów kreski, w pikselach ekranu (CSS): gęstsze punkty niosą głównie
    // drgania palca i dane do przesłania. Dwa piksele to mniej niż grubość kreski, więc kształt zostaje.
    minPointSpacingPx: 2,
    // Grubość kreski w jednostkach rysunku, a nie w pikselach: wygląda tak samo u gościa i u hosta.
    // Na małym telefonie w pionie to ok. 4 px, na kartce w oknie laptopa ok. 7 px.
    lineWidth: 12,
  }),
  dialog: Object.freeze({
    // Stuknięcie w tło zamyka okno potwierdzenia dopiero po tym czasie od otwarcia. Drugie stuknięcie
    // podwójnego naciśnięcia „Wyczyść” trafia już w tło (przycisk leży poza oknem) i inaczej zamknęłoby
    // pytanie, zanim gość je zobaczy. Dłużej niż odstęp stuknięć w podwójnym stuknięciu (Android: 300 ms).
    backdropCloseDelayMs: 500,
  }),
  log: Object.freeze({
    // Ten sam komunikat wypisywany najwyżej raz na to okno; kolejny wpis podaje liczbę pominiętych.
    repeatWindowMs: 10_000,
    // Ile różnych komunikatów logger pamięta naraz — chroni pamięć, gdy błędy mają zmienną treść.
    maxTrackedKeys: 200,
  }),
});
