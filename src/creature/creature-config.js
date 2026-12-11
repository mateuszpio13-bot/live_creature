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
    // Tryb, który pogrubia ciało (K-4), zaostrza limit w tej samej proporcji (E6-04).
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
    // do kreski ani nie nadmucha go w balon. Wspólne (E6-04): trzymają squash & stretch, mnożnik
    // grubości trybu (K-4) i całą grubość ciała razem z oddechem — iloczyn czynników sięgał 2,2.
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
  poke: Object.freeze({
    // Szturchnięcie (E6-00, physics/poke.js). Prędkość, którą dostaje dotknięte miejsce ciała,
    // w długościach osi na sekundę przy masie węzła 1: lekki ogon dostaje więcej, ciężki tułów
    // mniej (E5-03). Przy 1,5 stworek odskakuje o ~12–25% osi i wraca w 0,5–1,5 s (pomiar E6-00);
    // limit prędkości i ograniczenia geometrii (physics) trzymają też serię szybkich stuknięć.
    speedAxes: 1.5,
    // Udział ściśnięcia wzdłuż ciała w stronę miejsca dotknięcia, względem odepchnięcia od palca:
    // palec wciska się w ciało, które grubieje, odbija i wraca (squash & stretch). Samo
    // odepchnięcie zgina ciało prawie bez zmiany długości, więc grubość drgnęłaby o ±4%; ze
    // ściśnięciem zmienia się o ~10–25% (pomiar E6-00).
    squashShare: 1,
    // Przy samym palcu ściśnięcie słabnie: węzeł bliżej miejsca dotknięcia niż tyle segmentu rusza
    // ku niemu proporcjonalnie do odległości, dalej — pełną siłą. Węzeł pod palcem tylko odskakuje,
    // a kierunek ściśnięcia nie przeskakuje, gdy palec trafia tuż obok węzła.
    squashFadeSegments: 0.5,
    // Zasięg impulsu wzdłuż ciała (odchylenie krzywej Gaussa) w długościach osi — co najmniej tyle;
    // grubszy stworek dostaje szerszy zasięg (swój obwód), więc odskakuje w całości, zamiast się
    // łamać (jak limit zgięcia z E5-04).
    spreadAxes: 0.15,
    // Zapas trafienia wokół sylwetki w pikselach ekranu (CSS): stworek reaguje też na stuknięcie
    // tuż obok cienkiej kreski — palec jest grubszy od kursora. Stuknięcie w lustro gościa (E6-07)
    // ma ten sam zapas w pikselach jego ekranu (mirror.js: pokeTarget).
    hitSlopPx: 16,
    // Ślad ciała dla stuknięć z lustra gościa (E6-07, body-trail.js): tyle ostatnich klatek — 4 s przy
    // 60 Hz, 1,7 s przy 144 Hz — z zapasem ponad opóźnienie lustra (bufor 150 ms, przy rwanej sieci
    // do ok. 0,7 s; tests/browser/mirror.json).
    trailFrames: 240,
    // Rozdzielczość sylwetki do trafienia: tyle pasm wzdłuż osi, w każdym zasięg tuszu w poprzek ciała.
    profileBins: 24,
    // Tryb przesuwający (D-20): prędkość ślizgu całego stworka po stuknięciu, w długościach osi na
    // sekundę. Z tarciem z grupy anchor daje drogę ok. 1,2 / 3 = 40% osi na stuknięcie — wyraźny
    // krok, ale nie ucieczka z ekranu (pomiar E6-00).
    glideSpeedAxes: 1.2,
  }),
  behaviors: Object.freeze({
    // Przełączanie trybów (K-4, E6-01): nowy tryb wchodzi, a poprzedni wygasa przez tyle sekund —
    // waga rośnie 0→1 gładko, z zerową prędkością na końcach, więc falowanie, oddech i grubość ciała
    // przechodzą płynnie, a siły nowego trybu narastają bez szarpnięcia. Krócej niż pół okresu
    // falowania (1,5–2,9 s, pomiar E6-01): odpowiedź na przycisk hosta widać od razu.
    blendS: 0.6,
  }),
  anchor: Object.freeze({
    // Ruchoma kotwica (E6-00, physics/anchor.js): przesunięcie pozy spoczynkowej, gdy stworek sunie
    // po scenie. Tarcie ślizgu (1/s): prędkość gaśnie jak przy tłumieniu sprężyn, więc droga to
    // prędkość/tarcie, a ślizg trwa ułamek sekundy dłużej niż odskok ciała.
    friction: 3,
    // Odbicie od brzegu sceny: taka część prędkości zostaje. Przy miękkim odbiciu (0,2) ciało
    // doganiające kotwicę mocniej przestrzeliwuje brzeg (pomiar E6-00: kleks 9% osi za sceną).
    restitution: 0.35,
    // Limit prędkości ślizgu (osi/s): seria stuknięć w jedną stronę sumuje prędkość, a stworek nie
    // może przelecieć przez ekran — dwa stuknięcia to już limit.
    maxSpeedAxes: 2.4,
    // Poniżej tej prędkości (osi/s) ślizg staje: bez niekończącego się pełzania o ułamki jednostki.
    stopSpeedAxes: 0.01,
    // Zapas od brzegu sceny jako ułamek osi: ciało dogania kotwicę z opóźnieniem (do 20% osi),
    // a stuknięcie prosto w ścianę dokłada zwykły odskok i ściśnięcie. Pomiar E6-00 (seria takich
    // stuknięć, 7 rysunków, 4 ściany): przy 15% tusz wystawał za scenę do 14% osi, przy 25% — tylko
    // gruby, okrągły kleks, do 6% osi przez ułamek sekundy (8%, odkąd palec za końcem ciała wpycha
    // w głąb całe ciało). Kotwica zostaje w scenie zawsze. Zapas liczy się od ramki tuszu, która
    // rośnie, gdy tryb pogrubia ciało (E6-04) — inaczej przy mnożniku 1,45 tusz wychodził za scenę
    // do 34% osi.
    edgeMarginAxes: 0.25,
  }),
  walk: Object.freeze({
    // Chód stworka (E6-03, animation/walk.js) — wspólny dla trybów, które prowadzą go po scenie
    // (odkrywca, podążanie): jeden stworek chodzi zawsze tak samo, tryb wybiera tylko cel i prędkość.
    // Długości w osiach ciała, czasy w sekundach. Cel trzyma taki odstęp od granic zakresu kotwicy:
    // dojście z hamowaniem nie dotyka ściany.
    edgeInsetAxes: 0.1,
    // Bez granic sceny (stworek bez sceny, testy) zakres celów to tyle osi wokół rysunku.
    freeRangeAxes: 1.5,
    // Rytm kroków: prędkość pulsuje o taki ułamek w okresie strideS (dla stworka o osi odniesienia;
    // mnożony przez tempo życia, animation/tempo.js).
    strideS: 0.55,
    strideDepth: 0.5,
    // Kołysanie w poprzek kierunku marszu w rytmie kroków: amplituda przyspieszenia ciała (osi/s²).
    // Pomiar E6-02: środek ciała kiwa się o 1–3% osi, tusz rozciąga się najwyżej ×2,1 (bez kołysania
    // ×1,7). Silniejsze trzęsie lżejszymi kończynami i luźnymi kropkami bardziej niż całym ciałem,
    // bo sprężyny oddają je zależnie od masy węzła (E5-03).
    swingAxes: 2.5,
    // Ster kotwicy: największe przyspieszenie (osi/s²) — ruszanie, rytm kroków i nagłe zatrzymanie
    // (punkt podążania podszedł do stworka) — oraz hamowanie przed celem (osi/s²). Stworek doszedł,
    // gdy do celu zostało mniej niż arriveAxes.
    accelAxes: 6,
    brakeAxes: 1.5,
    arriveAxes: 0.05,
    // Falowanie w marszu (0…1, w spoczynku pełne): rytm kroków czyta się wyraźniej.
    walkSway: 0.4,
    // Odruchy wygrywają (K-4): prędkość kotwicy różna od przewidzianej przez ster o więcej niż tyle
    // (osi/s) — szturchnięcie, odbicie od brzegu, mniejsza scena — i tryb puszcza ster. Wyżej niż
    // próg zatrzymania kotwicy (anchor.stopSpeedAxes): samo zatrzymanie wybiegu nie jest obcą siłą.
    yieldSpeedAxes: 0.02,
    // Bezpiecznik: po puszczeniu steru tryb czeka, aż kotwica stanie, najwyżej tyle sekund — ślizg,
    // który się nie kończy, nie zatrzyma trybu na zawsze. Wspólny dla trybów, które chodzą.
    driftMaxS: 5,
  }),
  explorer: Object.freeze({
    // Odkrywca (E6-02, animation/behaviors/explorer.js): stworek sam zwiedza scenę — odpoczywa,
    // rozgląda się, idzie do wybranego miejsca i znów odpoczywa; idzie chodem z grupy walk.
    // Długości w osiach ciała, czasy w sekundach. Odpoczynek między wyprawami losowany
    // z przedziału; pierwszy po włączeniu trybu jest krótki — odpowiedź na przycisk hosta widać od razu.
    restMinS: 1.2,
    restMaxS: 3,
    firstRestS: 0.3,
    // Rozglądanie się przed wyprawą: od jednego do tylu spojrzeń na miejsca, do których mógłby
    // pójść, każde trzymane losowy czas z przedziału; ostatnie wskazuje cel.
    scoutMaxLooks: 2,
    scoutMinHoldS: 0.35,
    scoutMaxHoldS: 0.8,
    // Długość wyprawy: krótsza nie wygląda na zwiedzanie, dłuższa — na ucieczkę przez scenę.
    // W ciasnej scenie stworek idzie najdalej, jak może, ale nie krócej niż tightTripAxes —
    // inaczej tylko się rozgląda.
    minTripAxes: 0.6,
    maxTripAxes: 2.5,
    tightTripAxes: 0.15,
    // Średnia prędkość marszu (osi/s): spacer.
    speedAxes: 0.5,
    // Próby losowania celu na jedną decyzję: w zwykłej scenie prawie zawsze któraś trafia w przedział
    // długości wyprawy, a w ciasnej zostaje najdalsza.
    targetTries: 8,
    // Bezpiecznik marszu: najwyżej tyle razy dłużej niż przejście drogi ze średnią prędkością, plus zapas
    // w sekundach — cel, do którego coś nie pozwala dojść, nie zatrzyma stworka na zawsze.
    tripTimeFactor: 3,
    tripTimeExtraS: 2,
  }),
  follower: Object.freeze({
    // Podążanie (E6-03, animation/behaviors/follower.js): stworek idzie za punktem wskazanym
    // kursorem albo palcem (wejście 'point', K-3) chodem z grupy walk i staje obok niego, patrząc
    // na punkt. Długości w osiach ciała.
    // Średnia prędkość marszu (osi/s): żwawiej niż odkrywca — ktoś go woła.
    speedAxes: 0.8,
    // Stworek staje, gdy punkt jest tyle osi od środka jego osi (kursor przy końcu ciała, a nie
    // w środku stworka), a rusza znowu, gdy punkt odejdzie dalej o startAxes — drobne ruchy ręki
    // nie każą mu dreptać w miejscu.
    reachAxes: 0.5,
    startAxes: 0.2,
  }),
  party: Object.freeze({
    // Impreza (E6-04, animation/behaviors/party.js): taniec w miejscu w stałym takcie — przysiad na
    // każde uderzenie, wychylenie na przemian w boki, wzrok w stronę wychylenia. Długości w osiach
    // ciała, mierzone przy głowie (ogon stoi). Takt w uderzeniach na minutę, z zegara symulacji
    // (w E8-04 da go muzyka); co beatsPerBar uderzeń akcent — przysiad i puls grubości accent razy
    // mocniejsze.
    tempoBpm: 120,
    beatsPerBar: 4,
    accent: 1.5,
    // Przysiad: głowa schodzi ku ogonowi o dipAxes, ciało ściska się i odbija (squash & stretch
    // z fizyki). Zejście zajmuje dipFraction uderzenia — szybko, w takt — a powrót resztę. Pomiar
    // E6-04 (7 rysunków): szarpnięcie głowy do 11,5 osi/s² przy progu odruchu mrugania 30, ściśnięcie
    // ciała do 7%, szerokość z pulsem grubości 0,92–1,30 rysunku.
    dipAxes: 0.04,
    dipFraction: 0.35,
    // Wychylenie: głowa na przemian o tyle w obie strony, skrajnie na uderzeniach. Po wyjściu z tańca
    // lekkie węzły wracają szybciej niż ciężkie, więc ciało na chwilę się zgina: przy 6% czworonóg
    // dochodził do limitu zgięcia (pomiar E6-04), przy 4,5% — do 15° przy limicie 18°.
    leanAxes: 0.045,
    // Puls grubości w takt przysiadu (mnożnik trybu, K-4): tyle na uderzeniu, accent razy więcej na akcencie.
    puff: 0.12,
    // Wzrok: punkt tyle osi w bok od głowy przy skrajnym wychyleniu; dalszy niż gaze.targetReachAxes,
    // więc oczy dochodzą do pełnego wychylenia, zanim ciało dojdzie do skrajnego.
    gazeAxes: 1,
    // Taniec rozkręca się od zera przez tyle uderzeń. Bez tego tor zaczynał się w skrajnym wychyleniu,
    // lekka głowa dobiegała do niego szybciej niż ciężka szyja i czworonóg zginał się do limitu
    // (pomiar E6-04: 17,5°; przy 4 uderzeniach 2,5° — tyle co w samym tańcu).
    startBeats: 4,
    // Falowanie i oddech przyciszone (w spoczynku pełne): takt czyta się wyraźnie, a puls grubości
    // zastępuje oddech.
    sway: 0.2,
    breath: 0,
  }),
  mirror: Object.freeze({
    // Lustro stworka u gościa (E6-06, D-02; render/pose-buffer.js): pozy z silnika hosta przychodzą
    // kilkanaście razy na sekundę (APP_CONFIG.network.poseIntervalMs) z nierównym opóźnieniem sieci,
    // więc gość odtwarza je z bufora z tym opóźnieniem za najszybszą dostawą, interpolując między
    // sąsiednimi pozami. Mieści odstęp póz (ok. 67 ms) i rozrzut dostaw do ok. 80 ms; D-02 dopuszcza
    // 0,1–0,2 s. Spóźniona ponad to poza zatrzymuje lustro na chwilę na najnowszej.
    delayMs: 150,
    // Przesunięcie zegara hosta względem gościa to najmniejsza różnica „przyjście − czas pozy” z tylu
    // ostatnich milisekund: opóźnienie sieci tylko dokłada, więc minimum to najszybsza droga.
    clockWindowMs: 2000,
    // Zmiana tego przesunięcia (np. wolniejsza trasa) dochodzi płynnie — odtwarzanie przyspiesza albo
    // zwalnia najwyżej o ten ułamek, czego oko nie widzi — a większa niż resyncMs przeskakuje od razu
    // (zatkane łącze, które puściło: lustro nie nadrabia sekund w zwolnionym tempie).
    clockSlew: 0.05,
    resyncMs: 1000,
    // Tyle póz mieści bufor — przy 15 na sekundę ok. 2 s, z zapasem na opóźnienie i chwilowe zatory.
    capacity: 32,
  }),
});
