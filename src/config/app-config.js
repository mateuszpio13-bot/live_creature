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
    // Grubość kreski w jednostkach rysunku (K-1), zapisana w każdej kresce: host rysuje ją tak jak gość,
    // niezależnie od swojego ekranu. Kreska bez grubości (rysunek sprzed E3-09) ma 12 — tyle miała wtedy każda.
    defaultLineWidth: 12,
    // Granice grubości. Dolna: pióro na bardzo dużej kartce gościa nie znika u hosta na mniejszej kartce
    // (3 jednostki to 1,5 px na kartce o krótszym boku 500 px). Górna: grube pióro na małej kartce telefonu
    // w poziomie nie zalewa rysunku.
    minLineWidth: 3,
    maxLineWidth: 40,
    // Pióro gościa (E3-09, decyzja użytkownika): trzy grubości w jednostkach rysunku, czyli ta sama
    // grubość względem kartki na każdym ekranie. 7 to „złoty środek” z testu na komputerze (najcieńsze),
    // 12 — z testu na telefonie (najgrubsze), 9,5 — pośrodku.
    penLineWidths: Object.freeze({ thin: 7, medium: 9.5, thick: 12 }),
    defaultPen: 'medium',
    // Promień gumki w jednostkach rysunku (E3-10), zależnie od wskaźnika. Palcem 40: na kartce telefonu
    // (krótszy bok ok. 340 px) koło o średnicy ok. 27 px — mniej więcej tyle, ile przykrywa opuszek palca.
    // Myszą i rysikiem dwa razy mniej (decyzja użytkownika po teście na komputerze): wskazują dokładnie,
    // a kartka na ekranie komputera jest większa. Nieznany rodzaj wskaźnika — jak palec.
    eraserRadius: Object.freeze({ touch: 40, mouse: 20, pen: 20 }),
    // Zapis rysunku gościa w pamięci karty (drawing-storage.js) najwyżej raz na tyle: starcie gumką to dziesiątki
    // zmian na sekundę, a każdy zapis to cały rysunek w JSON. Ukrycie i zamknięcie strony zapisują od razu.
    saveDelayMs: 500,
  }),
  room: Object.freeze({
    // Kod przepisuje człowiek z ekranu hosta, więc jest krótki. Ponad 200 tysięcy kombinacji wystarcza:
    // pokój żyje tylko w czasie sesji (D-05), a kod to wygoda, nie zabezpieczenie (§1.2).
    codeLength: 4,
    // Bez par mylących się znaków (0/O, 1/I, 2/Z, 5/S) oraz bez samogłosek i cyfr czytanych jak
    // samogłoski (3 = E, 4 = A): losowy kod nie złoży się w słowo, także wulgarne. Same wielkie litery,
    // bo kod jest ujednolicany do nich.
    codeAlphabet: '6789BCDFGHJKLMNPQRTVWX',
    // Jak długo przycisk „Kopiuj” pokazuje wynik („Skopiowano”): dość, żeby zauważyć, a potem przycisk
    // znowu mówi, co robi — kolejne kliknięcie to kolejne kopiowanie.
    copyFeedbackMs: 2000,
    // Poziom korekcji błędów QR: M odtworzy kod z ok. 15% uszkodzonych pól (odblask na ekranie, krzywe
    // zdjęcie), a link pokoju mieści się wciąż w małej wersji, więc pola są duże i kod skanuje się z daleka.
    qrErrorCorrection: 'M',
    // Jasny margines wokół QR w polach kodu: norma wymaga czterech — bez niego ciemne tło panelu
    // zlewa się z kodem i aparaty go nie znajdują.
    qrQuietZone: 4,
  }),
  network: Object.freeze({
    // Największa ramka kanału danych. Chrome przyjmuje do 256 KiB, ale kanał jest uporządkowany:
    // duża ramka zatrzymuje wszystkie następne, więc kreski na żywo czekałyby za migawką. 16 KiB
    // to też bezpieczna granica między przeglądarkami. Tekst protokołu to ASCII: znak = bajt.
    maxFrameBytes: 16 * 1024,
    // Największa wiadomość składana z części — chroni pamięć odbiorcy. Największy rysunek w limitach
    // z `drawing` ma w JSON ok. 339 KiB (test protokołu go buduje).
    maxMessageBytes: 512 * 1024,
    // Serwer sygnalizacji: darmowy publiczny serwer PeerJS (D-07, D-11). Pośredniczy tylko przy zestawianiu
    // połączenia; rysunek płynie potem bezpośrednio między urządzeniami.
    signaling: Object.freeze({ host: '0.peerjs.com', port: 443, secure: true, path: '/', key: 'peerjs' }),
    // STUN (Google) pozwala urządzeniu poznać swój publiczny adres, potrzebny do połączenia bezpośredniego
    // przez NAT. Przekaźnika TURN nie ma (decyzja użytkownika z E3-08, D-07): darmowy TURN projektu PeerJS
    // przestał istnieć, a inne darmowe wymagają konta i hasła jawnego w kodzie strony. Sieć, która nie
    // przepuści połączenia bezpośredniego, kończy się komunikatem „Sieć blokuje połączenie” (§1.2).
    iceServers: Object.freeze([Object.freeze({ urls: 'stun:stun.l.google.com:19302' })]),
    // Identyfikator hosta na wspólnym serwerze sygnalizacji to przedrostek i kod pokoju: kody innych
    // aplikacji korzystających z tego serwera nie trafią w nasze pokoje.
    peerIdPrefix: 'live-creature-',
    // Rejestracja na serwerze sygnalizacji to zwykle ułamek sekundy; dłużej znaczy, że serwer jest nieosiągalny.
    signalingTimeoutMs: 10_000,
    // Otwarcie połączenia. Brak pokoju serwer zgłasza od razu (w teście ok. 50 ms), więc ten czas dostają
    // próby połączenia bezpośredniego. Po nim uznajemy, że sieć blokuje połączenie.
    connectTimeoutMs: 20_000,
    // Najwięcej losowań kodu, gdy wylosowany jest zajęty na serwerze. Przy ponad 200 tysiącach kodów
    // kilka kolizji z rzędu znaczy, że zawodzi coś innego — lepiej pokazać błąd, niż próbować bez końca.
    maxRoomCodeAttempts: 5,
    // Powitanie po otwarciu połączenia (hello → welcome albo reject) to jedna wymiana wiadomości.
    handshakeTimeoutMs: 5_000,
    // Gość przed połączeniem pyta inne karty tej przeglądarki, czy jego identyfikatora nie używa już żywa
    // karta (zduplikowana karta kopiuje pamięć karty — app.js). Odpowiedź przychodzi w kilka milisekund;
    // reszta to zapas na zajęty wątek strony, a łączenie i tak trwa dłużej.
    guestIdCheckMs: 200,
    // Puls przyjętego połączenia (network.js): co tyle każda strona wysyła `ping`, a druga od razu odpowiada
    // `pong`. Zerwanie, którego WebRTC nie zgłasza od razu albo wcale (telefon bez zasięgu, uśpiony laptop —
    // chwilowy stan ICE `disconnected` niczego nie zamyka), wykrywa dopiero cisza.
    heartbeatIntervalMs: 2_000,
    // Tyle ciszy (żadnej ramki) znaczy zerwanie. Pięć pulsów: krótki zator w sieci komórkowej nie przerywa
    // rysowania, a martwe połączenie widać po ok. 10 s.
    heartbeatTimeoutMs: 10_000,
    // Samoczynne ponowne łączenie gościa po zerwaniu (network.js): odstępy kolejnych prób, ostatni się
    // powtarza. Pierwsza szybko — zwykle to chwilowa utrata zasięgu — potem rzadziej, bez zasypywania serwera.
    reconnectDelaysMs: Object.freeze([1_000, 2_000, 4_000, 8_000, 15_000]),
    // Próba, która zaczęłaby się później niż tyle po zerwaniu, już się nie zaczyna: gość widzi „Połącz ponownie”.
    // Powrót sieci albo powrót na kartę zaczyna próby od nowa.
    reconnectWindowMs: 60_000,
    // Odstęp między wysłaniem pożegnania lub odmowy a zamknięciem połączenia: PeerJS zamyka całe połączenie
    // WebRTC od razu, więc wiadomość wysłana tuż przed zamknięciem mogłaby nie dojść.
    closeLingerMs: 500,
    // Paczki punktów (transport-queue.js): pierwsza zmiana po przerwie wychodzi od razu, a w trakcie
    // rysowania najwyżej jedna paczka na ten czas — 25 wiadomości na sekundę zamiast jednej na każdy ruch
    // palca (60–120 na sekundę). Średnio 20 ms czekania to mniej niż jedna klatka obrazu u hosta.
    pointBatchMs: 40,
    // Kontrola przepływu: gdy w kanale czeka więcej niż tyle bajtów, nowe paczki czekają u gościa i łączą się
    // w większe. Kreska z kilku sekund to kilka KiB, więc taki zapas znaczy, że łącze nie nadąża — a dokładanie
    // do kanału tylko wydłużałoby opóźnienie rysunku u hosta.
    sendHighWaterBytes: 64 * 1024,
    // Przepełnienie: tyle zaległych zmian (początek, paczka punktów, koniec, cofnięcie) zastępuje jedna migawka
    // rysunku — kolejka nie rośnie bez końca, a host i tak dostaje dokładnie to, co ma gość. Kilkaset zmian
    // to kilkadziesiąt kresek narysowanych, gdy łącze stało.
    maxPendingChanges: 300,
    // Pozy stworka dla lustra u gościa (E6-06, D-02): host wysyła pozę z ostatniej klatki co tyle — kilkanaście
    // razy na sekundę (K-2), ok. 300 bajtów każda. Lustro interpoluje między pozami, więc płynność nie zależy od
    // tej częstości; szybkiego załomu ruchu (szturchnięcie) nie odda żadna rozsądna — pomiar w testach etapu
    // (tools/creature-stage-tests.mjs, „lustro u gościa”): co 33 ms odchyłka tylko o połowę mniejsza niż co 66 ms.
    // Szybkie mrugnięcie lustro zamyka płycej, bo powieki też są w pozie co 66 ms (tests/browser/mirror.json).
    // Ten sam odstęp ma punkt palca gościa ze sterami (E6-07, K-2 `point`) w drugą stronę.
    poseIntervalMs: 66,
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
