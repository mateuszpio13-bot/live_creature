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
    // Limit prędkości węzła w długościach osi ciała na sekundę — bezpiecznik z grupy „limity
    // stabilności”: pojedynczy błędny impuls nie wystrzeli stworka poza scenę. Względny, nie
    // absolutny (E5-04): ten sam impuls nie może być łagodny dla dużego stworka i niszczący dla
    // malutkiego (pomiar E5-01: 622% rozciągu przy osi 80 j.). Przy typowej osi ~750 j. daje
    // ~3000 j./s, czyli tyle, ile wcześniejszy limit absolutny.
    maxSpeedAxes: 4,
    // Twardy limit rozciągu i ściśnięcia segmentu kręgosłupa względem długości spoczynkowej
    // (constraints.js, E5-04): wewnątrz pasma rządzą miękkie sprężyny, więc naturalny squash
    // zostaje, a poza nie geometria nie wyjdzie nawet przy skrajnym impulsie.
    stretchTolerance: 0.15,
    // Największe zgięcie między sąsiednimi segmentami kręgosłupa (stopnie, poniżej 90). Przy
    // pojedynczym impulsie samo pasmo długości trzyma zgięcia poniżej ~60° (pomiar E5-04), więc
    // ten limit włącza się dopiero przy seriach skrajnych kopnięć małego stworka i po teleportacji
    // węzłów — ciało nie złoży się w harmonijkę.
    maxBendDegrees: 80,
    // Gruby stworek zgina się mniej (testy etapu 5): limit zgięcia maleje z obwodem tak, żeby tusz
    // na brzegu ciała rozciągał się przy zgięciu najwyżej około tyle razy — okrągły kleks kołysze
    // się w całości, zamiast łamać się jak wąż. Chudego stworka ogranicza dopiero maxBendDegrees.
    maxInkFanning: 3,
    // Obwód to ten percentyl odległości tuszu od osi: maksimum dałoby władzę pojedynczej plamce
    // daleko od ciała.
    girthPercentile: 0.9,
    // Przebiegi przód–tył projekcji długości z wagami mas przed przebiegiem gwarancyjnym:
    // więcej znaczy sprawiedliwszy podział dużych poprawek między węzły; przy siedmiu węzłach
    // dwa wystarczają.
    constraintIterations: 2,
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
    // Widełki mas węzłów (E5-03). Masy liczy parser z rozkładu tuszu wzdłuż osi (spineMasses,
    // średnia ≈ 1), a sprężyny liczą a = F/m: gęsto narysowany tułów porusza się dostojnie,
    // cienki ogon śmiga. Widełki chronią krok fizyki przed węzłem bez tuszu w pobliżu
    // (masa ~0 dawałaby ogromne przyspieszenia) i przed zbyt ospałym węzłem.
    massMin: 0.35,
    massMax: 3,
  }),
  squashStretch: Object.freeze({
    // Wykładnik odpowiedzi grubości ciała na wydłużenie odcinka kręgosłupa (E5-05): 1 to dokładne
    // zachowanie pola (odcinek dłuższy o 10% jest o ~9% cieńszy), więcej — przerysowanie jak
    // w kreskówce. Przy paśmie długości ±15% daje grubość od ~84% do ~123% rysunku.
    gain: 1.25,
    // Grubość goni cel jak sprężyna z tłumieniem (1/s² i 1/s): spóźnia się o ułamek sekundy
    // i lekko przestrzeliwuje, więc po szarpnięciu ciało chwilę faluje grubością jak galareta.
    // Częstość własna ~2,8 Hz, tłumienie ~0,35 krytycznego: dwa–trzy widoczne odbicia.
    stiffness: 300,
    damping: 12,
    // Widełki skali grubości — limit stabilności: nawet skrajny stan nie spłaszczy stworka
    // do kreski ani nie nadmucha go w balon.
    minScale: 0.7,
    maxScale: 1.45,
  }),
  breathing: Object.freeze({
    // Oddechy na sekundę w spoczynku (E5-06) dla stworka o osi odniesienia (idle.referenceAxisLength);
    // mnożone przez to samo tempo co falowanie: mały stworek oddycha szybciej, duży wolniej.
    rateHz: 0.3,
    // Głębokość oddechu: o taki ułamek tułów grubieje na szczycie wdechu. Rysunek to stan po
    // wydechu — oddech tylko dodaje, więc pierwsza klatka po OŻYW jest dokładnie rysunkiem.
    depth: 0.035,
    // Wdech zajmuje tę część cyklu, reszta to dłuższy, rozluźniony wydech — jak u żywych stworzeń.
    inhaleFraction: 0.4,
    // Nieregularność: tempo i głębokość płyną powoli o taki ułamek wokół wartości bazowych…
    rateVariation: 0.12,
    depthVariation: 0.2,
    // …w rytmach niewspółmiernych z oddechem (ułamek częstotliwości oddechu): kolejne oddechy
    // nie są identyczne jak metronom, a ruch zostaje deterministyczny.
    rateDriftRatio: 0.23,
    depthDriftRatio: 0.37,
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
    // Zalew drobiazgów (E5-07): gdy małe kreseczki (ślady bez kształtu oka) niosą razem więcej niż
    // taki ułamek tuszu, rysunek składa się z kawałków (bazgroł, resztki po gumce) i oczu z niego
    // nie zgadujemy. Kropki i kółka się tu nie liczą — duże oczy na chudym stworku to nie zalew.
    maxCandidateInkShare: 0.3,
    // …i gdy kandydatów jest więcej niż tyle sztuk: cętki, piegi czy deszcz to kropki bez długości
    // tuszu, więc udział tuszu ich nie widzi, a wśród dziesiątek par zawsze któraś udaje oczy.
    // Twarz z oczami, źrenicami, nosem, ustami i brwiami mieści się w limicie.
    maxCandidates: 12,
    // Kształt oka: kropka albo ślad z tuszem co najmniej tyle razy dłuższym od przekątnej swojej
    // ramki (kółko ma ~2,2, zamazana plamka więcej; prosta kreseczka po gumce — 1).
    minLoopRatio: 1.8,
    // U stworka pionowego nieoznaczonych oczu szukamy tylko w tej części osi od góry: twarz jest
    // w górnej części ciała, a ślady niżej to raczej guziki, stopy albo resztki po gumce.
    region: 0.6,
    // Para prawdziwych oczu: najwyżej taka różnica położenia wzdłuż osi (ułamek długości) i najwyżej
    // taki stosunek promieni — oczy są mniej więcej na tej samej wysokości i podobne.
    maxPairSkew: 0.18,
    maxPairSizeRatio: 2.5,
    // Para leży po przeciwnych stronach osi ciała albo oba ślady tuż przy niej (ułamek długości).
    // Para dalej od osi po jednej stronie musi mieć kształt oczu i leżeć nad poziomą osią (widok
    // z boku) albo wewnątrz narysowanego kształtu — inaczej to dwie plamki pyłu po gumce.
    maxSameSideOffset: 0.08,
    // Otoczenie tuszem (E5-07): osiem promieni od śladu po siatce o tylu komórkach na dłuższy bok
    // rysunku; ślad „siedzi wewnątrz kształtu”, gdy tusz zatrzymuje co najmniej taki ich ułamek.
    enclosureCells: 48,
    enclosureRays: 8,
    enclosedFraction: 0.75,
    // Wybór najlepszej pary: im mniejszy wynik, tym lepsza. Składniki (wszystkie w ułamkach długości
    // osi): różnica położenia wzdłuż osi × skew, niesymetria względem osi × 1, odstęp między śladami
    // × spacing, minus suma otoczenia tuszem obu śladów × enclosure.
    pairScore: Object.freeze({ skew: 2, spacing: 0.5, enclosure: 0.25 }),
    // Części oka: mniejszy ślad leżący w ramce oka to jego źrenica (mruga razem z nim, a przy
    // patrzeniu rusza się tylko ona) — jeśli oko jest od niego co najmniej tyle razy większe.
    partSizeRatio: 1.5,
    // Obrys dużego oka: zamknięty kształt o przekątnej ramki najwyżej tego ułamka przekątnej
    // rysunku (większy to już tułów albo głowa), którego początek i koniec dzieli najwyżej taki
    // ułamek jego przekątnej (dziecięce kółko rzadko domyka się co do punktu).
    maxOutlineFraction: 0.4,
    outlineClosure: 0.4,
    // Dorysowane oczy (gdy rysunek ich nie ma): położenie wzdłuż osi od głowy, rozstaw i promień
    // jako ułamki długości osi — stworek mały i duży dostaje oczy w swojej skali.
    placement: 0.16,
    spacingFraction: 0.18,
    radiusFraction: 0.05,
    // Najmniejsze otwarcie oka przy mrugnięciu: zamknięte oko to wciąż wąska szparka, nie zniknięcie.
    minOpen: 0.08,
    // Wygląd dorysowanego oka (E5-07) jako ułamki jego promienia: grubość obwódki i promień źrenicy.
    // Wnętrze oka to otwór w tuszu, przez który widać tło sceny — oko jest widoczne także na tuszu
    // ciała i przy każdym zestawie kolorów (jasny tusz na ciemnej scenie hosta i odwrotnie).
    outlineFraction: 0.22,
    pupilFraction: 0.42,
  }),
  blinking: Object.freeze({
    // Odstęp między mrugnięciami losowany z tego przedziału (sekundy): regularne mruganie
    // wygląda mechanicznie. Czas samego mrugnięcia — jak u ludzi, ułamek sekundy.
    minGapS: 2.2,
    maxGapS: 5.5,
    durationS: 0.18,
    // Powieka opada szybciej, niż się podnosi (E5-07): zamknięcie zajmuje tę część mrugnięcia.
    closeFraction: 0.35,
    // Czasem zaraz po mrugnięciu przychodzi drugie — z takim prawdopodobieństwem i po takiej przerwie.
    doubleBlinkChance: 0.15,
    doubleBlinkGapS: 0.12,
    // Odruch: gdy prędkość głowy zmienia się gwałtowniej niż o tyle długości osi na sekundę kwadrat
    // (szarpnięcie; zwykłe falowanie to ~0,5, rozpędzanie się w pół sekundy ~3), oczy mrugają od
    // razu — najwyżej raz na podany czas. Liczy się zmiana prędkości, nie sama prędkość: stworek
    // jadący szybko i równo (zachowania z E6) nie może mrugać bez przerwy.
    startleAccelAxes: 30,
    startleRefractoryS: 0.6,
  }),
  gaze: Object.freeze({
    // Czas reakcji wzroku (s, E5-07): spojrzenie dogania cel w ułamku sekundy — szybko jak u żywych
    // oczu, ale bez skoku z klatki na klatkę.
    responseS: 0.07,
    // Rozglądanie się w spoczynku: co losowy czas z tego przedziału (s) stworek zerka w losową stronę…
    glanceMinGapS: 1.5,
    glanceMaxGapS: 5,
    // …co najmniej na taki ułamek pełnego wychylenia i trzyma spojrzenie przez losowy czas (s).
    glanceMinReach: 0.45,
    glanceMinHoldS: 0.4,
    glanceMaxHoldS: 1.4,
    // Patrzenie za ruchem: gdy głowa rusza szybciej niż dolny próg (długości osi na sekundę), oczy
    // zwracają się w stronę ruchu, a przy górnym patrzą tam całkiem. Zwykłe falowanie jest poniżej progu.
    followMinSpeedAxes: 0.2,
    followFullSpeedAxes: 1.2,
    // Patrzenie na wskazany punkt (zachowania z E6, np. kursor hosta): pełne wychylenie, gdy punkt
    // jest dalej od oczu niż ten ułamek długości osi; bliższy daje wychylenie proporcjonalne.
    targetReachAxes: 0.5,
    // Narysowane oko bez źrenicy przesuwa się w stronę spojrzenia najwyżej o ten ułamek grubości
    // swojej kreski — subtelnie i niezależnie od wielkości oka, żeby nie wyjechało z twarzy.
    drawnEyeShift: 0.5,
    // Narysowane oko ze źrenicą: rusza się tylko źrenica i dochodzi na taki ułamek drogi do
    // wewnętrznej krawędzi oka. Dorysowane oko ma własną źrenicę (eyes.pupilFraction).
    pupilReach: 0.9,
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
    // Dopasowanie dynamiki spoczynku do rysunku (E5-03) — bez tego każdy stworek falowałby
    // identycznie. Częstotliwość mnoży się przez √(referenceAxisLength / długość osi):
    // mały stworek trzepocze szybciej, duży kołysze się wolniej; mnożnik w widełkach niżej.
    referenceAxisLength: 700,
    frequencyScaleMin: 0.6,
    frequencyScaleMax: 1.6,
    // Przesunięcie fazy między węzłami mnoży się przez wydłużoność/referenceElongation:
    // wąż faluje wyraźną falą wędrującą, okrągły kleks kołysze się w całości.
    referenceElongation: 2.5,
    waveScaleMin: 0.5,
    waveScaleMax: 1.6,
  }),
});
