// Wszystkie parametry stworka w jednym miejscu (§4.5) — fizyka i animacja nie trzymają liczb w kodzie.
// Grupy rosną razem z silnikiem (E4-02…E4-06: sprężyny, falowanie, mruganie, oczy…), a wartości
// początkowe pochodzą z prób w dev/sandbox.html — przykładowe liczby nie są prawami fizyki.
// Ustawienia aplikacji (limity rysunku, sieć) są osobno, w config/app-config.js.

export const CREATURE_CONFIG = Object.freeze({
  scene: Object.freeze({
    // Atrament stworka, gdy kontener sceny nie ma zmiennej CSS --ink (w aplikacji definiuje ją base.css):
    // stworek nie może zniknąć przez brak stylu, np. na stronie osadzonej bez arkuszy aplikacji.
    fallbackInk: '#1b1d22',
  }),
  physics: Object.freeze({
    // Stały krok fizyki (§4.4): 8 ms = 125 kroków na sekundę, niezależnie od częstotliwości klatek.
    // Krótki krok trzyma sprężyny daleko od granicy stabilności całkowania (ω·dt ≪ 2).
    stepMs: 8,
    // Największy uwzględniany skok czasu między klatkami: po powrocie z nieaktywnej karty
    // symulacja nie nadrabia minut jednym razem i nie eksploduje (§4.4).
    maxFrameDeltaMs: 100,
    // Limit prędkości węzła (jednostki rysunku na sekundę) — bezpiecznik z grupy „limity
    // stabilności”: pojedynczy błędny impuls nie wystrzeli stworka poza scenę.
    maxSpeed: 3000,
  }),
  spine: Object.freeze({
    // Sztywność sprężyn między sąsiednimi węzłami kręgosłupa (przyspieszenie na jednostkę
    // rozciągnięcia, 1/s²): trzyma długość ciała, gdy węzły się wychylają.
    structuralStiffness: 400,
    // Sprężyny kotwiczące węzły do pozy spoczynkowej — pamięć kształtu: po każdym zaburzeniu
    // rysunek wraca do siebie, więc kształt nie rozjeżdża się nawet po minutach animacji.
    anchorStiffness: 40,
    // Tłumienie (1/s): gasi drgania do spoczynku; mniejsze znaczy dłuższe, bardziej galaretowate falowanie.
    damping: 6,
  }),
  parser: Object.freeze({
    // Węzły osi ciała (kręgosłupa D-13): tyle punktów dostanie łańcuch fizyki w rig.js. Dość, żeby
    // ciało falowało w kilku miejscach; mało, żeby fizyka była tania i stabilna.
    spinePoints: 7,
    // Rysunek mniej wydłużony niż tyle (stosunek rozrzutu tuszu wzdłuż/w poprzek głównego kierunku)
    // jest „okrągły”: kierunek główny bywa wtedy przypadkowy, więc oś staje pionowo — stworki stoją.
    minElongation: 1.25,
    // Najkrótsza oś ciała w jednostkach rysunku (krótszy bok kartki = 1000): kropka albo malutki
    // bazgrołek też dostają kręgosłup, na którym fizyka się nie degeneruje.
    minSpineLength: 80,
  }),
  eyes: Object.freeze({
    // Kandydat na oko jest mały względem całego rysunku: przekątna ramki kreski ≤ ułamek przekątnej
    // ramki tuszu. Względnie, nie w jednostkach: mały i duży stworek mają oczy w swojej skali.
    maxSizeFraction: 0.18,
    // …i niesie najwyżej tyle długości tuszu: kreska będąca większością rysunku nie jest okiem,
    // nawet gdy cały rysunek jest malutki (kropki mają długość zero, więc zawsze przechodzą).
    maxInkFraction: 0.5,
    // Nieoznaczonych kandydatów szukamy tylko w tej części osi od głowy: kawałek tuszu przy ogonie
    // to raczej resztka po gumce niż oko.
    region: 0.5,
    // Para prawdziwych oczu: najwyżej taka różnica położenia wzdłuż osi (ułamek długości) i najwyżej
    // taki stosunek promieni — oczy są mniej więcej na tej samej wysokości i podobne.
    maxPairSkew: 0.18,
    maxPairSizeRatio: 2.5,
    // Para musi leżeć po przeciwnych stronach osi ciała — chyba że oba ślady są tuż przy osi
    // (ułamek długości): dwie plamki pyłu po gumce z jednej strony nie staną się oczami.
    maxSameSideOffset: 0.08,
    // Dorysowane oczy (gdy rysunek ich nie ma): położenie wzdłuż osi od głowy, rozstaw i promień
    // jako ułamki długości osi — stworek mały i duży dostaje oczy w swojej skali.
    placement: 0.16,
    spacingFraction: 0.18,
    radiusFraction: 0.05,
    // Najmniejsze otwarcie oka przy mrugnięciu: zamknięte oko to wciąż wąska szparka, nie zniknięcie.
    minOpen: 0.08,
  }),
  blinking: Object.freeze({
    // Odstęp między mrugnięciami losowany z tego przedziału (sekundy): regularne mruganie
    // wygląda mechanicznie. Czas samego mrugnięcia — jak u ludzi, ułamek sekundy.
    minGapS: 2.2,
    maxGapS: 5.5,
    durationS: 0.14,
  }),
  idle: Object.freeze({
    // Ruch spoczynkowy: fala boczna wędrująca wzdłuż ciała. Częstotliwość podstawowa (Hz)
    // i druga, niewspółmierna składowa — suma nie powtarza się jak metronom, więc wygląda żywo.
    frequencyHz: 0.4,
    secondFrequencyRatio: 1.73,
    secondAmplitude: 0.45,
    // Docelowe wychylenie jako ułamek długości osi: lekki ruch, nie taniec (zachowania dojdą w E6).
    swayFraction: 0.02,
    // Przesunięcie fazy między sąsiednimi węzłami (radiany): fala płynie od głowy do ogona,
    // zamiast kołysać całym ciałem naraz.
    wavePhase: 0.8,
    // Głowa faluje słabiej niż ogon (0 — wcale, 1 — tak samo): stworek „stoi”, a ogon żyje.
    headCalm: 0.35,
  }),
});
