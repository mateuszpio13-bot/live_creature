# Live Creature — plan projektu

> **Jedyne źródło prawdy o projekcie.** Wizja, decyzje, architektura, zadania, testy i bieżący stan są w tym pliku — nie w innych notatkach i nie w historii rozmów.
>
> **Jedno okno rozmowy = jeden etap.** Każde nowe okno dostaje automatycznie briefing zbudowany z tego pliku: sekcję 0, sekcję aktywnego etapu i mapę numerów wierszy (mechanizm opisuje §8). Resztę czyta się punktowo, tylko gdy wymaga tego etap.
>
> Czytasz ten plik bez briefingu? Wystarczą sekcja 0 i sekcja aktywnego etapu w §5.

## 0. Briefing sesji

<!-- BRIEFING:START — treść do znacznika END trafia do każdego nowego okna rozmowy; pilnuj zwięzłości (kontrola: --sprawdz) -->

**Live Creature** to aplikacja webowa: host tworzy pokój (kod, link, QR), gość dołącza z telefonu i rysuje stworka, rysunek płynie na żywo do hosta, a po kliknięciu **OŻYW** zamienia się na ekranie hosta w organicznie poruszającą się postać. Technika: czyste ES Modules bez bundlera, Canvas 2D, WebRTC przez PeerJS, hosting statyczny. Zakres pierwszej wersji: jeden gość, stworek u hosta i gościa, sesja tymczasowa, zero kosztów (decyzje: §2).

### 0.1 Stan bieżący

| Pole | Wartość |
|---|---|
| Aktywny etap | 8 |
| Czeka na użytkownika | — |

### 0.2 Zasady

1. **Zakres.** Pracuj wyłącznie w folderze `live_creature`. Nie czytaj, nie kopiuj i nie zmieniaj plików spoza niego. Niczego nie pobieraj ani nie instaluj bez wyraźnej zgody użytkownika.
2. **Jedno okno rozmowy — jeden etap.** Zadania rób po kolei: następne dopiero, gdy poprzednie przeszło testy. Nie łącz w jednym kroku sieci, interfejsu, wejścia dotykowego, fizyki i zachowań.
3. **Jedna metoda pracy.** Trzymaj się tego briefingu i standardów z §4. Żadnych dodatkowych dokumentów (planów, raportów, ADR) ani innych szablonów pracy — także gdy podsuwa je skill lub wtyczka.
4. **Plan bez śmieci.** W planie zmieniasz tylko: pole wyboru zadania, „Stan bieżący”, wiersz etapu w §7.1 oraz fakty, które naprawdę się zmieniły (decyzja, kontrakt, otwarty problem). Żadnych dzienników, opisów przebiegu prac ani archiwów — historia jest w commitach.
5. **Oszczędzaj kontekst.** Plan i kod czytaj punktowo, nie całymi plikami bez potrzeby.
6. **Najpierw czytaj.** Kod zmienianych plików, ich zależności i miejsca wywołań. Nie przebudowuj działającego modułu, nie zmieniaj publicznego API i nie usuwaj funkcji bez sprawdzenia użyć i bez uzasadnienia.
7. **Nic dużego „przy okazji”.** Refaktoring, zmiana architektury lub protokołu, przebudowa fizyki to osobne zadania: najpierw plan, ryzyka i sposób wycofania.
8. **Fizyka.** Parametry tylko w `creature-config.js`. Zmiana algorytmu wymaga testów, porównania przed/po i opisu wpływu na stabilność.
9. **Testy uczciwie.** Po zmianie uruchom testy modułu i test podstawowy (§6.1; T1–T2: `node tools/browser-check.mjs`). Wynik to PASS, FAIL, BLOCKED albo NOT RUN — nie zgłaszaj testu, którego nie wykonano. Prawdziwy telefon i sieć ważą więcej niż emulacja czy dwie karty przeglądarki.
10. **Zależności i usługi** tylko z uzasadnieniem i zgodą użytkownika; żadnych płatnych (D-07).
11. **Kod.** Jeden plik — jedna odpowiedzialność (granice: §3.3). Komentarze po polsku, wyjaśniają „dlaczego”; identyfikatory i nazwy plików po angielsku.
12. **Decyduj w granicach planu.** Decyzje techniczne podejmuj sam i nazwij je jednym zdaniem. Pytaj tylko o zakres, koszty, konta, instalacje, zmianę decyzji z §2 i testy, których nie zrobisz sam (telefon, sieć). Faktów nie zgaduj — sprawdzaj; ZAŁOŻENIE z §2 potwierdź w zadaniu rewizji danymi albo pytaniem.

### 0.3 Przebieg rozmowy

**Start** — użytkownik wkleja polecenie zaczynające się od „START ETAPU” (pełny tekst: §8.2); samo „kontynuuj” znaczy to samo.

1. To okno realizuje aktywny etap, od pierwszego nieodhaczonego zadania — chyba że po „START ETAPU” stoi inny numer.
2. Zacznij odpowiedź od wiersza stanu: **Etap N — nazwa · zadania x/y · zaczynam od E#-## · zalecane: model · moc · briefing: z hooka albo wczytany skryptem**. Jeśli model tej rozmowy jest inny niż zalecany, dopisz to i zapytaj, czy kontynuować.
3. Przeczytaj sekcje z wiersza „Czytaj” (mapa wierszy: koniec briefingu) i sprawdź stan faktyczny: pliki etapu, `git status`, `git log -5`. Jeśli lista zadań nie pasuje już do kodu lub decyzji, najpierw popraw ją w planie.
4. Zapowiedz kolejność prac i zacznij pierwsze zadanie. Commit jest jeden — na koniec etapu, za zgodą użytkownika.

**Każde zadanie:** duże (kilka nowych plików albo obszarów naraz) najpierw rozpisz na kroki i pokaż podział — to pierwszy przystanek. Po zadaniu lub kroku: testy → pole wyboru na `[x]` (tylko za całe zadanie) → **STOP**: wynik w 2–4 wierszach i czekaj na „dalej”.

**Koniec etapu — zanim powiesz „gotowe”**

1. Uruchom testy etapu i test podstawowy (§6.1).
2. Audyt (§6.4): agent `audytor-etapu`; ustalenia sprawdź, potwierdzone błędy popraw i powtórz testy.
3. W planie: wiersz etapu w §7.1 (status i podsumowanie do dwóch zdań: co działa, wynik testów), „Aktywny etap” na następny, „Czeka na użytkownika”.
4. Uruchom `node .claude/hooks/session-briefing.mjs --sprawdz` i popraw zgłoszone błędy.
5. Zapytaj o zgodę i zrób commit `E#: opis` ze wszystkimi zmianami etapu.
6. Podsumuj użytkownikowi w najwyżej sześciu wierszach: co działa · wyniki testów · co ma sprawdzić ręcznie · następny etap i zalecany dla niego model. Na koniec podaj w bloku kodu polecenie startowe z §8.2.

Jeśli etap nie mieści się w jednej rozmowie, zakończ na odhaczonym zadaniu — następne okno podejmie od pierwszego nieodhaczonego.

<!-- BRIEFING:END -->

## 1. Produkt

### 1.1 Wizja

Live Creature to aplikacja webowa działająca w przeglądarce, bez instalacji:

- **Host** uruchamia pokój i dostaje krótki kod, link do skopiowania oraz kod QR.
- **Gość** otwiera link albo skanuje QR telefonem i od razu jest w pokoju.
- Gość rysuje stworka na kartce; rysunek pojawia się u hosta na żywo, kreska po kresce.
- Host klika **OŻYW**. Aplikacja analizuje rysunek i zamienia go w poruszającą się postać na ekranie hosta.
- Host przełącza zachowania stworka: autonomiczne odkrywanie, podążanie za kursorem, tryb impreza.
- Projekt rośnie modułowo: nowe animacje i zachowania nie wymagają przebudowy całości.

### 1.2 Role i przepływ pokoju

**Host** tworzy pokój, udostępnia link i QR, widzi stan połączenia i rysunek gościa na żywo, uruchamia ożywienie i wybiera zachowanie stworka — albo oddaje stery gościowi i może je odebrać (D-21). Typowo: komputer lub duży ekran.

**Gość** dołącza przez `?room=KOD` albo wpisując kod na ekranie startowym, widzi stan połączenia i rysuje palcem, myszą lub piórem. Strona nie może mu się przy tym przewijać ani odświeżać. Po OŻYW hosta stworek ożywa też u gościa: telefon pokazuje w miejscu kartki lustro stworka hosta — to samo miejsce i ruch (D-02, od E6-06) — a „Rysuj dalej” wraca do rysunku. Sterować stworkiem gość może dopiero wtedy, gdy host odda mu stery (D-21, E6-07).

Przepływ:

1. Host wybiera „Utwórz pokój”; aplikacja losuje kod i otwiera połączenie.
2. Host widzi kod, link, przycisk kopiowania i QR.
3. Gość otwiera link; jego przeglądarka sprawdza kod i łączy się z hostem.
4. Obie strony pokazują prawdziwy stan połączenia.
5. Gość rysuje; host odbiera kreski i rysuje je na żywo.
6. Host klika OŻYW; silnik analizuje aktualny rysunek i uruchamia postać.

Sytuacje brzegowe — zachowanie ustala wskazane zadanie i wpisuje je do tej tabeli:

| Sytuacja | Zachowanie | Ustala |
|---|---|---|
| Błędny lub nieistniejący kod | Zły format (w polu albo w linku `?room=`): ekran startowy z tym kodem w polu i podpowiedzią, a adres traci błędny `?room=`. Pokoju o tym kodzie nie ma: widok gościa z „Nie ma takiego pokoju”, „Spróbuj ponownie” i „Wpisz inny kod” (formularz z kodem; „Wstecz” wraca do pokoju). Kreski zostają przy każdej ponownej próbie. | E3-04 |
| Pokój zajęty (drugi gość) | Host odmawia i zostaje z pierwszym gościem (D-01); drugi widzi „Pokój jest zajęty”, „Spróbuj ponownie” i „Wpisz inny kod”. Ta sama karta gościa (ten sam `guestId`) to nie drugi gość — zastępuje swoje stare połączenie. Zduplikowana karta jest drugim gościem: przy wejściu pyta inne karty przeglądarki, czy jej `guestId` jest w użyciu, i wtedy bierze nowy. Po wyjściu gościa pokój przyjmuje następnego. | E3-04 |
| Sieć blokuje połączenie P2P | Gdy negocjacja ICE zawiedzie albo kanał nie otworzy się w 20 s, gość widzi „Sieć blokuje połączenie” z podpowiedzią (inna sieć, dane komórkowe zamiast Wi-Fi) i „Spróbuj ponownie”; host dalej czeka na gościa. Przekaźnika TURN nie ma (E3-08, D-07), więc taka sieć nie połączy się wcale (§7.2); według prób użytkownika telefon na danych komórkowych łączy się z komputerem w domowym Wi-Fi. | E3-04 |
| Brak internetu lub serwera sygnalizacji | Host: „Pokój nie powstał” bez kodu, QR i linku, „Spróbuj ponownie” zakłada pokój z nowym kodem (po odświeżeniu strony — z dotychczasowym). Utrata serwera przy otwartym pokoju: host rejestruje pokój ponownie pod tym samym kodem — po 1, 2, 4, 8, a potem co 15 s bez limitu, po powrocie sieci lub na kartę od razu; bez gościa status „Łączę ponownie…”, a przyjęty gość rysuje dalej. Gość: „Brak połączenia z serwerem” i „Spróbuj ponownie”. Niewczytana biblioteka PeerJS: „Odśwież stronę”. | E3-04 |
| Rozłączenie i ponowne połączenie | Zerwanie wykrywa zamknięcie kanału albo puls — 10 s ciszy (K-2). Gość łączy się sam: próby po 1, 2, 4, 8, a potem co 15 s, póki mieszczą się w 60 s od zerwania; po powrocie sieci lub na kartę — od razu. Status „Łączę ponownie…”, rysowanie trwa, a każde połączenie zaczyna się od migawki, więc host dostaje też kreski z przerwy. Bez skutku: „Połączenie zerwane” i „Połącz ponownie” (powrót sieci lub karty też zaczyna próby od nowa); bez pokoju na serwerze — „Pokoju już nie ma” (wiersz o zamknięciu pokoju). Host czeka z ostatnim rysunkiem na ekranie i przyjmuje tego samego gościa po `guestId`. Lustro stworka u gościa zamiera na ostatniej klatce; po powitaniu host przysyła stan stworka od nowa — ten sam stworek tylko odbudowuje lustro, a nowy (OŻYW w przerwie) staje w miejscu kartki. Nie ponawia się pierwsze dołączenie (błąd widać od razu), zamknięty pokój ani odmowa. | E3-07, E6-06 |
| Odświeżenie strony gościa lub hosta | Widok zostaje: gość ma adres `?room=`, host wpis w historii („Wstecz” wraca z niego do startu). Gość: rysunek pokoju czeka w pamięci karty (D-05), więc po odświeżeniu — także po wyrzuceniu karty z pamięci przez Androida — kartka wraca, ten sam `guestId` pozwala hostowi rozpoznać gościa, a migawka przywraca u niego rysunek; „Cofnij” zaczyna od nowa, inny kod pokoju — od pustej kartki. Host: kod pokoju czeka w pamięci karty, więc odświeżona strona rejestruje ten sam pokój, gość wraca do niego sam (ponowne łączenie), a jego migawka przywraca rysunek u hosta. Gdy serwer trzyma jeszcze rejestrację poprzedniej strony, host ponawia kod w odstępach i w oknie ponownego łączenia (60 s), a potem — np. w zduplikowanej karcie — dostaje nowy kod. „Wstecz” zamyka pokój i zapomina kod. Stworek: odświeżony gość po powitaniu znowu widzi lustro stworka hosta; odświeżony host zaczyna bez stworka, więc gość wraca do kartki. | E3-07, E6-06 |
| Zamknięcie pokoju przez hosta | „Wstecz” u hosta zamyka pokój: gość dostaje pożegnanie, status „Rozłączono” i „Host zamknął pokój” z „Wpisz inny kod”; nikt nie ponawia. Zamknięcia karty lub przeglądarki hosta strona nie odróżni od odświeżenia, więc gość łączy się ponownie jak po zerwaniu; gdy po serii prób pokoju nadal nie ma na serwerze — „Pokoju już nie ma” z „Połącz ponownie” i „Wpisz inny kod” (pokój wraca, gdy host otworzy go znowu w tej samej karcie). Rysunek zostaje u gościa. | E3-07 |

Kod pokoju to wygoda, a nie zabezpieczenie: cztery znaki dają małą przestrzeń. Dodatkowych zabezpieczeń nie ma (ocena E3-04): pokój żyje tylko, póki host ma otwartą kartę, przyjmuje jednego gościa (D-01), a zgadnięty kod pozwala najwyżej rysować na cudzym ekranie — host zakłada wtedy nowy pokój. Limit prób i wygasanie pokoi wymagałyby własnego serwera (D-07), bo publiczny serwer PeerJS przyjmie połączenie z pominięciem aplikacji; losowy token w linku wykluczyłby wpisanie kodu z ekranu hosta; potwierdzanie gościa przez hosta to dodatkowy krok przy każdym dołączeniu — do ponownej oceny, jeśli zdarzy się nadużycie. W kodzie front-endu nie ma sekretów: dane serwera PeerJS i TURN z §3.1 są publiczne.

### 1.3 Docelowe wrażenie

Stworek ma wyglądać jak żywy organizm: bezwładność, sprężystość, falowanie, oddychanie, mruganie, reakcje na bodźce. Jakość ruchu ma być wyraźnie lepsza niż przesuwanie niezależnych punktów — dlatego rysunek jest przypinany do wspólnego szkieletu (D-13), a nie animowany kreska po kresce.

### 1.4 Zakres pierwszej wersji

Pierwsza wersja (MVP) jest gotowa, gdy:

- host tworzy pokój i udostępnia go linkiem oraz QR;
- gość dołącza z telefonu bez wpisywania jakichkolwiek ustawień;
- rysowanie jest płynne i nie przewija strony;
- host widzi rysunek na żywo;
- OŻYW zamienia rysunek w animowanego stworka;
- fizyka jest stabilna, a jej parametry stroi się w jednym miejscu;
- błędy połączenia są obsłużone i zakomunikowane;
- aplikacja działa przez HTTPS na darmowym hostingu;
- lista testów regresji i stan w tym pliku są aktualne.

Odpowiada to etapom 0–4 razem z wdrożeniem testowym z E3-07. Etapy 5–9 podnoszą jakość ruchu, dodają zachowania, hosting docelowy i dźwięk oraz zamykają publikację.

Kolejność priorytetów: najpierw niezawodny przepływ host–gość i poprawne dane rysunku, potem stabilne ożywienie, dopiero potem zachowania, efekty i muzyka.

Poza pierwszą wersją (świadomie odłożone, lista w §7.4): wielu gości, zapis stworków, suwaki fizyki na żywo, oznaczanie części rysunku, gwarancja działania na iOS, jakiekolwiek płatne usługi.

## 2. Decyzje

Statusy: **POTWIERDZONA** — wybór użytkownika. **ZAŁOŻENIE** — przyjęte przez asystenta 2026-12-09 na podstawie upoważnienia „sam zdecyduj, żeby było jak najlepiej”; obowiązuje, a w zadaniu z kolumny „Rewizja” trzeba je potwierdzić z użytkownikiem lub danymi. Użytkownik może zmienić każdą decyzję w dowolnej chwili — zmiana trafia do tej tabeli.

| ID | Decyzja | Status | Rewizja | Konsekwencje |
|---|---|---|---|---|
| D-01 | Jeden gość na pokój | POTWIERDZONA 2026-12-09 | — | Jedno połączenie; wiadomości niosą `guestId`, żeby późniejsze rozszerzenie nie wymagało zmiany protokołu; drugi gość dostaje czytelną odmowę. |
| D-02 | Stworek ożywa u hosta i u gościa, a gość widzi to samo co host: stworka liczy silnik hosta, a gość pokazuje jego lustro — pozę z hosta na tej samej migawce, w kadrze pola hosta (zmiany z 2026-12-10: pierwotnie renderował tylko host, potem każda strona miała liczyć własny ruch) | POTWIERDZONA 2026-12-10 | — | Silnik nie zna sieci (K-3): host oddaje pozę (węzły kręgosłupa, grubość, oczy), sesja stworka (`network/creature-session.js`) wysyła ją kilkanaście razy na sekundę (K-2), a egzemplarz silnika u gościa ją rysuje bez własnej fizyki — miejsce, szturchnięcia, marsz i mrugnięcia jak u hosta, z opóźnieniem ok. 0,1–0,2 s. Host wysyła też swój szkielet, więc obie strony budują tego samego stworka. Zerwanie: lustro zamiera do ponownego połączenia. Realizacja: E6-06. D-17 (dźwięk tylko u hosta) bez zmian do rewizji E8-01. |
| D-03 | Gość rysuje dowolne kreski | POTWIERDZONA 2026-12-09 | — | Rolę kresek zgaduje heurystyka; kreska ma opcjonalne pole `role` na przyszły tryb oznaczania. |
| D-04 | Start od zera | POTWIERDZONA 2026-12-09 | — | Nie ma wcześniejszego kodu do analizy ani do zachowania. |
| D-05 | Sesja tymczasowa | POTWIERDZONA 2026-12-09 | — | Bez backendu; zapis tylko w pamięci karty (sessionStorage), która znika razem z kartą — gość trzyma tam identyfikator i rysunek pokoju, host — kod pokoju, więc odświeżenie niczego nie kasuje (uzupełnienie użytkownika z E3-07). |
| D-06 | Host steruje przyciskami trybów i kursorem | POTWIERDZONA 2026-12-09 | — | Panel hosta z przyciskami zachowań; suwaki fizyki poza pierwszą wersją. |
| D-07 | Zero kosztów | POTWIERDZONA 2026-12-09 | — | Żadnych płatnych usług (TURN, hosting, sygnalizacja). Gdy sieć blokuje P2P, aplikacja mówi to wprost zamiast korzystać z płatnego przekaźnika. |
| D-08 | Testy: telefon z Androidem jako gość, komputer z Windows jako host | POTWIERDZONA 2026-12-09 | — | iOS/Safari nie jest testowany: w wynikach NOT RUN, w instrukcji jako ograniczenie. |
| D-09 | Praca wyłącznie w folderze `live_creature`; nic nie jest pobierane ani instalowane bez zgody | POTWIERDZONA 2026-12-09 | — | Zasada 1 w §0.2. Biblioteki zewnętrzne dochodzą dopiero po uzgodnieniu ich źródła. |
| D-10 | Asystent: Claude Code w VS Code; jedno okno rozmowy na etap; ten plik jest jedynym źródłem prawdy, wczytywanym hookiem; plan przechowuje stan i krótkie podsumowania etapów, bez dzienników | POTWIERDZONA 2026-12-09 | — | Mechanizm w §8. Nie powstają osobne dokumenty o projekcie, dzienniki sesji ani archiwa; historia jest w commitach. |
| D-11 | PeerJS zostaje, ale za własnym API w `network/` | POTWIERDZONA 2026-12-09 | — | Technologię połączenia da się wymienić bez zmian w reszcie aplikacji. Rewizja E3-08: to, czy sieć przepuści połączenie, zależy od NAT i przekaźnika, a nie od biblioteki — inna biblioteka WebRTC tego nie zmieni; PeerJS i jego publiczny serwer sygnalizacji działają (testy na prawdziwym serwerze, także z GitHub Pages). |
| D-12 | Canvas 2D | ZAŁOŻENIE | — | WebGL tylko wtedy, gdy jakość deformacji naprawdę tego wymaga. Rewizja E5-01 (pomiary): przy limitach K-1 (1000 kresek, 20 000 punktów) parser 6 ms, fizyka+poza 1,1 ms/klatkę, typowy rysunek 0,02 ms — Canvas 2D wystarcza. |
| D-13 | Stworek to wspólny szkielet (kręgosłup z fizyką) z przypiętymi punktami rysunku, a nie niezależnie poruszające się kreski | ZAŁOŻENIE | — | Kształt nie rozjeżdża się w ruchu; parser i format K-1 nie zakładają jednej kreski. Rewizja E5-01 (pomiary): potwierdzona — energia nie rośnie (10 min zaburzeń), po impulsie powrót do rysunku w 1–2 s, bez NaN; granice jakości (skok ramki przy węzłach, przejściowy rozciąg, absolutny limit prędkości, identyczna dynamika każdego stworka) adresują E5-02…E5-04. FABRIK jako odwrotna kinematyka do celu jest w E5 zbędny (ewentualnie E6, gdyby zachowanie sięgało do celu), ale jego mechanika przebiegów przód–tył wchodzi w E5-04 jako projekcja ograniczająca rozciąg segmentów. |
| D-14 | Rysunek żyje w logicznym układzie współrzędnych. Pusta kartka przyjmuje proporcje ekranu gościa (w granicach 1:2–2:1), pierwsza kreska zamraża je do wyczyszczenia, a proporcje są zapisane w rysunku | POTWIERDZONA 2026-12-09 | — | Wygląda tak samo u gościa i hosta, niezależnie od ekranu; obrót w trakcie rysowania zmniejsza kartkę, a nie zmienia jej kształtu; host i silnik przyjmują każde proporcje z tego zakresu. |
| D-15 | Wdrożenie testowe na darmowym hostingu statycznym już w etapie 3 | POTWIERDZONA 2026-12-09 | — | Test z sieci komórkowej wymaga publicznego adresu HTTPS. Wybór użytkownika z E3-07: GitHub Pages z publicznego repozytorium; od E7-02 (decyzja użytkownika 2026-12-11) repozytorium należy do darmowej organizacji `live-creature`, więc adres strony nie zawiera nazwy konta (§3.1). Pages podaje pliki z `Cache-Control: max-age=600`, więc moduły i style mają w adresie wspólną wersję wdrożenia ze skrótu treści — po wdrożeniu przeglądarka pobiera je od nowa razem (E7-02, §3.1). |
| D-16 | Testy jednostkowe wbudowanym `node --test`, bez zależności | ZAŁOŻENIE | — | Logika jest oddzielona od DOM, żeby dało się ją uruchomić w Node. Sprawdzone w E0-02: działa bez `package.json`. |
| D-17 | Dźwięk tylko u hosta | ZAŁOŻENIE | E8-01 | Wynika z D-02. |
| D-18 | Komentarze i dokumentacja po polsku; identyfikatory i nazwy plików po angielsku | ZAŁOŻENIE | na życzenie | Zasada 11 w §0.2. |
| D-19 | Liczy się efekt, nie oszczędność: opus do budowy, fable tylko do etapów wymagających kreatywnego podejścia; moc high, xhigh albo max — bez sonnet i bez niższych mocy | POTWIERDZONA 2026-12-09 | — | Zalecenie stoi w wierszu „Model i moc” każdego etapu (przydział do etapów zaproponował asystent); hook pokazuje je na starcie okna i zgłasza inny model, a `--sprawdz` odrzuca wartości spoza tej decyzji. |
| D-20 | Szturchnięcie ma dwa tryby do przełączania: sprężysty — stworek odskakuje i wraca w miejsce z rysunku; przesuwający — stworek sunie po scenie i w nowym miejscu wraca do kształtu z rysunku (do pionu, bez obrotu). Docelowo przesuwający | POTWIERDZONA 2026-12-10 | — | K-3: `poke` dostaje tryb. Silnik dostaje ruchomą kotwicę (przesunięcie pozy spoczynkowej) i granice sceny w jednostkach rysunku już w E6-00, nie w E6-02 — Odkrywca i Podążanie użyją tej samej kotwicy. Przełącznik w piaskownicy i u hosta (w E6-05 trafia do panelu trybów). Gość widzi przesunięcia w lustrze stworka hosta (D-02). |
| D-21 | Host może oddać gościowi stery stworka: wtedy steruje tylko gość — tryby, szturchnięcie i palec — a host ogląda jak gość; host w każdej chwili odbiera stery i całe sterowanie znika u gościa. Zanim host odda stery, gość go nie widzi („niespodzianka”) | POTWIERDZONA 2026-12-10 | — | Polecenia gościa idą do hosta (K-2), który prowadzi jedyny silnik (D-02), a gość widzi skutek w lustrze. Stery wracają do hosta także po rozłączeniu gościa; nowy gość zaczyna bez sterów. OŻYW zostaje u hosta. Realizacja: E6-07. |

## 3. Architektura

### 3.1 Założenia technologiczne

- Aplikacja statyczna: HTML, CSS i czyste ES Modules (`<script type="module">`), bez bundlera i bez kroku budowania.
- Canvas 2D do rysowania i do renderowania stworka (D-12).
- Pointer Events jako jedyna ścieżka wejścia dla myszy, dotyku i pióra.
- PeerJS/WebRTC do połączenia P2P host–gość (D-11), sygnalizacja przez darmowy publiczny serwer PeerJS (`0.peerjs.com:443`). Biblioteka: PeerJS 1.5.5 (MIT) — `vendor/peerjs/peerjs.min.js`, kopia bez zmian z paczki npm (suma SHA-512 zgodna z rejestrem). Plik nie jest modułem ES: `import()` przy tworzeniu pokoju lub dołączaniu wykonuje go i zostawia `window.peerjs`. Połączenie danych: `serialization: 'raw'` (napisy K-2) i `reliable: true` — bez tego PeerJS tworzy kanał nieuporządkowany. ICE: tylko STUN `stun.l.google.com:19302` — połączenie wyłącznie bezpośrednie, szyfrowane od końca do końca. Przekaźnika TURN nie ma (decyzje użytkownika z E3-08 i E7-01): darmowy TURN projektu PeerJS wybrany w E3-03 przestał istnieć (`eu-0`/`us-0.turn.peerjs.com` bez rekordów DNS), publiczny Open Relay (Metered) jest wyłączony (nazwa wskazuje adres 192.0.2.1 przeznaczony tylko do dokumentacji), a darmowe plany innych dostawców wymagają konta (rozpoznanie E7-01). Identyfikator hosta: `live-creature-KOD`. Wszystko w `APP_CONFIG.network`; kod PeerJS zna tylko `network/peer-manager.js`.
- HTTPS nie gwarantuje połączenia P2P przez każdy NAT lub firewall. Przekaźnika TURN nie ma (D-07, E3-08, E7-01), więc część sieci nie zadziała — aplikacja mówi to wprost.
- Biblioteki zewnętrzne (PeerJS, generator QR) w przypiętych wersjach; źródło — CDN albo kopia w repozytorium — jest uzgadniane z użytkownikiem w chwili dodawania (D-09).
- Generator QR (wybór użytkownika z E3-05): qrcode-generator 2.0.4 (MIT, Kazuhiko Arase) — `vendor/qrcode-generator/qrcode.mjs`, moduł ES bez importów, kopia bez zmian z paczki npm (sumy SHA-1 i SHA-512 paczki zgodne z rejestrem; SHA-256 pliku `ea91d711…11b7c0`); paczka nie ma pliku licencji, więc `LICENSE` obok to tekst MIT z nagłówka pliku. Wczytywany przez `import()` dopiero przy pierwszym pokoju hosta — gość go nie pobiera. Znaki koduje jako pojedyncze bajty, więc przyjmuje tylko ASCII (link z `guestUrl` zawsze nim jest). Korekcja błędów M, margines 4 pola (`APP_CONFIG.room`); obraz to SVG budowane w `ui/qr-code.js`.
- Hosting: GitHub Pages (D-15) — https://live-creature.github.io/, strona organizacji z gałęzi `main` repozytorium `live-creature/live-creature.github.io` (katalog główny; `.nojekyll`, więc pliki idą bez przetwarzania). Poprzedni adres z nazwą konta nie działa od przeniesienia repozytorium (GitHub nie przekierowuje stron). Wdrożenie to push na `main`; GitHub przebudowuje stronę w ok. 30 s. Commity mają adres noreply z GitHuba (prywatny e-mail użytkownika nie trafia do historii).
- Polityka cache (E7-02): Pages podaje każdy plik z `Cache-Control: max-age=600`, nie pozwala tego zmienić i pomija zapytanie w adresie (pod każdym `?v=` oddaje bieżącą treść), więc wszystkie moduły i style mają w adresie jedną wersję wdrożenia — `?v=` i 8 znaków skrótu SHA-256 z treści wszystkich plików strony. Moduły dostają ją przez mapę importów w `index.html` (przekierowuje każdy import, także `import()` bibliotek z `vendor/`), style wprost w `<link>`. Każda zmiana daje nowe adresy wszystkim plikom, więc moduły jednej wizyty pobierają się i wygasają razem; osobne wersje plików mieszały stare moduły z nowymi przy dwóch wdrożeniach w ciągu 10 min (audyt E7). Ryzyko zostaje dla bibliotek z `vendor/` wczytywanych dopiero przy pokoju i plików usuniętych z pamięci przeglądarki — naprawia je odświeżenie strony; sam `index.html` może być stary do 10 min (cała aplikacja w starej wersji). Worklety, workery i `fetch()` omijają mapę importów — wersję dopisują z `new URL(import.meta.url).search`. Wersję wpisuje `node tools/stamp-assets.mjs` (§3.5); przeglądarka bez map importów (Safari przed 16.4) wczyta te same pliki bez wersji.
- Logika (model rysunku, protokół, parser, fizyka) nie dotyka DOM i nie ma efektów ubocznych przy imporcie — dzięki temu testuje się ją w Node, bez przeglądarki (D-16).

### 3.2 Struktura katalogów

Struktura docelowa. Pliki powstają dopiero wtedy, gdy pojawia się realna odpowiedzialność do wydzielenia — nie twórz pustych modułów na zapas. Co istnieje naprawdę, pokazuje repozytorium (`git ls-files`), a nie ten plik; jeśli realna struktura zaczyna odbiegać od poniższej, popraw ją tutaj.

```text
live_creature/
├── plan_pracy_live_creature.md   # jedyne źródło prawdy (ten plik)
├── CLAUDE.md                     # awaryjny wskaźnik do planu dla asystenta
├── .claude/                      # mechanizm sesji: hook i skrypt briefingu (§8)
├── index.html
├── README.md                     # instrukcja dla hosta i gościa (E9-05)
├── assets/
│   ├── images/
│   └── audio/
├── styles/
│   ├── base.css
│   ├── layout.css
│   ├── guest.css
│   └── host.css
├── src/
│   ├── app.js                    # inicjalizacja i łączenie modułów
│   ├── config/
│   │   └── app-config.js         # ustawienia aplikacji, limity, flagi
│   ├── ui/
│   │   ├── start-ui.js           # ekran startowy: utwórz pokój albo wpisz kod
│   │   ├── host-ui.js            # panel hosta i jego kontrolki
│   │   ├── guest-ui.js           # interfejs gościa
│   │   ├── mode-buttons.js       # przyciski trybów stworka: panel hosta i stery gościa
│   │   ├── room-ui.js            # kod, link, QR
│   │   ├── qr-code.js            # kod QR z linku: biblioteka z vendor/ i obraz SVG
│   │   ├── status-ui.js          # komunikaty i stan połączenia
│   │   └── confirm-dialog.js     # okno potwierdzenia nieodwracalnej akcji
│   ├── drawing/
│   │   ├── canvas.js             # płótno: rozdzielczość, skalowanie, rysowanie kresek
│   │   ├── input.js              # Pointer Events
│   │   ├── strokes.js            # model rysunku (kontrakt K-1)
│   │   ├── smoothing.js          # wygładzanie i próbkowanie punktów
│   │   ├── eraser.js             # gumka: cięcie kresek na kawałki
│   │   ├── history.js            # historia czynności dla „Cofnij” (kreski i starcia)
│   │   └── drawing-storage.js    # rysunek gościa w pamięci karty: powrót po odświeżeniu (D-05)
│   ├── network/
│   │   ├── network.js            # publiczne API komunikacji
│   │   ├── peer-manager.js       # PeerJS: zestawianie i zamykanie połączeń
│   │   ├── room-code.js          # generowanie i walidacja kodu pokoju
│   │   ├── protocol.js           # format i wersja wiadomości (kontrakt K-2)
│   │   ├── drawing-receiver.js   # u hosta: zmiany rysunku gościa do modelu, mapa kresek, prośba o migawkę
│   │   ├── creature-session.js   # stworek hosta i lustro gościa: OŻYW, tryby, pozy, stery, palec (bez DOM, zegar z app.js)
│   │   └── transport-queue.js    # kolejka, grupowanie, kontrola przepływu
│   ├── creature/
│   │   ├── creature.js           # publiczne API silnika (kontrakt K-3)
│   │   ├── creature-config.js    # wszystkie parametry fizyki i animacji
│   │   ├── creature-parser.js    # analiza wielokreskowego rysunku
│   │   ├── rig.js                # szkielet i przypięcie punktów rysunku
│   │   ├── skin.js               # skóra: rysunek przypięty do kręgosłupa i jego deformacja
│   │   ├── pose.js               # poza dla lustra gościa: zapis i sprawdzenie (K-3)
│   │   ├── mirror.js             # lustro stworka hosta u gościa (D-02) i przeliczenie jego kadru
│   │   ├── body-trail.js         # ślad ciała: stuknięcie z opóźnionego lustra trafia w stworka
│   │   ├── physics/
│   │   │   ├── springs.js        # sprężyny, tłumienie, bezwładność
│   │   │   ├── constraints.js    # ograniczenia i stabilizacja
│   │   │   ├── anchor.js         # ruchoma kotwica: ślizg stworka po scenie (D-20)
│   │   │   └── poke.js           # szturchnięcie: trafienie w sylwetkę i impuls
│   │   ├── animation/
│   │   │   ├── sway.js               # falowanie spoczynkowe w poprzek bieżącego kierunku ciała
│   │   │   ├── breathing.js
│   │   │   ├── blinking.js           # oczy: dorysowanie, mruganie, powieki
│   │   │   ├── gaze.js               # wzrok: dokąd patrzą oczy
│   │   │   ├── squash-stretch.js
│   │   │   ├── tempo.js              # tempo życia z wielkości stworka (rig, chód)
│   │   │   ├── walk.js               # chód po scenie: marsz do celu (odkrywca, podążanie)
│   │   │   ├── behavior-manager.js   # menedżer zachowań (kontrakt K-4)
│   │   │   └── behaviors/
│   │   │       ├── registry.js       # rejestr trybów
│   │   │       ├── idle.js           # spoczynek
│   │   │       ├── explorer.js       # odkrywca: zwiedzanie sceny
│   │   │       ├── follower.js       # podążanie za punktem (kursor, palec)
│   │   │       └── party.js          # impreza: taniec w miejscu w stałym takcie
│   │   └── render/
│   │       ├── creature-renderer.js
│   │       └── pose-buffer.js    # bufor póz lustra: opóźnienie i interpolacja
│   ├── audio/
│   │   └── audio-manager.js      # Web Audio API
│   └── utils/
│       ├── math.js
│       ├── random.js             # losowanie kodu pokoju i identyfikatora gościa
│       ├── logger.js
│       └── performance.js
├── vendor/                       # biblioteki zewnętrzne w przypiętych wersjach, bez zmian, z licencjami
│   ├── peerjs/
│   └── qrcode-generator/
├── dev/
│   └── sandbox.html              # próby silnika stworka bez sieci (E4-01)
├── tools/
│   ├── dev-server.mjs            # lokalny serwer statyczny, dostępny z telefonu (§3.5)
│   ├── browser-check.mjs         # test stron w Edge bez okna: konsola, przepełnienia, zrzuty (§3.5)
│   ├── stamp-assets.mjs          # wersje modułów i stylów w adresach w index.html (§3.1, §3.5)
│   └── creature-stage-tests.mjs  # ruch i oczy stworka na realistycznych rysunkach, bez przeglądarki (§3.5)
└── tests/
    ├── unit/                     # testy `node --test`, plik `nazwa.test.js` na moduł
    └── browser/                  # scenariusze `browser-check` (np. rysowanie prawdziwym wejściem)
```

### 3.3 Granice modułów

| Moduł | Odpowiada za | Czego nie robi |
|---|---|---|
| `app.js` | inicjalizację, łączenie modułów, cykl życia aplikacji | nie zawiera fizyki ani szczegółów protokołu |
| `network/` | pokoje, połączenia, protokół, kolejki, sesję stworka przy gościu (co i kiedy wysłać) | nie rysuje na płótnie |
| `drawing/` | pobieranie kresek, model rysunku, rysowanie kartki | nie zna PeerJS |
| `creature/` | analizę rysunku, szkielet, fizykę, animację, renderowanie stworka | nie zarządza pokojami ani interfejsem |
| `ui/` | wyświetlanie stanu i obsługę kontrolek | nie zawiera algorytmów fizyki |
| `audio/` | dźwięki i `AudioContext` | nie steruje siecią |
| `utils/` | małe wspólne narzędzia | nie jest schowkiem na dowolny kod |

### 3.4 Kontrakty danych

Kontrakt to ustalony kształt danych lub API na styku modułów. Zadanie, które go ustala, wpisuje tutaj obowiązującą wersję: pola, typy, krótki przykład. Późniejsza zmiana kontraktu jest osobnym zadaniem (zasada 7).

| ID | Kontrakt | Ustala | Stan |
|---|---|---|---|
| K-1 | Format rysunku | E2-01 | obowiązuje (wersja 1) |
| K-2 | Protokół wiadomości | E3-02, E6-06, E6-07 | obowiązuje (wersja 1) |
| K-3 | API silnika stworka | E4-01, E6-00, E6-03, E6-05, E6-06, E6-07 | obowiązuje (wersja 6) |
| K-4 | Interfejs zachowania | E6-01, E6-03 | obowiązuje (wersja 2) |

Wymagania znane już teraz:

- **K-1 Format rysunku — wersja 1, `src/drawing/strokes.js`.** Migawka: `{ version: 1, width, height, strokes: [{ id, points, lineWidth?, role? }] }`. `width`, `height` — kartka w jednostkach logicznych: krótszy bok zawsze 1000, proporcje 1:2–2:1 (D-14). `strokes` w kolejności rysowania (kawałki po gumce trafiają na koniec); `id` — liczba całkowita od 1 do 1 000 000 000 (`maxStrokeId`), unikalna i niepowtarzana po wyczyszczeniu; `points` — płaska lista `[x0, y0, x1, y1, …]`, co najmniej jeden punkt (kropka to poprawna kreska), 0 ≤ x ≤ `width`, 0 ≤ y ≤ `height`, oś y w dół, zaokrąglenie do 0,1 (zapewnia piszący; czytelnik go nie sprawdza); punkty są punktami kontrolnymi gładkiej krzywej, a nie łamanej — host i stworek rysują je tą samą funkcją `traceSmoothPath` (`smoothing.js`); `lineWidth` — grubość kreski w jednostkach rysunku, 3–40 (`minLineWidth`, `maxLineWidth`), zaokrąglona do 0,1; model zapisuje ją zawsze, a brak (rysunek sprzed E3-09) znaczy 12 (`defaultLineWidth`); host i stworek rysują każdą kreskę jej grubością, więc rysunek wygląda jak u gościa, a gość wybiera ją piórem: 7, 9,5 albo 12 (`penLineWidths`, E3-09); `role` — opcjonalny identyfikator `[a-z][a-z0-9-]*` (D-03), nieznaną rolę czytelnik pomija. Limity w `APP_CONFIG.drawing`: 1000 kresek, 20 000 punktów. Przykład: `{"version":1,"width":1000,"height":1833.3,"strokes":[{"id":1,"points":[120,300,135.5,310],"lineWidth":6.5},{"id":2,"points":[400,200],"lineWidth":12,"role":"eye"}]}`. Model `createDrawing()`: `beginStroke(x, y, { lineWidth, role })`, `addPoint`, `endStroke`, `removeStroke` (cofnięcie), `replaceStrokes(removeIds, additions)` (gumka i cofnięcie starcia, E3-10: w całości albo wcale, z limitami; zwykłe zdarzenia usunięcia i rysowania, nowe identyfikatory), `clear`, `setSheet` (tylko pusta kartka), `snapshot()`, `load()` z walidacją (dane z sieci) i `subscribe()` ze zdarzeniami `stroke-start`, `stroke-points` (`from` — numer pierwszego nowego punktu), `stroke-end`, `stroke-remove`, `clear`, `sheet`, `load`, doręczanymi w kolejności zmian. Format nie zakłada jednej kreski i wystarcza do przypięcia całego rysunku do wspólnego szkieletu (D-13).
- **K-2 Protokół wiadomości — wersja 1, `src/network/protocol.js`.** Ramka kanału danych to tekst JSON w ASCII, najwyżej `APP_CONFIG.network.maxFrameBytes` (16 KiB); transport przenosi tylko napisy, więc format nie zależy od PeerJS (D-11). Wiadomość: `{ protocol: 1, type, guestId, …pola }`. Koperta (`protocol`, `type`, `guestId`) nie zmienia znaczenia między wersjami: inną wersję każda strona rozpoznaje sama (błąd `protocol-version` z wersją nadawcy). `guestId` — `[a-z0-9]{8,32}`; gość losuje 12 znaków (`createGuestId`) i trzyma je przez sesję karty, żeby host rozpoznał go po ponownym połączeniu; w wiadomości hosta wskazuje adresata (D-01). Typy (G — wysyła gość, H — host):
  - inicjujące: `hello` (G), `welcome` (H), `reject` (H; `reason`: `room-busy` | `protocol`), `bye` (G i H — świadome wyjście lub zamknięcie pokoju);
  - dane rysowania (G): `snapshot` (`drawing` — migawka K-1), `stroke-start` (`strokeId`, `x`, `y`, opcjonalnie `lineWidth` — brak znaczy grubość domyślną; strona, która pola nie zna, pomija je, więc wersja się nie zmienia), `stroke-points` (`strokeId`, `from` — numer pierwszego nowego punktu, `points` — płaska lista), `stroke-end` i `stroke-remove` (`strokeId`);
  - polecenia hosta (H): `snapshot-request`;
  - statusy: `ping` i `pong` (G i H; `seq`) — puls przyjętego połączenia: każda strona co `heartbeatIntervalMs` (2 s) wysyła `ping`, druga od razu odpowiada `pong` z tym samym `seq`, a cisza (żadnej ramki) przez `heartbeatTimeoutMs` (10 s) znaczy zerwanie;
  - statusy stworka hosta (E6-06, D-02; pola dodane w E6-06 są opcjonalne, wersja zostaje 1): `creature` (H) — `alive` (`false`: host nie ma stworka), przy żywym stworku `number` (rośnie z każdym OŻYW strony hosta: nowy numer gość pokazuje zamiast kartki, ten sam po powitaniu tylko odbudowuje lustro, a pozy innego numeru odrzuca) i `behavior` (tryb z silnika, K-3); pełny stan — po OŻYW i po każdym przyjęciu gościa, które sesja hosta zgłasza zdarzeniem `{ type: 'welcome', guestId }` (także ponowne przyjęcie tego samego gościa, choć stan zostaje `connected`) — dokłada razem `drawing` (migawka K-1, z której host zrobił stworka, co najmniej jedna kreska) i `skeleton` (K-3 wersja 5; oczy wskazują kreski tej migawki), a zmiana trybu idzie bez nich; `pose` (H; `number`, `time`, `spine`, `girth`, `open`, `look`, `frame` — poza K-3 wersja 5) kilkanaście razy na sekundę (`poseIntervalMs`) przez `sendLatest` sesji hosta: przy zatkanym łączu (w buforze ponad `sendHighWaterBytes`) poza przepada, zamiast czekać w kolejce;
  - stery gościa (E6-07, D-21; nowe typy, wersja zostaje 1): `control` (H; `granted` — `true`: host oddał gościowi stery, `false`: odebrał je); gość ze sterami wysyła polecenia dla stworka hosta w jednostkach rysunku (K-3): `behavior-request` (G; `name` — tryb K-4), `poke` (G; `x`, `y`, `mode` — `spring` | `push`, `reach` — zasięg trafienia: zapas `poke.hitSlopPx` przeliczony przez gościa w skali jego lustra, bo te same piksele to na małym ekranie więcej jednostek rysunku, `seenAt` — czas hosta pozy, którą gość widział przy stuknięciu; pola z `pokeTarget` lustra, K-3 wersja 6) i `point` (G; `x` i `y` razem albo bez nich — palec zszedł z lustra). Punkt idzie przez `sendLatest` najwyżej raz na `network.poseIntervalMs`, jak pozy w drugą stronę (sesja i połączenie gościa mają je jak sesja hosta), a zniknięcie palca i reszta poleceń — zwykłym `send`, bo nie mogą przepaść; w przerwie połączenia polecenie przepada. Stery żyją tyle, co połączenie: po każdym powitaniu gość zaczyna bez nich, a host wykonuje tylko polecenia gościa ze sterami.

  Gość wysyła `snapshot` po każdym `welcome`, na `snapshot-request` oraz zamiast czyszczenia, zmiany kartki i wczytania — kartka jest wtedy pusta, a migawka ma kilkadziesiąt bajtów. Host nie przejmuje identyfikatorów kresek gościa: odbiorca trzyma mapę `id` gościa → `id` hosta (po wczytaniu migawki — tożsamość), więc K-1 zostaje bez zmian; nieznany `strokeId` albo `from` niezgodny z liczbą punktów kreski u hosta to rozjazd, na który host odpowiada `snapshot-request`. Wiadomość dłuższa niż ramka idzie w częściach `part` (`index`, `count`, `data` — kolejny wycinek tekstu wiadomości), kolejno i bez przeplatania; całość najwyżej `maxMessageBytes` (512 KiB; największy rysunek K-1 to 339 KiB, 44 ramki). Dekoder `createMessageDecoder({ sender })`, jeden na połączenie, sprawdza rozmiar, JSON, wersję, typ, nadawcę, pola i migawkę (`validateSnapshot`), oddaje tylko znane pola i nigdy nie rzuca — błąd to kod do dziennika. Przykład: `{"protocol":1,"type":"stroke-points","guestId":"k3x9q2m7a1b4","strokeId":3,"from":5,"points":[410.5,220,412,224.5]}`.
- **K-3 API silnika stworka — wersja 6, `src/creature/creature.js`.** Jedyne wejście do silnika: modułów `creature/` nie importuje się spoza niego. `createCreature(snapshot, { container, config })` → uchwyt stworka. `snapshot` — migawka K-1 z `drawing.snapshot()`: niezależna kopia, silnik przejmuje ją na własność (wołający już jej nie zmienia) i nie widzi późniejszych zmian rysunku; musi mieć co najmniej jedną kreskę — inaczej TypeError (OŻYW sprawdza to przed wywołaniem). `container` — element sceny: jego rozmiar wynika z CSS strony, a silnik tworzy w nim własne płótno (`createCanvas` z `drawing/canvas.js`: rozdzielczość, zmiany rozmiaru, odzyskany kontekst) i usuwa je w `destroy()`; stworek jest rysowany w całości, wyśrodkowany, z proporcjami kartki, atramentem ze zmiennej CSS `--ink` kontenera (tym samym co kartka; bez niej kolor z `config.scene`). `config` — parametry z `creature-config.js`, domyślnie `CREATURE_CONFIG`; wstrzykiwany w testach. Uchwyt: `start()` — uruchamia lub wznawia animację; `stop()` — zatrzymuje pętlę, ostatnia klatka zostaje na płótnie; `setBehavior(name)` — przełącza zachowanie (K-4), początkowo `'idle'`, nieznana nazwa to wpis do dziennika bez zmiany zachowania; `isRunning()` → boolean; `destroy()` — zatrzymuje i zwalnia pętlę oraz nasłuchiwacze. Wszystkie metody są idempotentne i odporne na szybkie klikanie (E4-06); po `destroy()` każda jest pustą operacją. Ponowne ożywienie (nowy rysunek) to `destroy()` + nowy `createCreature` — uchwyt nie przyjmuje nowej migawki. Silnik nie zna sieci ani interfejsu (D-02, §3.3), więc działa też w piaskownicy `dev/sandbox.html`; pętla i krok fizyki wg §4.4. Wersja 2 (E6-00) dodaje przeliczenie punktów i szturchnięcie: `clientToDrawing(clientX, clientY)` → `{ x, y }` — punkt w pikselach CSS okna (jak `clientX`/`clientY` zdarzeń wskaźnika) w jednostkach rysunku, czyli w układzie K-1 migawki, w którym stworek w spoczynku pokrywa się z rysunkiem (pas sceny obok wpisanej kartki daje wartości spoza 0…`width`/`height`); `drawingToClient(x, y)` — odwrotnie; obie zwracają `null`, gdy scena nie ma rozmiaru (ukryta, przed ułożeniem strony), dla wartości nieskończonych i po `destroy()`. `poke(x, y, mode = 'spring')` → boolean — szturchnięcie w punkcie w jednostkach rysunku: trafia, gdy punkt leży w sylwetce stworka w bieżącej, rysowanej pozie (zasięg tuszu w poprzek ciała, więc także wnętrze obrysu, oraz dorysowane oczy) z zapasem `poke.hitSlopPx` pikseli ekranu; trafione ciało odskakuje od palca i ściska się wokół miejsca dotknięcia (w poprzek odepchnięcia — palec za końcem ciała wpycha je w głąb) w limitach geometrii (`physics/poke.js`, parametry w grupie `poke`). Tryb (D-20): `'spring'` — stworek wraca w miejsce, w którym stał; `'push'` — sunie w stronę odepchnięcia i w nowym miejscu wraca do kształtu z rysunku, bez obrotu (`physics/anchor.js`: przesunięcie pozy spoczynkowej, grupa `anchor`); stworek zostaje w widocznej scenie — silnik przelicza jej granice na jednostki rysunku przy każdej zmianie rozmiaru, z zapasem od brzegu (galaretowate ciało może na ułamek sekundy wyjść za brzeg przy stuknięciu prosto w niego). Nieznany tryb to wpis do dziennika i `false`; zatrzymany i zniszczony stworek nie reaguje (`false`). Wersja 3 (E6-03) dodaje wejście trybów: `input(name, value)` → boolean — nowa wartość kanału o nazwie `[a-z][a-z0-9-]*`: zwykły obiekt z 1–8 polami liczbowymi (skończone liczby, nazwy pól jak identyfikatory) albo `null` — wejścia już nie ma. Kanał `'point'` to punkt wskazany kursorem lub palcem, `{ x, y }` w jednostkach rysunku (z `clientToDrawing`); idzie za nim podążanie (E6-03). Silnik tylko przechowuje wartość (także zatrzymany stworek), a czyta ją wybrany tryb (K-4); nowe wejście (np. takt muzyki E8-04) to nowa nazwa kanału, nie nowa metoda. Błędna nazwa lub wartość to wpis do dziennika i `false` (kanał bez zmian); po `destroy()` — `false`. Wersja 4 (E6-05) dodaje tryb do pokazania — panel hosta i stan u gościa (E6-06) pokazują tryb z silnika, a nie kliknięty: `behavior()` → nazwa wybranego zachowania (po wyborze trybu, który nie wszedł, i po błędzie trybu — `'idle'`; po `destroy()` — ostatnia); `subscribe(listener)` → wypisanie się; zdarzenie `{ type: 'behavior', name }` (zamrożone) przy każdej zmianie wybranego zachowania: po `setBehavior` od razu, przed powrotem z metody, a po powrocie do `idle` po błędzie trybu — po klatce, w której zaszedł, nie w środku kroku fizyki; nieudany wybór (nieznana nazwa, tryb, który nie wszedł) zmianą nie jest; błąd słuchacza to wpis w dzienniku, a po `destroy()` zdarzeń nie ma. `BEHAVIOR_NAMES` — eksport `creature.js`: zamrożona lista nazw z rejestru K-4 w jego kolejności (`idle` pierwszy), wspólna dla wszystkich stworków. Wersja 5 (E6-06, D-02) dodaje lustro u gościa. `skeleton()` → `{ spine, eyes }` — węzły spoczynkowe osi `[x0, y0, …]` od głowy i oczy wybrane z rysunku (`strokeIndex`, `s`, `d`, `radius`, `pupils`, `inner`, `pupilRadius`; pusta lista — oczy dorysowane): zwykły obiekt do JSON, stały przez życie stworka. `pose()` → `{ time, spine, girth, open, look, frame }` — poza z ostatniej narysowanej klatki (`pose.js`): `time` — chwila tej klatki w ms (zegar strony hosta; zatrzymany stworek oddaje wciąż tę samą), `spine` — węzły kręgosłupa (do 0,1), `girth` — grubość ciała w każdym węźle (1 — jak w rysunku, do 0,0001), `open` — otwarcie powiek 0…1, `look` — spojrzenie `[x, y]` w kole jednostkowym, `frame` — kadr `[x, y, szerokość, wysokość]`: widoczna scena w jednostkach rysunku; ok. 300 B w JSON. Po `destroy()` obie dają `null`. `createCreatureMirror(snapshot, { container, skeleton, config })` — eksport `creature.js`: lustro na migawce, z której host zrobił stworka; oś i oczy bierze ze szkieletu, bez własnej analizy rysunku (szkielet niespójny z migawką — TypeError), a rysuje tą samą skórą, oczami i rendererem co host — bez fizyki, zachowań i losowości; w scenę wpisuje kadr hosta zamiast kartki, do pierwszej pozy scena jest pusta. Uchwyt lustra: `push(pose)` → boolean — poza z sieci: błędna (`isPose`) to wpis do dziennika i `false`, nie nowsza niż ostatnia — `false`; pozy odtwarza bufor (`render/pose-buffer.js`, grupa `mirror`) o `delayMs` za najszybszą dostawą, z interpolacją; przy niedoborze lustro staje na najnowszej pozie i po dostawie rusza z tego miejsca (zegar dogania krokiem `clockSlew`), luka ponad `resyncMs` kończy się przejściem do bieżącej chwili, a zegar hosta cofnięty (nowa strona hosta) — buforem od nowa; `start()`, `stop()` — pętla odtwarzania (zatrzymane lustro zamiera na ostatniej klatce, a pozy dalej trafiają do bufora); `isRunning()`; `destroy()` — po nim metody są puste. Wersja 6 (E6-07, D-21) dodaje stery gościa. `poke(x, y, mode, { reach, seenAt })` — opcje stuknięcia z lustra: `reach` — zasięg trafienia w jednostkach rysunku zamiast `hitSlopPx` w skali sceny hosta; `seenAt` — chwila pozy (czas z `pose()`), w której wskazano punkt: punkt przesuwa się o drogę środka ciała od tamtej chwili (ślad ostatnich `poke.trailFrames` klatek, `body-trail.js`; chwila sprzed śladu — od najstarszej klatki), więc trafia w miejsce ciała, które gość dotknął w opóźnionym lustrze (pomiar E6-07: idący odkrywca, lustro 240–310 ms za hostem — bez wyrównania trafiło 60 z 66 stuknięć, z wyrównaniem 67 z 67); błędna opcja to wpis do dziennika i `false`. Lustro: `clientToDrawing`, `drawingToClient` — jak u stworka, przez pokazany kadr (do pierwszej pozy i po `destroy()` — `null`); `pokeTarget(clientX, clientY)` → `{ x, y, reach, seenAt }` albo `null` — stuknięcie gotowe dla `poke` hosta: `reach` to `hitSlopPx` w skali lustra, `seenAt` — czas hosta pokazanej pozy. Zdarzenia wskaźnika obsługuje strona, nie silnik. Przykład: `const creature = createCreature(drawing.snapshot(), { container }); creature.start(); const p = creature.clientToDrawing(event.clientX, event.clientY); if (p) creature.poke(p.x, p.y, 'push'); if (p) creature.input('point', p); … creature.destroy();`; u gościa: `const mirror = createCreatureMirror(drawing, { container, skeleton }); mirror.start(); mirror.push(pose); const t = mirror.pokeTarget(event.clientX, event.clientY);` — a u hosta z sieci `creature.poke(t.x, t.y, 'push', { reach: t.reach, seenAt: t.seenAt })`.
- **K-4 Interfejs zachowania — wersja 2, `src/creature/animation/behavior-manager.js`.** Zachowanie (tryb) to wymienny element: plik w `animation/behaviors/` i wpis w rejestrze `BEHAVIORS` (`behaviors/registry.js`) — silnik się nie zmienia. Definicja: `{ name, create(body, config) }`; `name` — identyfikator `[a-z][a-z0-9-]*` (jak rola w K-1), unikalny; tryb `'idle'` (spoczynek) jest wymagany — to tryb startowy i powrót po błędzie. `create` menedżer woła raz, przy tworzeniu stworka (błędna definicja to TypeError — błąd programisty; wyjątek w `create` trybu innego niż `idle` to wpis w dzienniku, a wybór tego trybu kończy się w `idle`), z kontekstem ciała i parametrami (`CREATURE_CONFIG`; tryb czyta własną grupę). Egzemplarz: `sway`, `breath` — siła falowania i oddechu spoczynkowego 0…1 (1 — pełna); `girth` — `Float64Array` długości `chain.count`, mnożnik grubości ciała w każdym węźle (1 — jak w rysunku; widełki squash & stretch), albo `null`; widełki 0,7–1,45 obowiązują całą grubość ciała — squash & stretch × oddech × mnożnik (wspólny limit, E6-04), a mnożnik ponad 1 zaostrza limit zgięcia odwrotnie do największej wartości wzdłuż ciała i poszerza ramkę tuszu kotwicy (stworek przy ścianie raz odsuwa się do środka); `enter()`; `update(dt, weight)` — krok przed każdym krokiem fizyki (`dt` w sekundach), tylko dla wybranego trybu; `weight` 0→1 to postęp przejścia, którym tryb skaluje swoje siły; `exit()`. Poziomy menedżer czyta po `enter` i po każdym `update` (NaN, `null` i brak — wartość domyślna 1, spoza widełek — przycięte). Kontekst `body` (zamrożony w głąb): `chain` — widok kręgosłupa: `count`, `positions` i `velocities`, bez pozy spoczynkowej (pisze ją tylko kotwica) i kroku fizyki; tryb dodaje do prędkości (`+= siła·dt/masa`) i nie przestawia położeń skokiem — przypisanie skasowałoby impuls szturchnięcia; `masses`, `axis` — kopie z opisu postaci (siły względne do masy i osi); `anchor` — ruchoma kotwica (D-20): `kick(vx, vy)` (także małe kopnięcia w każdym kroku — próg zatrzymania czeka), `offsetX()`, `offsetY()`, `velocityX()`, `velocityY()`, `moving()`, `limits` (`lowX`, `highX`, `lowY`, `highY` — zakres przesunięcia w widocznej scenie, tylko do odczytu); `time()` — zegar symulacji w sekundach; `random()` — źródło losowości (wstrzykiwane w testach); `lookAt(x, y)`, `lookAhead()` — wzrok; `input(name)` — ostatnia wartość kanału wejścia (zamrożona kopia) albo `null`, gdy wejścia nie ma (wersja 2, E6-03; wcześniej sam `pointer`). Kanały ustawia `creature.input` (K-3), menedżer nie zna ich znaczenia — kanał czyta tryb, który go rozumie, a nowy kanał nie zmienia K-4. Menedżer: `createBehaviorManager({ rig, eyes, description, behaviors, config, random, log })` → `{ step(dt), select(name), current(), takeChange(), input(name, value) }`; `step` — krok trybów, który `rig.update` woła przed każdym krokiem fizyki (`rig.update(ms, manager.step)`); `select` — `false` dla nieznanej nazwy (bez zmian), `true` dla znanej (ten sam tryb trwa dalej); przełączenie woła `exit` poprzedniego, zwalnia wzrok (`lookAhead`) i woła `enter` nowego; tryb, który nie wszedł, nie dostaje `exit`; `takeChange` (E6-05) — nazwa wybranego trybu, gdy różni się od oddanej poprzednio (także powrót do `idle` po błędzie), inaczej `null` — ogłasza ją `creature.js` (K-3 wersja 4). Przejście trwa `behaviors.blendS`: pokrętła rig-a (`rig.controls`: `sway`, `breath`, `girth` — pisze je tylko menedżer) płyną od migawki z chwili przełączenia do poziomów nowego trybu z wagą smoothstep, więc są ciągłe także przy szybkim przełączaniu (poziomy zmieniane w każdym kroku zamierają w migawce — puls grubości staje, ale poza nie skacze); w ustalonym spoczynku to dokładnie 1 i stworek porusza się co do bitu jak sam rig. Wyjątek w `enter`, `update` albo `exit` lub wartość nieskończona wpisana przez tryb do łańcucha to błąd trybu: łańcuch wraca do stanu sprzed wywołania, wpis trafia do dziennika (`behavior:<nazwa>`), a stworek wraca do `idle`. Priorytety to warstwy: odruchy ciała (szturchnięcie, mrugnięcie odruchowe, limity geometrii) > tryb > tło życia (falowanie, oddech, zerknięcia) — impuls szturchnięcia dochodzi ponad siły trybu, limity rig nakłada po każdym kroku, a tryb wycisza tło życia, jego `lookAt` zaś wygrywa z zerknięciami. Przykład: `{ name: 'nap', create: () => ({ sway: 0.2, breath: 1, girth: null, enter() {}, update(dt, weight) {}, exit() {} }) }` — drzemka z falowaniem wyciszonym do 20%; po wpisie w `BEHAVIORS` działa `creature.setBehavior('nap')`.

### 3.5 Środowisko, uruchamianie i testy

- Komputer: Windows 10, VS Code z rozszerzeniem Claude Code. Powłoka: Windows PowerShell 5.1 (bez `&&` — polecenia łączy się średnikiem); dostępny jest też Git Bash.
- Zainstalowane: Node.js v24.18.0 i Git 2.55 (stan na 2026-12-09).
- Uruchamianie aplikacji lokalnie: `node tools/dev-server.mjs` (port 8080, inny: `--port N`) — własny serwer na wbudowanych modułach Node, bez Live Server. Wypisuje adres dla komputera i adres `http://192.168.x.x:8080/` dla telefonu w tej samej sieci; nie serwuje plików z kropką (`.git`, `.claude`) i wyłącza pamięć podręczną. Telefon dosięgnie serwera tylko wtedy, gdy Zapora Windows przepuszcza Node w profilu sieci komputera. Serwer lokalny służy tylko do pracy w domowej sieci; znajomi łączą się przez internet z hostingu HTTPS (D-15, E3-07).
- Testy jednostkowe: `node --test` w folderze projektu (D-16) — uruchamia wszystkie pliki `tests/unit/*.test.js`; bez `package.json` i bez zależności.
- Wersje plików w adresach (§3.1): po każdej zmianie pliku w `src/`, `vendor/` albo `styles/` uruchom `node tools/stamp-assets.mjs` — wpisuje aktualną wersję wdrożenia do `index.html`; `--check` tylko sprawdza (kod 1 przy nieaktualnej). `node --test` nie przejdzie z nieaktualną wersją ani z odnośnikiem, któremu narzędzie jej nie wpisze, a scenariusz `sharing.json` sprawdza, że host i gość pobierają każdy moduł i styl z tą samą wersją i tylko raz.
- Test w przeglądarce: `node tools/browser-check.mjs` — Edge wbudowany w Windows, bez okna i bez instalacji. Sam startuje serwer na 127.0.0.1, otwiera start, hosta i gościa w rozmiarach telefonu (pion, poziom) i laptopa, zgłasza błędy konsoli, nieudane żądania, poziome przepełnienie i nachodzące na siebie elementy. Wynik: PASS, FAIL (kod 1) albo BLOCKED (kod 2); zrzuty w `.cache/browser-check/shots/`. `--url https://live-creature.github.io/` sprawdza wdrożenie, `--scenario plik.json` — własne kroki (format w nagłówku narzędzia), w tym przeciągnięcia prawdziwą myszą i dotykiem, sam ruch myszy (`"hover"`) oraz gest dwoma palcami (`"pinch"`; po nim Edge bez okna nie przekazuje dotyku stronom wczytanym później, więc takie kroki idą na koniec scenariusza); rysowanie: `--scenario tests/browser/drawing.json` (pełnego ekranu Edge bez okna zawsze odmawia, więc kroki E3-11 podstawiają przeglądarkę — prawdziwe przełączenie sprawdza telefon). Serwer sygnalizacji PeerJS jest w testach zablokowany, chyba że scenariusz ma `"signaling": true` — jak `tests/browser/joining.json` (host i goście w ramkach jednej karty, prawdziwy serwer; wynik zależy od internetu) , `tests/browser/sharing.json` (link, kopiowanie, QR) i `tests/browser/live-drawing.json` (gość w ramce rysuje prawdziwą myszą — `"frame"` w kroku; host ma ten sam rysunek po kreskach, cofnięciu, wyczyszczeniu, starciu gumką, zerwaniu połączenia (gość wraca sam) i odświeżeniu strony gościa, opóźnienie mierzone od puszczenia myszy) i `tests/browser/host-recovery.json` (host i gość w osobnych ramkach: odświeżenie hosta z tym samym kodem, utrata serwera sygnalizacji, zamknięcie pokoju „Wstecz” i zamknięciem karty hosta — ten krok czeka na koniec serii prób, ok. 50 s) i `tests/browser/mirror.json` (lustro stworka u gościa, E6-06: host i gość w osobnych ramkach; ruch lustra porównany z hostem klatka po klatce — opóźnienie, odchylenie środka tuszu, skoki poza klatkami mrugnięcia — w spoczynku, marszu, tańcu, po szturchnięciu i zmianie kadru; „Rysuj dalej”, OŻYW w trakcie kreski, szybkie przełączanie trybów i OŻYW, opóźnienia sieci z zatorami, zerwanie, odświeżenie gościa i hosta; ok. 1,5 min) i `tests/browser/steering.json` (stery dla gościa, E6-07: przed oddaniem sterów gość nie ma przycisków; po oddaniu jego przyciski, stuknięcia oraz palec i kursor na lustrze — prawdziwym wejściem — sterują stworkiem hosta, a panel i kursor hosta nie; punkt palca najwyżej co 66 ms, stery oddane przy kartce wracają gościa do lustra; odebranie sterów, zerwanie, odświeżenie gościa i nowy gość oddają stery hostowi i kasują punkt gościa (próba kontrolna na żywym punkcie); szybkie przełączanie sterów przy opóźnieniach sieci, układ w pionie i poziomie; ok. 75 s). Emulacja nie zastępuje telefonu: dotyk, gesty i sieć sprawdza użytkownik (§6.3).
- Testy ruchu stworka: `node tools/creature-stage-tests.mjs` (ok. 40 s) — parser i szkielet na realistycznych rysunkach, bez przeglądarki: wybór oczu i głowy, ruchy łagodne i gwałtowne, rozciąg tuszu, energia, gładkość pozy, wydajność przy limitach K-1, szturchnięcie (oba tryby, brzeg sceny) i zachowania (prawdziwy rejestr i tryby testowe: przełączanie w ruchu i szybkie, bez błędów trybów; odkrywca: minuta zwiedzania sceny i szturchnięcie w marszu; podążanie: minuta kursora po scenie, punkt za sceną i szturchnięcie w marszu; grubość trybu ×1,45: seria kopnięć i stuknięć w ścianę z progami ciała z rysunku; impreza: minuta tańca, takt i wzrok, szturchnięcie w tańcu, wyjście z tańca) oraz lustro u gościa (poza hosta przez JSON i sieć z rozrzutem, zatorami i luką do bufora i ciała lustra: wierność tuszu, płynność, opóźnienie, koszt przy limicie K-1). Wynik PASS albo FAIL (kod 1); progi z uzasadnieniem w nagłówku narzędzia. Uruchamiaj po zmianach w fizyce, deformacji, oczach, szturchnięciu, zachowaniach albo ich parametrach i na koniec etapu.
- Kontrola planu i briefingu: `node .claude/hooks/session-briefing.mjs --sprawdz`.

## 4. Standardy techniczne

### 4.1 Kod i moduły

- Jeden moduł — jedna odpowiedzialność, w granicach z §3.3. Publiczne API modułu jest małe i jawne.
- Bez efektów ubocznych przy imporcie: moduł nic nie robi, dopóki ktoś nie wywoła jego funkcji. Dostęp do DOM mają tylko `ui/`, `drawing/canvas.js`, `drawing/input.js`, `creature/creature.js` (wejście silnika: scena w kontenerze i atrament `--ink` — K-3), `creature/mirror.js` (lustro u gościa: to samo plus własna pętla klatek), renderer stworka oraz `app.js` jako punkt wejścia (adres strony, kontener aplikacji, globalne błędy).
- Logika bez DOM (model rysunku, protokół, parser, fizyka) ma testy jednostkowe w `tests/unit/`.
- Konfiguracja w jednym miejscu: aplikacja w `config/app-config.js`, stworek w `creature/creature-config.js`. Żadnych liczb „z powietrza” rozsianych po kodzie.
- Komentarze po polsku wyjaśniają powód decyzji i nieoczywiste algorytmy; nie powtarzają kodu. Identyfikatory i nazwy plików po angielsku.
- Błędy trafiają do `utils/logger.js` i nie zalewają konsoli.

### 4.2 Rysowanie i urządzenia mobilne

- Pointer Events zamiast osobnych, rozjeżdżających się ścieżek dla myszy i dotyku.
- `touch-action: none` na obszarze rysowania. Poza tym widok gościa ma `touch-action: pan-x pan-y` na całej stronie, czyli bez powiększania palcami (decyzja użytkownika po teście na telefonie, E3-09). Pozostałe strony zachowują zwykłe gesty.
- Położenie wskaźnika przeliczaj z pikseli CSS na układ logiczny rysunku (K-1); rozdzielczość płótna skaluj przez `devicePixelRatio`.
- `setPointerCapture`, żeby kreska nie urywała się po wyjechaniu poza kartkę.
- Odświeżanie przeciągnięciem w dół i zaznaczanie tekstu blokuj tam, gdzie przeglądarka na to pozwala — i sprawdź to na telefonie, bo sam CSS nie działa wszędzie tak samo.
- Płynność i opóźnienie oceniaj na prawdziwym telefonie (D-08), nie w emulatorze.

### 4.3 Komunikacja

- Format wiadomości (K-2) jest niezależny od PeerJS; reszta aplikacji używa tylko `network/network.js`.
- Każda wiadomość ma typ i wersję protokołu. Osobne grupy: inicjujące, dane rysowania, polecenia hosta, statusy.
- Punkty wysyłaj paczkami zamiast pojedynczo, ale nie kosztem widocznego opóźnienia rysunku u hosta.
- Obsłuż przepełnienie bufora i przeciążenie (kontrola przepływu w `transport-queue.js`).
- Po połączeniu i ponownym połączeniu gość wysyła pełną migawkę rysunku — host nigdy nie zgaduje brakujących kresek.
- Stan połączenia pokazywany użytkownikowi musi być prawdziwy: wykrywaj zerwanie, nie zakładaj, że połączenie trwa.
- Błąd połączenia rejestruj raz i czytelnie; komunikat mówi użytkownikowi, co może zrobić. Szczegóły (przyczyny z PeerJS, cisza pulsu, utrata serwera) idą do `logger.info` — konsola pokazuje je w trybie diagnostycznym: `debug` w adresie (np. `?room=K7QM&debug`), zapamiętany w karcie.
- Przekaźnika TURN nie ma: płatny wyklucza D-07, a darmowe wymagają konta (E3-08 i E7-01 w §3.1). Decyzja użytkownika 2026-12-11: bez przekaźnika — sieć, która nie przepuści połączenia bezpośredniego, kończy się komunikatem (§1.2, §7.2).

### 4.4 Pętla animacji i fizyka

- Jedna pętla `requestAnimationFrame` na scenę; żadnych konkurujących pętli dla tego samego stworka.
- Fizyka liczona stałym krokiem, niezależnie od częstotliwości klatek; renderowanie raz na klatkę.
- Ogranicz skok czasu po powrocie z nieaktywnej karty, żeby symulacja nie eksplodowała.
- Animację da się zatrzymać, wznowić i zniszczyć bez pozostawionych nasłuchiwaczy i pętli.
- W pętli nie twórz nowych obiektów i tablic w każdej klatce.
- Zmiana algorytmu fizyki ma test stabilności (energia nie rośnie, brak drgań w spoczynku) i porównanie przed/po opisane w commicie.

### 4.5 Konfiguracja fizyki

Wszystkie parametry są w `creature-config.js`, pogrupowane: bezwładność i tłumienie · sztywność sprężyn · prędkość i częstotliwość falowania · amplituda ruchu · oddychanie · mruganie (częstotliwość, czas) · oczy (rozmiar, odstęp, zachowanie) · squash & stretch · limity stabilności. Wartości początkowe wynikają z testów; przykładowe liczby nie są prawami fizyki.

## 5. Etapy i zadania

Jeden etap to jedno okno rozmowy. Etapy idą po kolei; następny zaczyna się, gdy poprzedni spełnia warunek „Gotowe, gdy”. Zadania etapu wykonuje się po kolei w tym samym oknie.

Oznaczenia: `[ ]` do zrobienia, `[x]` zrobione i sprawdzone. Gdy kod jest gotowy, a brakuje tylko testu ręcznego użytkownika, zostaw `[ ]` z dopiskiem *(czeka na test)* i wpisz to do „Czeka na użytkownika”.

Każdy etap ma dwa wiersze sterujące. **Model i moc** to zalecenie w postaci `model · moc` (D-19): opus buduje, fable wchodzi tam, gdzie trzeba wymyślić podejście; moc `high` przy znanych wzorcach, `xhigh` tam, gdzie błąd jest drogi w skutkach, `max` tylko na wyraźne życzenie. Gdy wynik zadania jest niewystarczający, podnieś moc o jeden stopień i powtórz zadanie, zamiast zaczynać od najwyższej. Model ustawia się poleceniem `/model`, moc poleceniem `/effort`. **Czytaj** wskazuje sekcje do przeczytania przed pracą.

### Etap 0 — Fundament projektu

**Cel:** repozytorium pod kontrolą wersji oraz sprawdzony sposób uruchamiania i testowania, zanim powstanie kod aplikacji. Rozpoznanie jest zakończone: wcześniejszego kodu nie ma (D-04).

**Model i moc:** opus · high — rutynowa konfiguracja; wyższa moc niczego tu nie poprawi.

**Czytaj:** §3.5, §8.

**Zadania**

- [x] **E0-01 Repozytorium** — `git init`, `.gitignore`, pierwszy commit z planem, `CLAUDE.md` i `.claude/` (za zgodą użytkownika). Na początku potwierdź użytkownikowi, że w rozmowie jest briefing z hooka — to test mechanizmu sesji. *Gotowe, gdy:* `git status` jest czyste, a w historii jest jeden commit.
- [x] **E0-02 Uruchamianie i testy** — ustal z użytkownikiem serwer lokalny: Live Server, jeśli już go ma; w przeciwnym razie własny mini-serwer na wbudowanych modułach Node w `tools/dev-server.mjs`. Serwer ma być dostępny także z telefonu w tej samej sieci Wi-Fi. Potwierdź D-16. *Gotowe, gdy:* polecenia są sprawdzone i zapisane w §3.5.

**Gotowe, gdy:** oba zadania są odhaczone.

### Etap 1 — Szkielet aplikacji i interfejs

**Cel:** aplikacja startuje, ma widok hosta i gościa, poprawne płótno i widoczne stany — jeszcze bez rysowania i bez sieci.

**Model i moc:** opus · high — budowa interfejsu według znanych wzorców.

**Czytaj:** §1.2, §3.2, §3.3, §4.1.

**Zadania**

- [x] **E1-01 Punkt wejścia** — `index.html`, `src/app.js`, `styles/base.css`. Strona jako moduł ES, tryb ciemny, układ mobile-first. *Gotowe, gdy:* startuje z serwera lokalnego bez błędów w konsoli.
- [x] **E1-02 Wybór roli** — `src/app.js`, `src/ui/`. Adres z `?room=KOD` otwiera widok gościa; bez parametru jest ekran startowy: „Utwórz pokój” albo wpisanie kodu. *Gotowe, gdy:* oba wejścia prowadzą do właściwego, na razie pustego widoku.
- [x] **E1-03 Widok hosta** — `src/ui/host-ui.js`, `styles/host.css`. Scena na całe okno, panel pokoju (miejsce na kod, link i QR), nieaktywny przycisk OŻYW.
- [x] **E1-04 Widok gościa** — `src/ui/guest-ui.js`, `styles/guest.css`. Kartka do rysowania i pasek statusu; nic nie wychodzi poza ekran telefonu.
- [x] **E1-05 Płótno** — `src/drawing/canvas.js`. Skalowanie do `devicePixelRatio`; zmiana rozmiaru okna i orientacji nie niszczy treści.
- [x] **E1-06 Stany** — `src/ui/status-ui.js`. Widoczne stany: start, oczekiwanie, łączenie, połączono, błąd — na razie przełączane atrapą.

**Testy etapu:** start z serwera lokalnego; brak błędów w konsoli; interfejs mieści się na telefonie i na desktopie; płótno poprawnie reaguje na zmianę rozmiaru okna.

**Gotowe, gdy:** testy etapu mają wynik PASS na komputerze i na telefonie z Androidem.

### Etap 2 — Rysowanie lokalne

**Cel:** płynne rysowanie palcem, myszą i piórem; rysunek jest poprawnym modelem danych, gotowym do wysłania i ożywienia.

**Model i moc:** opus · xhigh — wejście dotykowe ma pułapki, a kontrakt K-1 zostaje na cały projekt.

**Czytaj:** §4.1, §4.2, §3.4 (K-1), D-03, D-14.

**Zadania**

- [x] **E2-01 Model rysunku** — `src/drawing/strokes.js`, `tests/unit/strokes.test.js`. Kreski w logicznym układzie współrzędnych (D-14), opcjonalne pole `role` (D-03), bez zależności od DOM. Ustal proporcje kartki (`APP_CONFIG.sheet`: dopasowane do ekranu gościa, D-14). Model tworzy `app.js` i przekazuje widokowi gościa — w E3 czyta go też sieć. *Gotowe, gdy:* kontrakt K-1 jest zapisany w §3.4, a testy mają wynik PASS.
- [x] **E2-02 Wejście wskaźnika** — `src/drawing/input.js`. Pointer Events: początek, ruch, koniec i anulowanie kreski; `setPointerCapture`; wiele kolejnych kresek.
- [x] **E2-03 Blokada gestów** — style i `input.js`. `touch-action: none` tylko na kartce; brak zaznaczania tekstu, przewijania i odświeżania przeciągnięciem w dół — sprawdzone na telefonie, bez zakładania, że sam CSS wystarczy.
- [x] **E2-04 Wygładzanie** — `src/drawing/smoothing.js` i test jednostkowy. Interpolacja i próbkowanie punktów bez odczuwalnego opóźnienia.
- [x] **E2-05 Cofnij i wyczyść** — przyciski gościa (decyzja użytkownika 2026-12-09): „Cofnij” usuwa ostatnią kreskę (kolejne naciśnięcia — kolejne kreski), „Wyczyść” czyści kartkę i model dopiero po potwierdzeniu w oknie dialogowym (`src/ui/confirm-dialog.js`).

**Testy etapu:** palec i mysz; ruchy szybkie i wolne; wiele kresek; zmiana orientacji; brak przewijania podczas rysowania; końcówka kreski nie ginie po wyjechaniu poza kartkę.

**Gotowe, gdy:** testy etapu mają wynik PASS na telefonie z Androidem i na komputerze.

### Etap 3 — Połączenie host–gość

**Cel:** host stabilnie widzi rysowanie gościa na żywo, a stan połączenia po obu stronach jest prawdziwy i czytelny.

**Model i moc:** opus · xhigh — protokół, ponowne połączenia i przypadki brzegowe sieci; błąd wychodzi tu dopiero na prawdziwych urządzeniach.

**Czytaj:** §1.2, §4.3, §3.4 (K-1, K-2), D-01, D-07, D-11, D-15.

**Zadania**

- [x] **E3-01 Kod pokoju** — `src/network/room-code.js`. Czteroznakowy kod bez mylących znaków; działa też wklejony cały link.
- [x] **E3-02 Protokół** — `src/network/protocol.js`, kontrakt K-2 (§3.4): typ, wersja, `guestId`, pełna migawka rysunku przy każdym połączeniu.
- [x] **E3-03 PeerJS** — `src/network/peer-manager.js`, `src/network/network.js`; źródło biblioteki i sygnalizacja w §3.1. Reszta aplikacji zna tylko API `network.js`; biblioteka ładowana przez `import()` przy tworzeniu pokoju lub dołączaniu (błąd → stan `error`).
- [x] **E3-04 Dołączanie** — `?room=KOD`, walidacja i statusy; błędny kod, zajęty pokój i sieć bez P2P opisane w tabeli §1.2.
- [x] **E3-05 Udostępnianie pokoju** — `src/ui/room-ui.js`. Link, kopiowanie i QR; biblioteka QR przypięta, źródło jak w E3-03.
- [x] **E3-06 Rysunek na żywo** — `src/network/transport-queue.js`. Paczki punktów, kontrola częstotliwości, reakcja na przepełnienie bufora; host rysuje kreski gościa bez widocznego opóźnienia.
- [x] **E3-09 Grubość pióra** — `src/drawing/input.js`, `src/ui/guest-ui.js`, K-1, K-2 (decyzja użytkownika po teście E3-06). Trzy pióra (K-1): grubość względem kartki, zapisana w kresce, więc host widzi ją jak gość. Gość bez powiększania palcami (§4.2). *Gotowe, gdy:* PASS i potwierdzenie użytkownika na telefonie i komputerze.
- [x] **E3-10 Gumka** — `src/drawing/`, `src/ui/guest-ui.js`, K-1 (decyzja użytkownika po teście E3-09). Ściera fragmenty kresek pod palcem (myszą i rysikiem dwa razy mniejsza); „Cofnij” cofa też starcie. Protokół bez zmian. *Gotowe, gdy:* PASS i potwierdzenie użytkownika na telefonie i komputerze.
- [x] **E3-11 Pełny ekran** — `src/ui/guest-ui.js` (decyzja użytkownika po teście E3-10). Przycisk obok kodu pokoju włącza i wyłącza pełny ekran (bez paska adresu); bez wsparcia przeglądarki (iPhone) jest ukryty. *Gotowe, gdy:* PASS i potwierdzenie użytkownika na telefonie.
- [x] **E3-07 Odporność i wdrożenie testowe** — timeouty, rozłączenie, ponowne połączenie, odświeżenie strony, zamknięcie pokoju (uzupełnij tabelę w §1.2). Wdrożenie testowe na darmowy hosting z HTTPS: usługę wybiera użytkownik i sam je wykonuje albo wyraźnie zleca (D-15).
- [x] **E3-08 Testy sieciowe** — policz, w ilu sieciach P2P zawodzi, i zrewiduj D-11 przy warunku D-07; wynik trafia do podsumowania etapu.

**Testy etapu:** dwie karty na jednym komputerze; telefon i komputer w jednej sieci; telefon przez sieć komórkową; błędny kod; zamknięcie karty; utrata sieci; ponowne wejście.

**Gotowe, gdy:** testy etapu mają wynik PASS albo ograniczenie sieci jest opisane w §7.2. Etap 4 zaczyna się dopiero, gdy użytkownik potwierdzi, że ten przepływ jest stabilny.

### Etap 4 — Pierwsze ożywienie stworka

**Cel:** po kliknięciu OŻYW rysunek staje się stabilnie animowaną postacią na ekranie hosta.

**Model i moc:** fable · high — kreatywne podejście: jak z dowolnych kresek zrobić żywą postać i jaką architekturę dać silnikowi.

**Czytaj:** §1.3, §4.4, §4.5, §3.4 (K-1, K-3), D-02, D-03, D-13.

**Zadania**

- [x] **E4-01 API silnika i piaskownica** — `src/creature/creature.js`, `src/creature/creature-config.js`, `dev/sandbox.html`. Publiczne API silnika oraz strona do prób bez sieci: rysujesz myszą, klikasz OŻYW. Silnik dostaje migawkę K-1 (`drawing.snapshot()`), nie żywy model: u hosta gość dalej rysuje i ściera, a tablice modelu zmieniają się w miejscu. *Gotowe, gdy:* kontrakt K-3 jest zapisany w §3.4.
- [x] **E4-02 Parser rysunku** — `src/creature/creature-parser.js`, `tests/unit/creature-parser.test.js`. Wiele niezależnych kresek zamienia na opis postaci: oś ciała, przypisanie kresek, kandydaci na oczy. Bez założenia, że stworek to jedna kreska, ani że kolejność lub liczba kresek coś znaczą: gumka tnie kreski na kawałki (także kropki), a cofnięcie starcia zmienia kolejność.
- [x] **E4-03 Pętla i pierwszy szkielet** — `src/creature/rig.js`, `src/creature/physics/springs.js`. Jedna pętla `requestAnimationFrame`, stały krok fizyki, limit skoku czasu; kręgosłup jako elastyczny łańcuch z przypiętymi punktami rysunku (D-13).
- [x] **E4-04 Renderer** — `src/creature/render/creature-renderer.js`. Rysowanie zdeformowanych kresek na scenie hosta.
- [x] **E4-05 Oczy i ruch spoczynkowy** — `src/creature/animation/blinking.js`. Oczy dodawane, gdy rysunek ich nie zawiera; mruganie; lekki ruch w spoczynku.
- [x] **E4-06 OŻYW u hosta** — podłączenie silnika do widoku hosta: start, zatrzymanie, ponowne ożywienie, odporność na szybkie klikanie. Rozstrzygnij, gdzie stworek stoi: scena hosta leży dziś pod nieprzezroczystą kartką gościa — w ramce kartki albo z kartką chowaną po OŻYW.

**Testy etapu:** rysunek krótki i długi; wiele oddzielnych kresek; bardzo mały i bardzo duży; bez oczu; szybkie klikanie OŻYW; ponowne ożywienie; zatrzymanie i wznowienie; 10 minut animacji bez rozjechania się kształtu.

**Gotowe, gdy:** testy etapu mają wynik PASS, a parametry fizyki są wyłącznie w `creature-config.js`.

### Etap 5 — Jakość fizyki i deformacji

**Cel:** ruch sprawia wrażenie żywego organizmu — bezwładność, sprężystość, oddychanie — bez drgań i bez eksplozji energii.

**Model i moc:** fable · high — kreatywne podejście: algorytmy deformacji, stabilność fizyki i wrażenie żywego ruchu.

**Czytaj:** §1.3, §4.4, §4.5, §3.4 (K-3), D-12, D-13.

**Zadania**

- [x] **E5-01 Analiza pierwszej wersji** — bez kodu produkcyjnego. Oceń ograniczenia oraz spline, fizykę łańcucha i FABRIK na prawdziwych rysunkach; zrewiduj D-12 i D-13 i popraw listę zadań tego etapu.
- [x] **E5-02 Gładka deformacja** — `rig.js`. Ciągła ramka wzdłuż wygładzonego kręgosłupa (interpolacja kierunków segmentów) zamiast skoku pozy na granicach segmentów: dziś punkt odsunięty o d skacze przy węźle o 2·|d|·sin(Δθ/2) — zmierzone w E5-01 do 10% długości osi przy zgięciu 120°, z fałdowaniem tuszu po wewnętrznej stronie łuku. Porównanie przed/po (zasada 8).
- [x] **E5-03 Sprężyny i bezwładność** — `physics/springs.js`. Masa węzła z lokalnej gęstości tuszu (ciężki tułów, lekki ogon) i dynamika spoczynku zależna od proporcji rysunku — dziś każdy stworek faluje identycznie, bo parametry nie zależą od kształtu; tłumienie i naturalne opóźnienie ruchu zostają.
- [x] **E5-04 Stabilizacja** — `physics/constraints.js` i testy jednostkowe. Twardy limit rozciągu segmentów po całkowaniu projekcją w stylu FABRIK — przebiegi przód–tył po łańcuchu z pasmem tolerancji (np. ±15%), żeby zostawić naturalny squash (w E5-01 rozciąg przejściowo 32–127%, na malutkim rysunku 622%); limit prędkości względem długości osi zamiast absolutnego `maxSpeed` (ten sam impuls niszczy geometrię małego stworka); ochrona przed oscylacją.
- [x] **E5-05 Squash & stretch** — `animation/squash-stretch.js`. Reakcja na gwałtowne ruchy.
- [x] **E5-06 Oddychanie** — `animation/breathing.js`. Organiczny ruch w spoczynku.
- [x] **E5-07 Oczy** — lepsze mruganie i podążanie wzrokiem. Z audytu E4: głowę osi wskazuje średnia kandydatów na oczy (plamka przy ogonie może ją przeciągnąć), powieka ściska oko zawsze w pionie świata (przy ukośnej osi mruga pod złym kątem), a dorysowane oczy są w kolorze kresek (na tuszu ciała zlewają się z nim) — popraw tutaj. Z analizy E5-01: u stworka z osią poziomą (widok z boku) oba narysowane oczy leżą po tej samej stronie osi, więc reguła przeciwnych stron je odrzuca i stworek dostaje sztuczne zamiast swoich; na gęstych bazgrołach kandydatów są dziesiątki (38 na 60 kresek) i losowa para zaczyna mrugać.

**Testy etapu:** ruchy gwałtowne i łagodne; długie kończyny; rysunki rzadkie i gęste; dużo niezależnych kresek; brak eksplozji energii; brak drgań w spoczynku; kształt zachowany przy skręcaniu.

**Gotowe, gdy:** testy etapu mają wynik PASS.

### Etap 6 — Zachowania sterowane przez hosta

**Cel:** host przełącza zachowania stworka przyciskami, a nowy tryb dodaje się bez przepisywania silnika.

**Model i moc:** opus · high — budowa na gotowym silniku według kontraktu K-4.

**Czytaj:** §3.4 (K-2, K-3, K-4), §4.3, D-02, D-06.

**Zadania**

- [x] **E6-00 Szturchnięcie** — impuls w punkcie sceny w trybie sprężystym i przesuwającym (D-20; ruchoma kotwica to jedyny moduł piszący `chain.restPose`).
- [x] **E6-01 System zachowań** — `src/creature/animation/behavior-manager.js`: wspólny interfejs, przełączanie, priorytety; falowanie, oddech, grubość ciała i wzrok to pokrętła trybów.
- [x] **E6-02 Odkrywca** — autonomiczne zwiedzanie sceny ruchomą kotwicą z E6-00 (D-20) w jej granicach; przy brzegu ciało nie potrzebuje ściany (§7.2).
- [x] **E6-03 Podążanie** — stworek idzie za punktem z wejścia `creature.input('point', …)` (K-3 wersja 3) chodem wspólnym z odkrywcą (`walk.js`), wzrokiem na punkcie; kursor i palec w piaskownicy.
- [x] **E6-04 Impreza** — taniec w miejscu w stałym takcie (`behaviors/party.js`): przysiad z akcentem na raz, wychylenie na przemian ze wzrokiem, puls grubości; kotwicy nie rusza. Wspólny limit grubości (K-4), mnożnik 1,45 zmierzony w testach etapu.
- [x] **E6-05 Panel hosta** — przyciski trybów w `host-ui.js` (D-06) z listy silnika; wciśnięty jest tryb ze zdarzenia silnika (K-3 wersja 4), a `app.js` przenosi go na każdego stworka z OŻYW. Panel stoi pod panelem pokoju, poza paskiem OŻYW — także na telefonie w poziomie. Kursor i palec hosta nad polem stworka → `creature.input('point', …)`.
- [x] **E6-06 Stan i lustro stworka u gościa** — D-02: silnik hosta oddaje pozę (K-3), a egzemplarz u gościa rysuje ją na szkielecie i w kadrze hosta. K-2: `creature` (H) — ożywiony, numer, tryb, migawka, szkielet — po OŻYW, zmianie trybu i każdym powitaniu (sesja hosta zgłasza też ponowne przyjęcie tego samego gościa); `pose` (H) z kadrem kilkanaście razy na sekundę, u gościa przez bufor. Gość: stworek w miejscu kartki (migawka niepusta), „Rysuj dalej” wraca do rysunku, kolejne OŻYW po skończonej kresce; zerwanie — lustro zamiera, po powitaniu stan od nowa, bez stworka u hosta — kartka.
- [x] **E6-07 Stery dla gościa** — D-21: przełącznik u hosta, domyślnie steruje host. Po oddaniu sterów gość widzi przyciski trybów i szturchnięcia, a jego stuknięcia i palec idą do hosta (K-2, jednostki rysunku); panel i kursor hosta wtedy nie sterują. Odebranie sterów, rozłączenie, nowy gość: sterowanie znika u gościa, jego punkt przepada.

**Testy etapu:** przełączanie trybów w trakcie ruchu; szybkie wielokrotne przełączanie; opóźnienia sieci; utrata połączenia; zgodność stanu pokazywanego gościowi ze stanem hosta; ręcznie: host i gość na dwóch telefonach w jednym Wi-Fi (P12).

**Gotowe, gdy:** testy etapu mają wynik PASS.

### Etap 7 — Hosting i testy w sieciach

**Cel:** aplikacja działa z docelowego darmowego hostingu przez HTTPS, a połączenie bezpośrednie host–gość jest sprawdzone w prawdziwych sieciach; sieć, która go nie przepuści, kończy się czytelnym komunikatem (bez przekaźnika — E7-01).

**Model i moc:** opus · high — sieć i wdrożenie: rozpoznanie darmowych usług, wybór z użytkownikiem, testy na prawdziwych urządzeniach.

**Czytaj:** §3.1, §6.2, §6.3, §7.2, D-07, D-11, D-15.

**Zadania**

- [x] **E7-00 Logika stworka w sesji bez DOM** — z audytu E6, decyzja użytkownika 2026-12-11: reguły sesji stworka z `app.js` (co i kiedy wysyłać: `creature`, `pose`, `control`; polecenia gościa ze sterami; pompa punktu gościa; stery przy zerwaniu i powitaniu) do modułu bez DOM z wstrzykniętym zegarem i testami `node --test` na atrapie sieci; `app.js` tylko łączy widok i pętlę klatek. Przed E7-01, bo przekaźnik zmieni drogę tych wiadomości. Zachowanie bez zmian — siatką `mirror.json` i `steering.json`; wycofanie: jeden commit.
- [x] **E7-01 Przekaźnik — rozpoznanie i decyzja** — rozpoznanie 2026-12-11 (ruch stworka przez przekaźnik ok. 26–38 MB/h, zmierzony koderem K-2): każda darmowa droga wymaga konta — Cloudflare TURN (1000 GB/mies., hasła krótkotrwałe z własnej funkcji serwerowej, logowanie kontem GitHub), ExpressTURN (1000 GB/mies., tylko port 3478, hasło jawne w kodzie strony), Metered Open Relay (20 GB/mies., klucz jawny), przekaźnik WebSocket na Cloudflare Durable Objects (ok. 17–28 h/dobę, serwer widzi rysunek); własny coturn na Oracle Always Free wymaga karty. Decyzja użytkownika 2026-12-11: bez przekaźnika — HTTPS z GitHub Pages i połączenie bezpośrednie (D-07); przy powrocie do przekaźnika pierwszy kandydat to Cloudflare TURN.
- [x] **E7-02 Hosting docelowy** — darmowy hosting z HTTPS (D-07, D-15): GitHub Pages zostaje (E7-01: bez przekaźnika, więc bez funkcji serwerowych). Polityka cache: moduły i style z jedną wersją wdrożenia w adresie (§3.1, `tools/stamp-assets.mjs`). Adres bez nazwy konta: repozytorium w organizacji `live-creature` (decyzja użytkownika 2026-12-11). Gotowe, gdy wdrożona strona przechodzi `browser-check --url` i pobiera pliki z wersją.
- [x] **E7-03 Testy w sieciach** — P3–P5, P12 i P13 z §6.2 na prawdziwych urządzeniach (wykonuje użytkownik, §6.3). Na telefonach sprawdź też płynność lustra i trafianie stuknięć gościa (audyt E6). Wynik użytkownika 2026-12-11: P4 i P5 PASS — komputer i telefon na danych komórkowych w dwóch różnych sieciach, host raz na komputerze, raz na telefonie; lustro płynne, stuknięcia trafiają. P3 tylko z E4–E5 (to samo Wi-Fi, serwer lokalny). P12 i P13 NOT RUN — decyzja użytkownika: do E9-04.

**Testy etapu:** testy jednostkowe i scenariusze sieciowe w przeglądarce bez regresji; P3–P5, P12 i P13 na prawdziwych urządzeniach.

**Gotowe, gdy:** aplikacja działa z docelowego hostingu przez HTTPS, a P3–P5, P12 i P13 mają wynik z prawdziwych urządzeń (sieć, która nie przepuści połączenia bezpośredniego, to znane ograniczenie z §7.2, nie błąd).

### Etap 8 — Dźwięk i muzyka

**Cel:** dźwięk ożywienia i podstawowa kontrola głośności; muzyka i taniec jako osobny, najpierw zaprojektowany podetap.

**Model i moc:** opus · high — Web Audio to znany wzorzec, a muzyka na razie tylko się projektuje.

**Czytaj:** §3.3, D-07, D-17.

**Zadania**

- [ ] **E8-01 Menedżer dźwięku** — `src/audio/audio-manager.js`. Web Audio API; `AudioContext` uruchamiany dopiero po interakcji użytkownika; głośność i wyciszenie. Na starcie potwierdź D-17. Worklety, workery i pliki dźwięku omijają mapę importów (§3.1): wersję wdrożenia dopisz im z `new URL(import.meta.url).search` albo syntezuj na wbudowanych węzłach (audyt E7).
- [ ] **E8-02 Dźwięk ożywienia** — krótki efekt, najlepiej syntezowany, bez plików do pobrania; odporny na wielokrotne wyzwolenie.
- [ ] **E8-03 Kontrolki** — głośność i wyciszenie w panelu hosta. Na telefonie w poziomie panel nie ma już zapasu wysokości (E6-07) — zwarta kontrolka (np. ikona wyciszenia przy stanie połączenia), układ sprawdzony scenariuszem `animate.json`.
- [ ] **E8-04 Muzyka i taniec — projekt** — bez kodu: skąd muzyka (zgodnie z D-07), jak taniec synchronizuje się ze schematem i z czasem, co przy opóźnieniach. Z audytu E5: zegar symulacji (`rig.time()`) staje przy zatrzymaniu i gubi czas przy długich klatkach — fazę taktu bierz z zegara audio jako wejście zachowania. Z audytu E7: stworka hosta zna tylko sesja stworka (`network/creature-session.js`) — takt podawaj przez jej nową metodę wejścia, która pamięta kanał i ponawia go na każdym nowym stworku z OŻYW, jak tryb. Rozbij na zadania i dopisz je tutaj.

**Testy etapu:** pierwszy dźwięk po interakcji; wyciszenie; brak dźwięku; wielokrotne wyzwolenie efektu; różnice między urządzeniami.

**Gotowe, gdy:** testy etapu mają wynik PASS, a podetap muzyki jest rozpisany na zadania albo świadomie odłożony.

### Etap 9 — Optymalizacja i publikacja

**Cel:** aplikacja publicznie dostępna przez HTTPS, sprawdzona na realnych urządzeniach, z opisanymi ograniczeniami.

**Model i moc:** opus · high — pomiary wskazują, co poprawić; sama publikacja jest prosta.

**Czytaj:** §6.2, §6.3, §7.2, D-07, D-08, D-15.

**Zadania**

- [ ] **E9-01 Pomiary** — `src/utils/performance.js`. Czas klatki oraz liczba i rozmiar wiadomości. Zmierz też gumkę: każdy jej ruch, który tnie kreskę, wysyła `stroke-remove` i wszystkie punkty kawałków (szacunek: 100–200 KB/s przy długiej kresce). Zmierz też start strony po wygaśnięciu pamięci (10 min, §3.1) na danych komórkowych — moduły sprawdzane piętro po piętrze mogą go wydłużyć; wtedy `stamp-assets` dopisze `<link rel="modulepreload">` z wersją (audyt E7).
- [ ] **E9-02 Pętla animacji** — usuń zbędne alokacje wskazane przez pomiary.
- [ ] **E9-03 Urządzenia** — słabszy telefon, obie orientacje, różne rozmiary ekranu.
- [ ] **E9-04 Testy przed publikacją** — pełna lista z §6.2, z różnych lokalizacji i sieci; w tym P12 i P13 (dwa telefony — nie zrobione w E6–E7) i P3 przez HTTPS.
- [ ] **E9-05 Instrukcja** — `README.md`: krótko dla hosta i gościa, ze znanymi ograniczeniami.

**Gotowe, gdy:** aplikacja działa przez HTTPS, a podstawowy scenariusz przechodzi na realnych urządzeniach w różnych sieciach, z udokumentowanymi ograniczeniami.

## 6. Testy

Plan nie prowadzi dziennika testów. Wynik testów etapu trafia jednym zdaniem do podsumowania etapu w §7.1, a nierozwiązany błąd — do §7.2.

### 6.1 Test podstawowy po każdej zmianie

Uruchamiaj punkty dostępne na danym etapie. Testy jednostkowe (`node --test`) uruchamiaj w całości po każdej zmianie logiki. T1–T2 na komputerze i w emulacji telefonu sprawdza `node tools/browser-check.mjs` (§3.5) — to nie zastępuje prawdziwego telefonu.

| Nr | Sprawdzenie | Od etapu |
|---|---|---|
| T1 | Aplikacja startuje bez błędów składni i importów | 1 |
| T2 | W konsoli nie ma nowych błędów | 1 |
| T3 | Gość rysuje palcem lub myszą | 2 |
| T4 | Strona nie przewija się podczas rysowania | 2 |
| T5 | Host tworzy pokój | 3 |
| T6 | Gość dołącza poprawnym linkiem | 3 |
| T7 | Host widzi prawdziwy stan połączenia | 3 |
| T8 | Host widzi rysunek na żywo | 3 |
| T9 | OŻYW uruchamia animację | 4 |
| T10 | Dotychczasowe zachowania stworka nadal działają | 6 |

### 6.2 Testy przed publikacją

| Nr | Test |
|---|---|
| P1 | Telefon z Androidem (Chrome) jako gość |
| P2 | Komputer jako host |
| P3 | Obie strony w jednej sieci Wi-Fi |
| P4 | Gość przez sieć komórkową |
| P5 | Host i gość w dwóch różnych sieciach |
| P6 | Odświeżenie strony gościa i hosta |
| P7 | Rozłączenie i ponowne połączenie |
| P8 | Błędny kod pokoju |
| P9 | Długie rysowanie, wiele kresek |
| P10 | Długa sesja animacji |
| P11 | Brak dźwięku i wyciszenie (od etapu 8) |
| P12 | Dwa telefony: host i gość w jednej sieci Wi-Fi |
| P13 | Dwa telefony na danych komórkowych (bez przekaźnika — wynik zależy od operatorów) |

iOS/Safari: NOT RUN — brak urządzenia (D-08).

### 6.3 Urządzenia i sieci testowe

- Host: komputer z Windows 10, Chrome lub Edge; w P12–P13 drugi telefon z Androidem.
- Gość: telefon z Androidem, Chrome.
- Sieci: domowe Wi-Fi oraz transmisja danych w telefonie (wymaga wdrożenia z E3-07).
- Testy na telefonie i w sieci komórkowej wykonuje użytkownik. Asystent przygotowuje listę kroków i nie wpisuje PASS za test, którego nie widział.

### 6.4 Audyt etapu

Na koniec każdego etapu, po testach i przed commitem — żeby błędy i ryzyka wyszły, zanim na kodzie powstaną następne etapy. Wynik trafia do rozmowy, nie do osobnego dokumentu.

1. Audyt robi niezależny recenzent: agent `audytor-etapu` (`.claude/agents/`), który ma tylko narzędzia do czytania. Gdy nie ma go na liście agentów, użyj agenta ogólnego z poleceniem „przeczytaj §6.4 planu i zrób audyt, niczego nie zmieniając”.
2. Polecenie dla recenzenta podaje zakres — pliki zmienione w etapie (`git status`, `git diff --stat`) i numery dwóch następnych etapów — ale nie wnioski autora kodu.
3. Kryteria: granice modułów (§3.3), standardy (§4), kontrakty (§3.4); czy kod uniesie zadania następnych etapów; dane z adresu i z sieci (XSS, walidacja); cykl życia (sprzątanie nasłuchiwaczy, obserwatorów, pętli); telefon (wysokość ekranu, dotyk, przepełnienia); testy logiki bez DOM; martwy kod i komentarze niezgodne z kodem.
4. Odpowiedź: najwyżej 15 ustaleń od najpoważniejszego — waga (BŁĄD: błąd lub naruszenie zasad teraz · RYZYKO: kłopot w następnych etapach · DROBIAZG), plik:linia, konkretny scenariusz porażki, mała poprawka; niepewne oznaczone wprost; na końcu kilka wierszy „sprawdzone i poprawne”.
5. Asystent sprawdza każde ustalenie w kodzie (błąd odtwarza, jeśli się da), poprawia BŁĘDY i tanie RYZYKA, powtarza testy etapu, a ryzyko należące do przyszłego zadania dopisuje jednym zdaniem do tego zadania. Większa przebudowa nie wchodzi „przy okazji” (zasada 7) — trafia do użytkownika jako propozycja.

## 7. Stan projektu

### 7.1 Status etapów

Jedyna pamięć o zakończonych etapach: status i podsumowanie do dwóch zdań (najwyżej 300 znaków) — co działa i jaki był wynik testów. Wpis powstaje raz, na końcu etapu.

| Etap | Status | Podsumowanie |
|---|---|---|
| 0. Fundament projektu | DONE | Repozytorium (LF, `.gitignore`); `tools/dev-server.mjs` działa przez localhost i adres LAN, `node --test` 4/4 PASS. Dostęp z telefonu działa (Zapora: Node dozwolony w sieci prywatnej). |
| 1. Szkielet aplikacji i interfejs | DONE | Start, widoki hosta i gościa, ostre płótno i stany (atrapa `?demo`) działają; `node --test` 15/15, Edge na komputerze i w emulacji telefonu PASS. Telefon z Androidem: PASS po poprawkach z tego testu („Wstecz” u hosta, układ w poziomie, pas atrapy `?demo`). |
| 2. Rysowanie lokalne | DONE | Rysowanie palcem, myszą i piórem do modelu K-1: kartka dopasowana do ekranu, wygładzanie, blokada gestów, „Cofnij” i „Wyczyść” z potwierdzeniem. `node --test` 70/70, scenariusz `drawing.json` i test podstawowy PASS; telefon z Androidem PASS (poprawki z audytu — w emulacji). |
| 3. Połączenie host–gość | DONE | Pokój z kodem, linkiem i QR; rysunek gościa na żywo (pióra, gumka), puls, samo ponowne łączenie, odświeżenie po obu stronach, zamknięcie pokoju; wdrożenie na GitHub Pages, bez TURN (§7.2). `node --test` 222/222, test podstawowy i 5 scenariuszy PASS; telefon i komputer PASS w testach użytkownika. |
| 4. Pierwsze ożywienie stworka | DONE | OŻYW zamienia rysunek w falującego, mrugającego stworka (oczy z rysunku albo dorysowane): parser → kręgosłup sprężyn → renderer (K-3); u hosta kartka ustępuje stworkowi. `node --test` 263/263, test podstawowy i scenariusze (też E2E) PASS; telefon PASS w lokalnym Wi-Fi. |
| 5. Jakość fizyki i deformacji | DONE | Ruch jak u żywego stworka: gładka deformacja, masy z tuszu, twarde limity geometrii (zgięcie wg obwodu), squash & stretch, oddech, oczy ze źrenicami, powiekami i wzrokiem. `node --test` 353/353, testy etapu 64/64, test podstawowy i 7 scenariuszy PASS; telefon PASS w lokalnym Wi-Fi. |
| 6. Zachowania sterowane przez hosta | DONE | Host przełącza tryby (spoczynek, odkrywca, podążanie, impreza) i szturcha stworka; gość widzi go w lustrze, a z oddanymi sterami sam nim kieruje. `node --test` 497/497, testy etapu 213/213, test podstawowy i 9 scenariuszy PASS; dwa telefony (P12) NOT RUN — po E7. |
| 7. Hosting i testy w sieciach | DONE | Aplikacja działa z https://live-creature.github.io/ z jedną wersją wdrożenia w adresach plików; połączenie bezpośrednie komputer–telefon w dwóch sieciach działa bez przekaźnika. `node --test` 533/533, test podstawowy i 9 scenariuszy PASS; P4–P5 PASS, P12–P13 NOT RUN (E9-04). |
| 8. Dźwięk i muzyka | TODO | |
| 9. Optymalizacja i publikacja | TODO | |

Statusy: `TODO`, `IN PROGRESS`, `BLOCKED`, `DONE`.

### 7.2 Znane problemy

Tylko problemy otwarte. Rozwiązany problem usuwa się z tabeli.

| Problem | Priorytet | Jak odtworzyć |
|---|---|---|
| Bez przekaźnika TURN (E3-08, D-07) sieć, która nie przepuści połączenia bezpośredniego — np. NAT symetryczny po obu stronach albo firewall blokujący UDP (sieci firmowe, część publicznych Wi-Fi) — nie połączy się: gość widzi „Sieć blokuje połączenie”. Działa: jedno Wi-Fi oraz telefon na danych komórkowych z komputerem w domowym Wi-Fi (próby użytkownika); innych sieci nie mierzono (E7-03); przekaźnika nie będzie — decyzja użytkownika 2026-12-11 (E7-01) | średnia | gość w sieci blokującej UDP (np. firmowej), host w innej sieci |
| Rysunek niewydłużony zawsze dostaje oś pionową z głową u góry — także zwierzę z boku o bardzo długich nogach: faluje wtedy jak stworek stojący (oczy zostają poprawne), a w marszu (odkrywca, ślizg kotwicy) długi ogon daleko od osi chwieje się do ok. 20% osi | niska | czworonóg z boku z nogami dłuższymi niż ok. 240 j. (wydłużoność tuszu poniżej 1,25); rysunek `czworonog` w `tools/creature-stage-tests.mjs` |
| Samotny mały ślad na rysunku bez oczu jest brany za oko: plamka po gumce mruga, a u stworka poziomego wskazuje głowę (geometria nie odróżni jej od celowego pojedynczego oka) | niska | stworek poziomy bez oczu, jedna kropka przy ogonie |
| Duże puste kółka (ponad 18% przekątnej rysunku, bez źrenic) nie są rozpoznawane jako oczy — stworek dostaje dorysowane | niska | dwa duże kółka zamiast oczu, bez kropek w środku |
| Po osiągnięciu limitu rysunku (1000 kresek albo 20 000 punktów) kartka po cichu przestaje przyjmować kreski, bez komunikatu | niska | zamalowywać dużą powierzchnię: limit punktów to ok. 40 000 px kreski przy odstępie punktów 2 px |
| W trybie przesuwającym (D-20) brzeg sceny zatrzymuje kotwicę, nie ciało: seria stuknięć prosto w brzeg wypycha galaretowate ciało grubego stworka na ułamek sekundy za scenę (do 8% osi; pozostałe rysunki testów — 0). Ściana działająca na ciało to zmiana fizyki; odkrywca i podążanie (E6-02, E6-03) jej nie potrzebują — cel chodu trzyma odstęp od granicy, tusz zostaje w scenie (testy etapu) | niska | gruby, okrągły stworek przy brzegu sceny, kilka szybkich stuknięć przesuwających w jego stronę; rysunek `kleks` w `tools/creature-stage-tests.mjs` |

### 7.3 Ryzyka

| ID | Ryzyko | Waga | Jak ograniczamy |
|---|---|---|---|
| R-1 | Część sieci (restrykcyjny NAT, firewall) blokuje P2P, a płatny TURN jest wykluczony (D-07) | wysoka | czytelny komunikat (E3-04); darmowe przekaźniki wymagają konta, więc aplikacja ich nie używa (E3-08; E7-01 — decyzja użytkownika 2026-12-11; §7.2) |
| R-2 | Dowolnych kresek nie da się pewnie zamienić w sensowny szkielet | wysoka | wspólny szkielet niewymagający rozpoznania części (D-13); piaskownica do szybkich prób (E4-01) |
| R-3 | Publiczny serwer sygnalizacji PeerJS bywa wolny lub niedostępny | średnia | timeouty, prawdziwe statusy i ponowna rejestracja pokoju (E3-07); własne API sieci pozwala wymienić technologię (D-11) |
| R-4 | Niestabilna fizyka: eksplozja energii, drgania w spoczynku | średnia | stały krok, limity, testy stabilności (E4-03, E5-04) |
| R-5 | Biblioteki zewnętrzne (PeerJS, QR) zmieniają wersję albo znikają | niska | obie to przypięte kopie w repozytorium, bez CDN (E3-03, E3-05, §3.1); nowa wersja tylko świadomą decyzją |
| R-6 | iOS/Safari nie jest testowany (D-08) | średnia | opisać jako ograniczenie; nie obiecywać działania |
| R-7 | Czteroznakowy kod to nie zabezpieczenie; możliwe kolizje identyfikatorów na publicznym serwerze | niska | jeden gość na pokój, ponowne losowanie zajętego kodu (E3-01, E3-03); dodatkowych środków nie ma — uzasadnienie w §1.2 (E3-04) |
| R-8 | Plan rozjeżdża się z kodem albo puchnie od dopisków | średnia | postęp wynika z pól wyboru, nie z opisów; kontrola `--sprawdz` pilnuje spójności i zwięzłości; briefing ostrzega o plikach nowszych niż plan |

### 7.4 Pomysły poza zakresem

Nowy pomysł trafia tutaj jednym wierszem, a nie do kodu. Do realizacji przechodzi dopiero jako zadanie w §5, po decyzji użytkownika.

- Wielu gości w pokoju: każdy ze swoim stworkiem albo wspólny rysunek.
- Zapis stworka u hosta albo galeria.
- Suwaki parametrów fizyki na żywo w panelu hosta.
- Oznaczanie przez gościa, która kreska jest tułowiem, kończyną lub okiem (pole `role` w K-1 już to przewiduje).
- Kolory pędzla (grubość — E3-09).
- Pęcznienie kreski przy oddechu: stworek narysowany jedną kreską wzdłuż osi nie oddycha widocznie, bo oddech skaluje odsunięcie tuszu od osi (E5-06).
- Własna bezwładność kończyn: kreski daleko od osi (nogi, ręce, uszy) spóźniają się i dobijają za ciałem, zamiast ruszać się sztywno z kręgosłupem.
- Kierunek osi i głowa wskazywane przez wybrane oczy także w rysunku niewydłużonym (dziś taki rysunek zawsze stoi pionowo — §7.2).

## 8. Mechanizm sesji

Instrukcja dla użytkownika. Asystent zagląda tutaj tylko wtedy, gdy mechanizm wymaga naprawy.

### 8.1 Jak to działa

1. Jedno okno rozmowy realizuje jeden etap. Przy starcie okna w tym folderze — także po `/clear`, po wznowieniu i po kompaktowaniu — Claude Code uruchamia hook `SessionStart` zapisany w `.claude/settings.json`.
2. Hook woła `node .claude/hooks/session-briefing.mjs`. Skrypt czyta ten plik i składa briefing: sekcję 0, sekcję aktywnego etapu i mapę numerów wierszy. Sam dolicza postęp etapu, pierwsze niezrobione zadanie, zalecany model i moc oraz podsumowanie poprzedniego etapu.
3. Każde okno dostaje więc te same zasady i ten sam przebieg pracy; różni się tylko etapem. Pracę zaczyna zwykły tekst wklejany przez użytkownika (§8.2) — celowo nie polecenie ze slashem, bo panel VS Code nie pokazał polecenia projektu. Skilli ani innych hooków projekt nie ma i nie potrzebuje: drugi opis „jak pracować” byłby drugim źródłem prawdy. Jedyny dodatek to agent `audytor-etapu` (`.claude/agents/`) do audytu na koniec etapu: ma tylko narzędzia do czytania, a zakres i kryteria bierze z §6.4.
4. Hook nie przełącza modelu sam — hook startowy nie ma takiej możliwości. Pokazuje zalecenie na starcie okna i zgłasza, gdy okno działa na innym modelu. Model zmienia się poleceniem `/model`, moc poleceniem `/effort`; mocy hook nie widzi, więc jej nie sprawdza.
5. Claude Code przyjmuje z hooka najwyżej 10 000 znaków, dlatego skrypt pilnuje rozmiaru, a resztę planu asystent doczytuje punktowo.

Skrypt tylko czyta pliki w folderze projektu: niczego nie zapisuje, nie uruchamia innych programów i nie łączy się z siecią.

### 8.2 Jak pracować

Nowy etap — nowe okno i jedno wklejone polecenie, zawsze to samo:

```text
START ETAPU — Live Creature. Wykonaj listę „Start” z sekcji 0.3 briefingu sesji. Jeśli w tej rozmowie nie ma bloku „LIVE CREATURE — BRIEFING SESJI”, najpierw uruchom: node .claude/hooks/session-briefing.mjs --podglad i potraktuj wynik jako briefing.
```

- Polecenie działa niezależnie od tego, czy hook wczytał briefing: w razie potrzeby asystent wczytuje go skryptem.
- Asystent zaczyna odpowiedź od wiersza stanu (numer i nazwa etapu, postęp, pierwsze zadanie, zalecany model i moc, źródło briefingu), więc od razu widać, co startuje. Przy innym modelu niż zalecany pyta, czy kontynuować — wtedy przełącz model i potwierdź.
- Po każdym zadaniu (albo kroku dużego zadania) asystent się zatrzymuje i podaje wynik. „dalej” zaczyna następne — także przyjmuje zaproponowany podział zadania na kroki; zmiany podziału napisz zwykłym tekstem.
- Na koniec etapu asystent robi audyt (§6.4), poprawia potwierdzone błędy i dopiero wtedy pyta o commit.
- Etap przerwany w połowie: nowe okno i to samo polecenie — odhaczone zadania mówią, gdzie stanęła praca.
- Inny etap niż aktywny: dopisz numer zaraz po słowach „START ETAPU”, np. „START ETAPU 3 — Live Creature. …”; asystent najpierw zapyta, czy na pewno zmienić kolejność.
- Wynik testu ręcznego: „testy etapu 2 przeszły na telefonie”.
- Zmiana planu bez kodowania: „zmieniam decyzję D-06: …” albo „dopisz pomysł: …”.

### 8.3 Co zmienia się w planie

W trakcie pracy zmieniają się tylko pola wyboru zadań, „Stan bieżący” i wiersz etapu w §7.1. Decyzje, kontrakty i otwarte problemy — wyłącznie wtedy, gdy naprawdę się zmieniły. Nie ma dziennika sesji ani dziennika testów; historia jest w commitach. Kontrola `--sprawdz` odrzuca podsumowanie etapu dłuższe niż 300 znaków i ostrzega, gdy plan przekracza 750 wierszy.

### 8.4 Pliki, podgląd, naprawa

| Plik | Rola |
|---|---|
| `plan_pracy_live_creature.md` | treść briefingu: sekcja 0 między znacznikami `BRIEFING:START` i `BRIEFING:END` oraz sekcje `### Etap N` |
| `.claude/settings.json` | rejestruje hook `SessionStart` |
| `.claude/hooks/session-briefing.mjs` | składa briefing, pilnuje limitu, sprawdza spójność i zwięzłość planu |
| `.claude/agents/audytor-etapu.md` | agent audytu na koniec etapu: tylko odczyt, kryteria w §6.4 |
| `CLAUDE.md` | awaryjny wskaźnik: gdy hook nie zadziała, każe przeczytać sekcję 0 i powiedzieć o tym użytkownikowi |

- Podgląd tego, co dostaje okno rozmowy: `node .claude/hooks/session-briefing.mjs --podglad` (dla innego etapu dodaj `--etap 3`).
- Kontrola planu: `node .claude/hooks/session-briefing.mjs --sprawdz`.
- W planie muszą zostać nienaruszone: oba znaczniki briefingu, wiersz „Aktywny etap” z samą liczbą, nagłówki `### Etap N — nazwa`, wiersze `**Model i moc:** model · moc`, wiersze zadań zaczynające się od pola wyboru i pogrubionego identyfikatora `E#-##` oraz tabela w §7.1.
- Briefing się nie pojawia: sprawdź `/hooks` w Claude Code (hook powinien być na liście), czy folder jest zaufany i czy `node` działa w terminalu. Zmiana w `.claude/settings.json` działa od następnego okna. Praca nie staje: polecenie startowe z §8.2 wczytuje wtedy briefing skryptem.
- Hook zgłasza, że nie znajduje skryptu: w `.claude/settings.json` usuń wiersz `"args"`, a jako `"command"` wpisz `node \"$CLAUDE_PROJECT_DIR/.claude/hooks/session-briefing.mjs\"` — to postać uruchamiana przez powłokę zamiast bezpośredniej.
- Wyłączenie mechanizmu: usuń blok `SessionStart` z `.claude/settings.json`.
