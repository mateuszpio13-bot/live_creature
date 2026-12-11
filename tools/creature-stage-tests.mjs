// Testy ruchu stworka na realistycznych rysunkach — lista „Testy etapu” z etapu 5 planu jako jawne
// sprawdzenia: oczy i głowa, ruchy łagodne i gwałtowne, długie kończyny, rysunki rzadkie i gęste,
// dużo niezależnych kresek, brak eksplozji energii, brak drgań w spoczynku, kształt zachowany przy
// skręcaniu; od E6-00 także szturchnięcie: trafienie w sylwetkę, odskok i powrót, seria stuknięć,
// odruch mrugania, a w trybie przesuwającym (D-20) droga, kształt rysunku w nowym miejscu, brzeg
// sceny i oczy w ślizgu; od E6-01 zachowania (K-4) — prawdziwy rejestr trybów razem z trybami
// testowymi: przełączenie trybu w ruchu i szybkie wielokrotne przełączanie, bez błędów trybów
// w dzienniku; od E6-02 odkrywca — minuta zwiedzania (wyprawy, pokrycie sceny, zapas od brzegu,
// tusz w scenie, kształt i płynność marszu) i szturchnięcie w marszu; od E6-03 podążanie — minuta
// kursora hosta po scenie (z zawracaniem i zatrzymaniem na kursorze; dojście, granice, limity
// geometrii, gładkość, wzrok na punkcie), punkt za sceną i szturchnięcie w marszu; od E6-04 tryb
// najgrubszy z dozwolonych (mnożnik grubości na granicy widełek, wspólny limit grubości): seria
// kopnięć i seria stuknięć w ścianę z progami ciała z rysunku, a impreza — minuta tańca (w miejscu,
// limity z zapasem, gładkość, przysiad, wychylenie i wzrok na uderzeniach), szturchnięcie w tańcu
// i wyjście z tańca; od E6-06 lustro u gościa — poza hosta przez JSON i sieć z rozrzutem, zatorami
// i luką do bufora i ciała lustra (wierność tuszu, płynność, opóźnienie) i jego koszt przy limicie K-1.
// Pełny potok parser → rig w Node, bez przeglądarki i bez zależności (D-16).
//
// Po co osobne narzędzie obok testów jednostkowych: testy modułów sprawdzają pojedyncze reguły na
// prostych kształtach, a wady jakości ruchu wychodzą dopiero na całych rysunkach (w etapie 5 ten
// zestaw wykrył łamanie się grubych stworków i schodkowanie ruchu, a w E6-00 — chybianie stuknięć
// w widoczny tusz zgiętego, szerokiego stworka; testy modułów tego nie widziały).
// Uruchamiaj po zmianach w fizyce, deformacji, oczach, szturchnięciu, zachowaniach albo ich parametrach
// i na koniec etapu.
//
// Użycie (z folderu projektu):
//   node tools/creature-stage-tests.mjs      wynik PASS albo FAIL (kod wyjścia 1), ok. 40 s
//
// Rysunki są syntetyczne, ale budowane jak z ręki: punkty co kilka jednostek, drżenie dłoni,
// zaokrąglenie do 0,1 (K-1); losowość ma stałe ziarno, więc wyniki są powtarzalne. Progi stoją
// w LIMITS z uzasadnieniem — zmiana progu wymaga tego samego co zmiana kodu: powodu i pomiaru.

import { parseDrawing, skeletonOf } from '../src/creature/creature-parser.js';
import { createRig } from '../src/creature/rig.js';
import { createBehaviorManager } from '../src/creature/animation/behavior-manager.js';
import { BEHAVIORS } from '../src/creature/animation/behaviors/registry.js';
import { createEyes } from '../src/creature/animation/blinking.js';
import { CREATURE_CONFIG } from '../src/creature/creature-config.js';
import { capturePose, isPose } from '../src/creature/pose.js';
import { createPoseBuffer } from '../src/creature/render/pose-buffer.js';
import { createMirrorBody } from '../src/creature/mirror.js';

const LIMITS = Object.freeze({
  // Falowanie spoczynkowe ma być widoczne, ale łagodne: największe wychylenie węzła jako ułamek osi.
  restAmplitudeMin: 0.005,
  restAmplitudeMax: 0.035,
  // …i bez skoków: największe przesunięcie węzła w jednej klatce 60 Hz (ułamek osi).
  restFrameStep: 0.005,
  // Rysowana poza ma się przesuwać równo z czasem: jej nierówność najwyżej tyle razy większa od
  // wzorca bez schodków (klatka równa dokładnie dwóm krokom fizyki).
  poseUnevenness: 1.2,
  // Bez falowania i oddechu stworek po impulsie staje dokładnie w rysunku (ułamek osi, osi/s).
  restResidue: 1e-6,
  // Po serii kopnięć stworek wraca do koperty spoczynku najpóźniej po tylu sekundach…
  settleSeconds: 4,
  // …gdzie koperta to wychył i rozciąg segmentów jak przy zwykłym falowaniu.
  settledOffset: 0.04,
  settledStretch: 0.02,
  // Tusz przy skrajnej serii kopnięć: żaden odcinek kreski nie rozciąga się ponad tyle razy, a ponad
  // trzykrotnie rozciąga się najwyżej taki ułamek próbek (przed limitem zgięcia od obwodu: ×15 i 9%).
  inkStretchMax: 6,
  inkStretchNoticeable: 3,
  inkStretchShare: 0.02,
  // Energia nie kumuluje się: tuż przed kolejnym kopnięciem (5 s po poprzednim) najwyżej tyle razy
  // przekracza największą energię samego falowania.
  energyBeforeKick: 1.5,
  // Zgięty kręgosłup: poza punktu odsuniętego od osi nie skacze na granicy segmentów (ułamek osi).
  bendJump: 1e-5,
  // Limity K-1 (1000 kresek, 20 000 punktów): fizyka i poza mieszczą się w połowie klatki 60 Hz (ms).
  frameBudgetMs: 8,
  // Szturchnięcie (E6-00). Punkt odsunięty od ramki tuszu o taki ułamek jej przekątnej (w obu
  // osiach) nie trafia — sylwetka nie wychodzi daleko poza rysunek.
  pokeFarFraction: 0.25,
  // Odskok po stuknięciu w bok tułowia: największy wychył węzła jako ułamek osi — wyraźnie ponad
  // falowanie (~2%), ale bez rozlatywania się (pomiar E6-00: 11–23%).
  pokeOffsetMin: 0.05,
  pokeOffsetMax: 0.5,
  // Zapas trafienia w serii stuknięć (ułamek osi) — tyle daje hitSlopPx (16 px) przy typowej skali
  // sceny ~0,6 px na jednostkę i osi ~750 j.
  pokeSlopAxes: 0.03,
  // Odruch mrugania po stuknięciu przy głowie najpóźniej po tylu sekundach (pomiar E6-00: 32 ms)…
  blinkReflexSeconds: 0.1,
  // …a stuknięcie w ogon ciała co najmniej tak wydłużonego nie szarpie głową.
  blinkTailElongation: 2,
  // Tryb przesuwający (D-20): droga po jednym stuknięciu jako ułamek osi — z prędkości i tarcia
  // wychodzi 0,4 osi (anchor, poke.glideSpeedAxes), widełki łapią zmianę któregoś z nich.
  glideTravelMin: 0.3,
  glideTravelMax: 0.5,
  // Seria stuknięć prosto w ścianę: tusz wystaje za scenę najwyżej o tyle osi, przez ułamek sekundy
  // (pomiar E6-00 przy zapasie 25% osi: gruby kleks 6%, pozostałe rysunki 0). Odkąd palec za końcem
  // ciała wpycha w głąb całe ciało, a nie sam czubek (audyt połowy E6): kleks 8% przez 4 klatki z 900.
  wallOvershootAxes: 0.1,
  // W ślizgu oczy patrzą w jego stronę co najmniej na taki ułamek pełnego wychylenia (pomiar E6-00:
  // 26–53%; najmniej maleńki drobiazg — wzrok idzie za głową, a nią najpierw rzuca odskok całego
  // małego ciała, nie ślizg).
  glideGazeMin: 0.2,
  // Zachowania (E6-01). Chwila przełączenia między trybami o stałych poziomach: tusz w pierwszej
  // klatce odchodzi od bliźniaka bez przełączenia najwyżej o taki ułamek osi — mniej niż połowa
  // kroku klatki spokojnego falowania (pomiar E6-01: do 0,07%; przełączenie natychmiastowe: 2,8–23%).
  switchJump: 0.002,
  // Wyjście z trybu pulsującego grubością: poziomy zamierają w migawce, puls staje, więc tusz zostaje
  // za bliźniakiem najwyżej o jego krok klatki (pomiar E6-01: do 0,45 kroku) — skok byłby większy.
  switchPulseShare: 1,
  // Przejście poziomów i grubości: najszybsza klatka to najwyżej taki ułamek całej zmiany —
  // smoothstep w blendS daje 1/24, ruch ciała dokłada trochę (pomiar E6-01: do 0,068). Od wspólnego
  // limitu grubości (E6-04) do 0,095, bez większego skoku pozy (switchJump): wzorcowy skok
  // przełączenia natychmiastowego maleje, gdy ściśnięcie po szturchnięciu dobija z grubością trybu do
  // widełek, a napuszony stworek przy brzegu kończy ślizg wcześniej niż bliźniak (szersza ramka tuszu).
  switchSpread: 0.1,
  // Odkrywca (E6-02), minuta zwiedzania: co najmniej tyle wypraw (zakończonych postojem; pomiar
  // E6-02: 7–16)…
  explorerTripsMin: 5,
  // …zwiedzona taka część dłuższego boku zakresu kotwicy, ale nie więcej niż tyle osi (pomiar: 70–87%
  // zakresu; drobiazg w wielkiej scenie 5,8 osi)…
  explorerCoverage: 0.5,
  explorerCoverageAxes: 3,
  // …kotwica nie podchodzi do granicy zakresu bliżej niż taka część odstępu celu (walk.edgeInsetAxes;
  // pomiar: zapas od 0,105 osi przy odstępie 0,1)…
  explorerEdgeShare: 0.5,
  // …a tusz nie wychodzi za scenę dalej niż tyle osi (pomiar: 0 — ciało nie potrzebuje ściany, §7.2).
  explorerOvershootAxes: 0.005,
  // Marsz bez skoków: najdalszy krok klatki punktu tuszu (ułamek osi). Najszybszy krok marszu
  // (speedAxes·(1+strideDepth)) to 1,25% osi na klatkę, galaretowate kończyny dokładają (pomiar:
  // do 2,7% — ogon czworonoga); teleport kotwicy albo ster bez hamulca dają kilka razy więcej.
  explorerFrameStep: 0.04,
  // Szarpnięcie głowy w marszu najwyżej taką częścią progu odruchu mrugania (blinking.startleAccelAxes):
  // stworek idący równo nie mruga bez przerwy (pomiar: do 5 osi/s² przy progu 30).
  explorerJoltShare: 0.5,
  // Szturchnięcie w marszu: stuknięcie, gdy kotwica sunie co najmniej tyle osi/s, i co najmniej tyle
  // kroków fizyki ślizgu bez sterowania (do ściany albo zatrzymania; pomiar: 26–60 kroków).
  explorerWalkSpeed: 0.3,
  explorerFreeSteps: 10,
  // Podążanie (E6-03) idzie tym samym chodem (walk.js), więc zapas od granicy, tusz w scenie
  // i szturchnięcie w marszu mają progi odkrywcy. Minuta kursora po scenie: krok klatki punktu tuszu
  // najwyżej tyle osi — marsz do 1,2 osi/s (speedAxes·(1+strideDepth)) to 2% osi na klatkę, a galaretowate
  // kończyny dokładają (pomiar: do 3,8% — drobiazg i ogon czworonoga)…
  followerFrameStep: 0.06,
  // …szarpnięcie głowy najwyżej taką częścią progu odruchu mrugania: zawracanie w pełnym marszu, gdy
  // kursor przeskoczy za stworka, szarpie mocniej niż marsz odkrywcy (pomiar: do 11 osi/s²; osobny
  // pomiar zawracania maleńkiego drobiazgu — do 19, a rozciąg do limitu jak przy każdym stuknięciu)…
  followerJoltShare: 0.8,
  // …stworek dochodzi do punktu najpóźniej po tylu sekundach (pomiar: do 28 s — drobiazg w scenie na
  // 19 osi; pozostałe do 6 s) i patrzy na niego z odchyłką najwyżej takiej części pełnego wychylenia
  // (pomiar: do 0,005).
  followerCatchUpS: 40,
  followerGazeError: 0.05,
  // Impreza (E6-04), minuta tańca: taniec trzyma się z dala od limitu zgięcia — najwyżej taka jego
  // część przy największej grubości tańca, 1 + puff·accent (pomiar: do 0,21 — drobiazg); tusz nie
  // rozciąga się zauważalnie (inkStretchNoticeable; pomiar: do ×1,31)…
  partyBendShare: 0.5,
  // …krok klatki punktu tuszu najwyżej tyle osi (pomiar: do 2,8% — nogi czworonoga rozchylają się
  // z pulsem grubości), a szarpnięcie głowy najwyżej taką częścią progu odruchu mrugania — w tańcu
  // (pomiar: do 11,4 osi/s², hamowanie głowy na dnie przysiadu z akcentem) i przy wyjściu z niego, gdy
  // siły tańca znikają w jednym kroku (pomiar: do 12,4)…
  partyFrameStep: 0.04,
  partyJoltShare: 0.5,
  // …na uderzeniach przysiad co najmniej taką częścią zadanego — resztę odbierają sprężyny
  // strukturalne, których tryb nie kompensuje (pomiar: 0,79–0,98) — na akcencie co najmniej tyle razy
  // głębszy niż najgłębszy zwykły (pomiar: 1,29–1,33 przy akcencie 1,5), wychylenie w takich widełkach
  // zadanego (pomiar: 0,98–1,05), a oczy w stronę wychylenia co najmniej na taką część pełnego
  // (pomiar: od 0,75 — czworonóg). Wyjście z tańca: tusz poniżej inkStretchNoticeable — lekkie węzły
  // wracają szybciej niż ciężkie i ciało na chwilę się zgina (pomiar: do ×2,36 — czworonóg, zgięcie
  // 80% limitu), a spokój jak po kopnięciach (settleSeconds; pomiar: do 0,4 s).
  partyDipShare: 0.7,
  partyAccentRatio: 1.2,
  partyLeanMin: 0.85,
  partyLeanMax: 1.15,
  partyGazeMin: 0.5,
  // Szturchnięcie w tańcu: stworek zatrzymany przy brzegu odsuwa się od niego najwyżej o tyle osi, gdy
  // puls grubości dochodzi do akcentu — ramka tuszu rośnie z grubością trybu, raz, potem stoi
  // (pomiar: do 0,033 — czworonóg).
  partyEdgeNudgeAxes: 0.05,
  // Lustro u gościa (E6-06): tusz lustra od tuszu hosta w tej samej chwili, w ułamkach osi. Średnio —
  // zaokrąglenie pozy i interpolacja między pozami (pomiar: 0,10–0,50%). Najwięcej — tylko w ok. 80 ms
  // po szturchnięciu: impuls to załom ruchu, który interpolacja liniowa między pozami co 66 ms wygładza
  // (pomiar: do 13,3% — kleks). Pomiar przy 20 i 30 pozach na sekundę: 8,3% i 6,3% — załomu nie odda
  // żadna rozsądna częstość, więc zostaje kilkanaście póz na sekundę (K-2).
  mirrorInkWorstAxes: 0.2,
  mirrorInkMeanAxes: 0.01,
  // Średnie opóźnienie lustra za hostem przy sieci z sekcji „lustro” (pomiar: 257 ms — 40 ms sieci,
  // 150 ms bufora i doganianie po zatorach).
  mirrorLagMeanMs: 350,
  // Ustawienie lustra z próbki bufora przy limicie K-1 (pomiar: 3,4 ms) — jak fizyka hosta, z zapasem.
  mirrorFrameMs: 8,
});

const FRAME_MS = 1000 / 60;
const TAU = 2 * Math.PI;

/** Losowość ze stałym ziarnem — rysunki i kopnięcia są te same w każdym przebiegu. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round = (value) => Math.round(value * 10) / 10;

/** Kreska „z ręki”: krzywa fn(0…1) próbkowana co `spacing` jednostek, z drżeniem dłoni. */
function handPath(fn, spacing, random, jitter = 1.2) {
  const points = [];
  let [previousX, previousY] = fn(0);
  points.push(round(previousX), round(previousY));
  for (let i = 1; i <= 2000; i += 1) {
    const [x, y] = fn(i / 2000);
    if (Math.hypot(x - previousX, y - previousY) >= spacing || i === 2000) {
      points.push(round(x + (random() - 0.5) * jitter), round(y + (random() - 0.5) * jitter));
      previousX = x;
      previousY = y;
    }
  }
  return points;
}

/** Migawka K-1 z listy kresek (płaskie listy punktów); grubość pióra domyślna. */
function snapshot(width, height, strokes) {
  return {
    version: 1,
    width,
    height,
    strokes: strokes.map((points, index) => ({ id: index + 1, points, lineWidth: 12 })),
  };
}

/** Rysunki do sprawdzeń ruchu. Kolejność budowania jest częścią ziarna — nie przestawiać. */
function buildDrawings() {
  const random = seeded(20261210);
  const drawings = {};

  // Czworonóg z boku: tułów, głowa z lewej, cztery długie nogi, długi ogon, dwoje oczu-kropek.
  drawings.czworonog = snapshot(1833.3, 1000, [
    handPath((t) => [500 + 260 * Math.cos(TAU * t), 470 + 150 * Math.sin(TAU * t)], 8, random),
    handPath((t) => [235 + 95 * Math.cos(TAU * t), 380 + 90 * Math.sin(TAU * t)], 8, random),
    ...[360, 460, 560, 660].map((x) => handPath((t) => [x + 14 * t, 610 + 260 * t], 7, random)),
    handPath((t) => [755 + 220 * t, 430 - 160 * t + 45 * Math.sin(5 * t)], 7, random),
    [205, 355],
    [258, 350],
  ]);

  // Patyczak od frontu: głowa, tułów, długie ręce i nogi, dwoje oczu.
  drawings.patyczak = snapshot(1000, 1833.3, [
    handPath((t) => [500 + 70 * Math.cos(TAU * t), 180 + 70 * Math.sin(TAU * t)], 8, random),
    handPath((t) => [500, 250 + 400 * t], 8, random),
    handPath((t) => [500 - 260 * t, 350 + 160 * t], 7, random),
    handPath((t) => [500 + 260 * t, 350 + 160 * t], 7, random),
    handPath((t) => [500 - 140 * t, 650 + 380 * t], 7, random),
    handPath((t) => [500 + 140 * t, 650 + 380 * t], 7, random),
    [478, 165],
    [522, 163],
  ]);

  // Wąż: jedna falująca kreska i oko-kropka przy lewym końcu.
  drawings.waz = snapshot(1833.3, 1000, [
    handPath((t) => [80 + 840 * t, 500 + 70 * Math.sin(6.5 * t)], 8, random),
    [95, 470],
  ]);

  // Kleks: ślimakowaty bazgroł wypełniający koło i dwoje oczu — okrągły, gruby stworek.
  drawings.kleks = snapshot(1000, 1400, [
    handPath((t) => [500 + (40 + 160 * t) * Math.cos(11 * t), 520 + (40 + 150 * t) * Math.sin(11 * t)], 8, random),
    [455, 430],
    [545, 428],
  ]);

  // Bazgroł: 60 niezależnych kresek kreskowania — gęsty rysunek bez wyraźnego ciała.
  {
    const strokes = [];
    for (let i = 0; i < 60; i += 1) {
      const x0 = 250 + random() * 480;
      const y0 = 300 + random() * 380;
      const angle = random() * Math.PI;
      const length = 60 + random() * 120;
      strokes.push(handPath((t) => [x0 + Math.cos(angle) * length * t, y0 + Math.sin(angle) * length * t], 7, random));
    }
    drawings.bazgrol = snapshot(1000, 1300, strokes);
  }

  // Drobiazg: kropka i krótka kreska — rysunek rzadki, oś ma długość minimalną.
  drawings.drobiazg = snapshot(1000, 1600, [[500, 500], handPath((t) => [470 + 60 * t, 540 + 8 * t], 6, random)]);

  // Po gumce: 30 drobnych kawałków rozsianych szeroko — resztki startego rysunku.
  {
    const strokes = [];
    for (let i = 0; i < 30; i += 1) {
      let x = 120 + random() * 760;
      let y = 200 + random() * 900;
      const points = [];
      for (let p = 0; p < 2 + Math.floor(random() * 3); p += 1) {
        points.push(round(x), round(y));
        x += (random() - 0.5) * 22;
        y += (random() - 0.5) * 22;
      }
      strokes.push(points);
    }
    drawings.poGumce = snapshot(1000, 1500, strokes);
  }

  // Stres: limity K-1 — 1000 kresek po 20 punktów.
  {
    const strokes = [];
    for (let i = 0; i < 1000; i += 1) {
      const x0 = 60 + random() * 880;
      const y0 = 60 + random() * 880;
      const angle = random() * TAU;
      const points = [];
      for (let p = 0; p < 20; p += 1) {
        points.push(round(x0 + Math.cos(angle) * 6 * p + (random() - 0.5) * 3), round(y0 + Math.sin(angle) * 6 * p + (random() - 0.5) * 3));
      }
      strokes.push(points);
    }
    drawings.stres = snapshot(1000, 1000, strokes);
  }

  return drawings;
}

/** Rysunki tylko do sprawdzeń oczu i głowy (osobne ziarno — nie zmieniają rysunków ruchu). */
function buildEyeDrawings(drawings) {
  const random = seeded(77);
  const extra = {};

  // Czworonóg o zwykłych proporcjach (krótsze nogi i ogon niż w rysunku do testów ruchu): oś wzdłuż
  // tułowia, głowa przy oczach. Długonogi wariant z buildDrawings ma dziś oś pionową — przy nogach
  // dłuższych niż ok. 240 j. tusz przestaje być wydłużony i rysunek liczy się jak stojący (znane
  // ograniczenie wspólnego szkieletu, ryzyko R-2 w planie), więc tam sprawdzamy same oczy.
  extra.czworonogNiski = snapshot(1833.3, 1000, [
    handPath((t) => [500 + 260 * Math.cos(TAU * t), 470 + 150 * Math.sin(TAU * t)], 8, random),
    handPath((t) => [235 + 95 * Math.cos(TAU * t), 380 + 90 * Math.sin(TAU * t)], 8, random),
    ...[360, 460, 560, 660].map((x) => handPath((t) => [x + 14 * t, 610 + 180 * t], 7, random)),
    handPath((t) => [755 + 170 * t, 430 - 120 * t + 45 * Math.sin(5 * t)], 7, random),
    [205, 355],
    [258, 350],
  ]);

  // Ten sam czworonóg z dwiema plamkami pyłu po gumce nad ogonem: głowa ma zostać przy oczach.
  extra.czworonogPyl = {
    ...extra.czworonogNiski,
    strokes: [
      ...extra.czworonogNiski.strokes,
      { id: 100, points: [880, 230], lineWidth: 6 },
      { id: 101, points: [905, 236], lineWidth: 6 },
    ],
  };

  // Robak z wielkimi oczami: kółka za duże na „mały ślad”, w każdym źrenica.
  const ringEye = (cx) => {
    const points = handPath((t) => [cx + 75 * Math.cos(TAU * t), 220 + 75 * Math.sin(TAU * t)], 8, random);
    points.push(points[0], points[1]); // domknięte kółko
    return points;
  };
  extra.wielkooki = snapshot(1000, 1400, [
    handPath((t) => [500 + 12 * Math.sin(7 * t), 330 + 570 * t], 8, random),
    ringEye(400),
    ringEye(600),
    [400, 220],
    [600, 220],
  ]);

  // Cętkowany: tułów i dwadzieścia kropek — żadna para nie jest oczami.
  {
    const strokes = [handPath((t) => [500 + 220 * Math.cos(TAU * t), 650 + 300 * Math.sin(TAU * t)], 8, random)];
    for (let i = 0; i < 20; i += 1) strokes.push([round(360 + random() * 280), round(420 + random() * 440)]);
    extra.cetkowany = snapshot(1000, 1400, strokes);
  }

  return extra;
}

/** Stan łańcucha względem pozy spoczynkowej: wychył (ułamek osi), rozciąg, zgięcie, energia. */
function chainState(rig, axisLength) {
  const { positions: p, velocities: v, restPose: rest, count } = rig.chain;
  let offset = 0;
  let stretch = 0;
  let bend = 0;
  let energy = 0;
  let finite = true;
  for (let i = 0; i < count; i += 1) {
    offset = Math.max(offset, Math.hypot(p[2 * i] - rest[2 * i], p[2 * i + 1] - rest[2 * i + 1]));
    energy += v[2 * i] ** 2 + v[2 * i + 1] ** 2;
    if (!Number.isFinite(p[2 * i] + p[2 * i + 1] + v[2 * i] + v[2 * i + 1])) finite = false;
    if (i === count - 1) continue;
    const dx = p[2 * i + 2] - p[2 * i];
    const dy = p[2 * i + 3] - p[2 * i + 1];
    const restLength = Math.hypot(rest[2 * i + 2] - rest[2 * i], rest[2 * i + 3] - rest[2 * i + 1]);
    stretch = Math.max(stretch, Math.abs(Math.hypot(dx, dy) - restLength) / restLength);
    if (i > 0) {
      const ex = p[2 * i] - p[2 * i - 2];
      const ey = p[2 * i + 1] - p[2 * i - 1];
      bend = Math.max(bend, Math.abs(Math.atan2(ex * dy - ey * dx, ex * dx + ey * dy)));
    }
  }
  return { offset: offset / axisLength, stretch, bend, energy, finite };
}

/** Rozciąg tuszu w bieżącej pozie: odstęp sąsiednich punktów kreski względem odstępu na rysunku. */
function inkStretch(rig, description) {
  let worst = 0;
  let samples = 0;
  let noticeable = 0;
  let finite = true;
  for (let s = 0; s < rig.strokes.length; s += 1) {
    const now = rig.strokes[s].points;
    const drawn = description.strokes[s].points;
    for (let i = 0; i < now.length; i += 1) if (!Number.isFinite(now[i])) finite = false;
    for (let i = 2; i < now.length; i += 2) {
      const base = Math.hypot(drawn[i] - drawn[i - 2], drawn[i + 1] - drawn[i - 1]);
      if (base < 3) continue; // punkty prawie w jednym miejscu: stosunek nic nie mówi
      const ratio = Math.hypot(now[i] - now[i - 2], now[i + 1] - now[i - 1]) / base;
      worst = Math.max(worst, ratio);
      samples += 1;
      if (ratio > LIMITS.inkStretchNoticeable) noticeable += 1;
    }
  }
  return { worst, samples, noticeable, finite };
}

/**
 * Miejsce stuknięcia: punkt tuszu najbliżej położenia s wzdłuż osi (0 — głowa, 1 — ogon), a spośród
 * leżących w tym paśmie — najdalej od osi, czyli brzeg ciała. Wynik to ten punkt w bieżącej,
 * rysowanej pozie — tam, gdzie widzi go użytkownik.
 */
function pickInk(rig, description, s) {
  let nearest = Infinity;
  for (const { pins } of description.strokes) {
    for (let i = 0; i < pins.length; i += 2) nearest = Math.min(nearest, Math.abs(pins[i] - s));
  }
  let best = null;
  let reach = -1;
  rig.pose();
  description.strokes.forEach(({ pins }, stroke) => {
    for (let i = 0; i < pins.length; i += 2) {
      if (Math.abs(pins[i] - s) > nearest + 0.05 || Math.abs(pins[i + 1]) <= reach) continue;
      reach = Math.abs(pins[i + 1]);
      best = [rig.strokes[stroke].points[i], rig.strokes[stroke].points[i + 1]];
    }
  });
  return best;
}

/** Najdalsze wyjście tuszu bieżącej pozy za scenę (ułamek osi; 0 — cały tusz w scenie). */
function inkOutside(rig, scene, axisLength) {
  let out = 0;
  for (const { points } of rig.strokes) {
    for (let i = 0; i < points.length; i += 2) {
      out = Math.max(out, scene.minX - points[i], points[i] - scene.maxX, scene.minY - points[i + 1], points[i + 1] - scene.maxY);
    }
  }
  return out / axisLength;
}

/**
 * Odchyłka wzroku od wskazanego punktu (x, y): spojrzenie ma iść w stronę punktu, pełne, gdy punkt
 * leży dalej niż gaze.targetReachAxes od środka oczu (gaze.js). Wynik — ułamek pełnego wychylenia,
 * najgorsze oko; oko bez zakresu ruchu (travel 0) nie ma czego pokazać.
 */
function gazeError(eyes, axisLength, x, y) {
  let centerX = 0;
  let centerY = 0;
  for (const eye of eyes.eyes) {
    centerX += eye.x / eyes.eyes.length;
    centerY += eye.y / eyes.eyes.length;
  }
  let wantX = (x - centerX) / axisLength / CREATURE_CONFIG.gaze.targetReachAxes;
  let wantY = (y - centerY) / axisLength / CREATURE_CONFIG.gaze.targetReachAxes;
  const want = Math.hypot(wantX, wantY);
  if (want > 1) {
    wantX /= want;
    wantY /= want;
  }
  let worst = 0;
  for (const eye of eyes.eyes) {
    if (eye.travel > 0) worst = Math.max(worst, Math.hypot(eye.lookX / eye.travel - wantX, eye.lookY / eye.travel - wantY));
  }
  return worst;
}

/**
 * Czy kotwica stoi przy brzegu zakresu celów chodu: odstęp walk.edgeInsetAxes od granicy zakresu
 * kotwicy, z zapasem dwóch odległości dojścia (walk.js) — tam staje stworek, gdy punkt leży dalej.
 */
function atWalkEdge(limits, x, y, axisLength) {
  const edge = (CREATURE_CONFIG.walk.edgeInsetAxes + 2 * CREATURE_CONFIG.walk.arriveAxes) * axisLength;
  return x <= limits.lowX + edge || x >= limits.highX - edge || y <= limits.lowY + edge || y >= limits.highY - edge;
}

/**
 * Nierówność ruchu: średnia zmiana przesunięcia węzłów między kolejnymi klatkami (ułamek osi).
 * `drawn` wybiera rysowaną pozę (rig.locate) zamiast surowego stanu fizyki.
 */
function unevenness(description, frameMs, frames, drawn) {
  const rig = createRig(description);
  const nodes = rig.chain.count;
  const target = { x: 0, y: 0 };
  const last = new Float64Array(nodes * 2);
  const lastStep = new Float64Array(nodes * 2);
  let sum = 0;
  for (let frame = 0; frame < frames; frame += 1) {
    rig.update(frameMs);
    for (let i = 0; i < nodes; i += 1) {
      let x = rig.chain.positions[2 * i];
      let y = rig.chain.positions[2 * i + 1];
      if (drawn) {
        rig.locate(i / (nodes - 1), 0, target);
        x = target.x;
        y = target.y;
      }
      const stepX = x - last[2 * i];
      const stepY = y - last[2 * i + 1];
      if (frame > 1) sum += Math.hypot(stepX - lastStep[2 * i], stepY - lastStep[2 * i + 1]);
      lastStep[2 * i] = stepX;
      lastStep[2 * i + 1] = stepY;
      last[2 * i] = x;
      last[2 * i + 1] = y;
    }
  }
  return sum / ((frames - 2) * nodes) / description.axis.length;
}

// Tryby testowe zachowań (K-4, E6-01), dokładane do prawdziwego rejestru. Razem ćwiczą wszystkie
// kanały kontekstu ciała: poziomy tła życia i stałą własną grubość (puff), siły na łańcuchu, grubość
// zmienianą w każdym kroku i wzrok (wiggle) oraz ślizg kotwicy z losowością (roam). Siły są celowo
// mocne — taniec jak od kotwicy odsuniętej o 12% osi — żeby limity geometrii pracowały. Tryby
// z rejestru (E6-02…E6-04) przechodzą przez te same sprawdzenia bez zmian w tym pliku.
const TEST_MODES = [
  {
    name: 'puff', // napuszony: bez falowania i oddechu, o 30% grubszy
    create: (body) => ({
      sway: 0,
      breath: 0,
      girth: new Float64Array(body.chain.count).fill(1.3),
      enter() {},
      update() {},
      exit() {},
    }),
  },
  {
    name: 'wiggle', // taniec: fala boczna wzdłuż ciała, puls grubości, wzrok w bok
    create(body, config) {
      const { chain, axis, masses } = body;
      const girth = new Float64Array(chain.count).fill(1);
      return {
        sway: 0.3,
        breath: 1,
        girth,
        enter() {
          body.lookAt(axis.headX + axis.normX * axis.length, axis.headY + axis.normY * axis.length);
        },
        update(dt, weight) {
          const v = chain.velocities;
          for (let i = 0; i < chain.count; i += 1) {
            const phase = TAU * (1.5 * body.time() - i / (chain.count - 1));
            const push = (weight * 0.12 * axis.length * config.spine.anchorStiffness * Math.sin(phase)) / masses[i];
            v[2 * i] += axis.normX * push * dt;
            v[2 * i + 1] += axis.normY * push * dt;
            girth[i] = 1 + 0.15 * Math.sin(phase);
          }
        },
        exit() {},
      };
    },
  },
  {
    name: 'roam', // wędrówka: co 0,8 s ślizg w losową stronę; chudszy, ciszej faluje
    create(body) {
      let next = 0;
      return {
        sway: 0.6,
        breath: 1,
        girth: new Float64Array(body.chain.count).fill(0.85),
        enter() {
          next = body.time();
        },
        update(dt, weight) {
          if (body.time() < next) return;
          next = body.time() + 0.8;
          const angle = body.random() * TAU;
          const speed = weight * 1.2 * body.axis.length;
          body.anchor.kick(Math.cos(angle) * speed, Math.sin(angle) * speed);
        },
        exit() {},
      };
    },
  },
];
const ALL_BEHAVIORS = Object.freeze([...BEHAVIORS, ...TEST_MODES]);
// Tryby z rejestru poza spoczynkiem — każdy dostaje własne pary przełączeń w ruchu.
const REGISTRY_MODES = BEHAVIORS.map(({ name }) => name).filter((name) => name !== 'idle');
// Przełączenie natychmiastowe — wzorzec skoku, który przejście ma usuwać.
const INSTANT_SWITCH = { ...CREATURE_CONFIG, behaviors: { blendS: 0 } };

/** Scena testów zachowań: kartka i pas obok niej (jak u hosta), w jednostkach rysunku. */
function sceneOf(drawing, axisLength) {
  return {
    minX: -0.3 * axisLength,
    minY: -0.3 * axisLength,
    maxX: drawing.width + 0.3 * axisLength,
    maxY: drawing.height + 0.3 * axisLength,
  };
}

/**
 * Stworek z menedżerem zachowań (rejestr i tryby testowe) i oczami; scena — sceneOf. Błędy trybów
 * nie idą do konsoli, tylko do `errors`: menedżer łapie je i wraca do spoczynku, więc bez tej listy
 * zepsuty tryb przeszedłby sprawdzenia jako spokojny stworek.
 */
function behaving(description, drawing, config, seed) {
  const scene = sceneOf(drawing, description.axis.length);
  const rig = createRig(description, config);
  rig.setBounds(scene.minX, scene.minY, scene.maxX, scene.maxY);
  const eyes = createEyes(description, rig, config, { random: seeded(seed), gazeRandom: seeded(seed + 1) });
  const errors = [];
  const manager = createBehaviorManager({
    rig,
    eyes,
    description,
    behaviors: ALL_BEHAVIORS,
    config,
    random: seeded(seed + 2),
    log: { error: (context, detail) => errors.push(`${context}: ${detail?.message ?? detail}`) },
  });
  return {
    rig,
    manager,
    errors,
    eyes,
    frame() {
      rig.update(FRAME_MS, manager.step);
      rig.pose();
      eyes.update(rig.time());
    },
  };
}

/**
 * Przełączenie from → to w ruchu — 10 klatek po szturchnięciu przesuwającym w bok tułowia — u jednego
 * z dwóch identycznych stworków; drugi (bliźniak) zostaje w trybie from. Wyniki w ułamkach osi:
 * first — rozjazd tuszu w pierwszej klatce po przełączeniu, twinStep — krok klatki bliźniaka w tej
 * klatce, growth — największy przyrost rozjazdu na klatkę w ciągu `framesAfter` klatek; errors —
 * błędy trybów z dziennika obu stworków.
 */
function switchInMotion(description, drawing, config, from, to, framesAfter) {
  const axisLength = description.axis.length;
  const moved = behaving(description, drawing, config, 21);
  const twin = behaving(description, drawing, config, 21);
  const twinBefore = twin.rig.strokes.map(({ points }) => Float64Array.from(points));
  let first = 0;
  let twinStep = 0;
  let growth = 0;
  let gap = 0;
  let finite = true;
  for (let frame = 0; frame < 160 + framesAfter; frame += 1) {
    for (const creature of [moved, twin]) {
      if (frame === 60) creature.manager.select(from);
      if (frame === 150) {
        const [x, y] = pickInk(creature.rig, description, 0.5);
        creature.rig.poke(x, y, 0, 'push');
      }
    }
    if (frame === 160) moved.manager.select(to);
    twin.rig.strokes.forEach(({ points }, s) => twinBefore[s].set(points));
    moved.frame();
    twin.frame();
    if (frame < 160) continue;
    let now = 0;
    for (let s = 0; s < moved.rig.strokes.length; s += 1) {
      const p = moved.rig.strokes[s].points;
      const q = twin.rig.strokes[s].points;
      const before = twinBefore[s];
      for (let i = 0; i < p.length; i += 2) {
        if (!Number.isFinite(p[i] + p[i + 1])) finite = false;
        now = Math.max(now, Math.hypot(p[i] - q[i], p[i + 1] - q[i + 1]) / axisLength);
        if (frame === 160) twinStep = Math.max(twinStep, Math.hypot(q[i] - before[i], q[i + 1] - before[i + 1]) / axisLength);
      }
    }
    if (frame === 160) first = now;
    growth = Math.max(growth, now - gap);
    gap = now;
  }
  return { first, twinStep, growth, finite, errors: [...moved.errors, ...twin.errors] };
}

// Mnożnik grubości trybu na górnej granicy widełek (K-4, squashStretch.maxScale) — najgrubszy stworek,
// jakiego może chcieć tryb. Przed wspólnym limitem grubości (E6-04) tusz rozciągał się przy nim w serii
// kopnięć do ×7,9, a seria stuknięć wypychała go za scenę do 34% osi; progi są te same co dla ciała
// z rysunku.
const HEAVY_GIRTH = CREATURE_CONFIG.squashStretch.maxScale;
const HEAVY_LABEL = `grubość trybu ×${String(HEAVY_GIRTH).replace('.', ',')}`;

/**
 * Ruchy gwałtowne: 20 s kopnięć z pełną dozwoloną prędkością co 0,3 s w losowe węzły i strony
 * (ziarno stałe), potem 6 s powrotu. `girth` — mnożnik grubości trybu (pokrętło rig-a, K-4) przez
 * cały czas, 1 — ciało z rysunku. Wynik: największy rozciąg segmentów i zgięcie (radiany), najgorsze
 * rozciągnięcie tuszu i udział próbek ponad inkStretchNoticeable, czas do spokoju (s).
 */
function violentKicks(description, girth) {
  const axisLength = description.axis.length;
  const maxSpeed = CREATURE_CONFIG.physics.maxSpeedAxes * axisLength;
  const rig = createRig(description);
  rig.controls.girth.fill(girth);
  const random = seeded(7);
  let stretch = 0;
  let bend = 0;
  let worstInk = 0;
  let inkSamples = 0;
  let inkNoticeable = 0;
  let finite = true;
  for (let frame = 0; frame < 1200; frame += 1) {
    if (frame % 18 === 0) {
      const node = Math.floor(random() * rig.chain.count);
      const angle = random() * TAU;
      rig.chain.velocities[2 * node] = Math.cos(angle) * maxSpeed;
      rig.chain.velocities[2 * node + 1] = Math.sin(angle) * maxSpeed;
    }
    rig.update(FRAME_MS);
    rig.pose();
    const state = chainState(rig, axisLength);
    const ink = inkStretch(rig, description);
    if (!state.finite || !ink.finite) finite = false;
    stretch = Math.max(stretch, state.stretch);
    bend = Math.max(bend, state.bend);
    worstInk = Math.max(worstInk, ink.worst);
    inkSamples += ink.samples;
    inkNoticeable += ink.noticeable;
  }
  let settled = Infinity;
  for (let frame = 0; frame < 360; frame += 1) {
    rig.update(FRAME_MS);
    const state = chainState(rig, axisLength);
    if (state.offset <= LIMITS.settledOffset && state.stretch <= LIMITS.settledStretch) {
      if (settled === Infinity) settled = frame / 60;
    } else {
      settled = Infinity;
    }
  }
  return { stretch, bend, worstInk, inkShare: inkNoticeable / Math.max(inkSamples, 1), settled, finite };
}

/**
 * Brzeg sceny: seria przesuwających stuknięć prosto w ścianę — co 24 klatki przez 10 s w punkt tuszu
 * najdalej od ściany, potem 5 s spokoju — przy każdej z czterech ścian; scena jak u hosta (sceneOf).
 * `girth` jak w violentKicks. Wynik: najdalsze wyjście tuszu za scenę (ułamek osi), rozciąg segmentów
 * i zgięcie (radiany).
 */
function wallSeries(description, drawing, girth) {
  const axisLength = description.axis.length;
  const scene = sceneOf(drawing, axisLength);
  let overshoot = 0;
  let squeeze = 0;
  let bend = 0;
  let finite = true;
  for (const [wallX, wallY] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const rig = createRig(description);
    rig.controls.girth.fill(girth);
    rig.setBounds(scene.minX, scene.minY, scene.maxX, scene.maxY);
    for (let frame = 0; frame < 900; frame += 1) {
      if (frame % 24 === 0 && frame < 600) {
        // Punkt tuszu najdalej od ściany: impuls i ślizg pchają ciało prosto na nią.
        rig.pose();
        let back = Infinity;
        let tapX = 0;
        let tapY = 0;
        for (const { points } of rig.strokes) {
          for (let i = 0; i < points.length; i += 2) {
            const along = points[i] * wallX + points[i + 1] * wallY;
            if (along < back) {
              back = along;
              tapX = points[i];
              tapY = points[i + 1];
            }
          }
        }
        rig.poke(tapX, tapY, LIMITS.pokeSlopAxes * axisLength, 'push');
      }
      rig.update(FRAME_MS);
      const state = chainState(rig, axisLength);
      if (!state.finite) finite = false;
      squeeze = Math.max(squeeze, state.stretch);
      bend = Math.max(bend, state.bend);
      if (frame % 2 === 0) {
        rig.pose();
        for (const { points } of rig.strokes) {
          for (let i = 0; i < points.length; i += 2) {
            const out =
              wallX > 0
                ? points[i] - scene.maxX
                : wallX < 0
                  ? scene.minX - points[i]
                  : wallY > 0
                    ? points[i + 1] - scene.maxY
                    : scene.minY - points[i + 1];
            overshoot = Math.max(overshoot, out / axisLength);
          }
        }
      }
    }
  }
  return { overshoot, squeeze, bend, finite };
}

/**
 * Limit zgięcia rig-a przy mnożniku grubości trybu `girth`, policzony tu niezależnie od rig.js:
 * limit od obwodu (percentyl odległości tuszu od osi, maxInkFanning) podzielony przez mnożnik ponad 1,
 * najwyżej maxBendDegrees (radiany).
 */
function bendLimit(description, girth) {
  const { physics } = CREATURE_CONFIG;
  const offsets = [];
  for (const { pins } of description.strokes) for (let i = 1; i < pins.length; i += 2) offsets.push(Math.abs(pins[i]));
  offsets.sort((a, b) => a - b);
  const reach = offsets[Math.min(offsets.length - 1, Math.floor(physics.girthPercentile * offsets.length))] / description.axis.length;
  const segments = description.spine.length / 2 - 1;
  const forGirth = (physics.maxInkFanning - 1) / (2 * segments * Math.max(reach, 1e-9));
  return Math.min((physics.maxBendDegrees * Math.PI) / 180, forGirth / Math.max(1, girth));
}

const degrees = (radians) => ((radians * 180) / Math.PI).toFixed(1);
const seconds = (value) => (value === Infinity ? '>6' : value.toFixed(1));

const results = [];
function check(group, name, ok, detail) {
  results.push({ group, name, ok, detail });
}
const percent = (value, digits = 2) => `${(value * 100).toFixed(digits)}%`;

const drawings = buildDrawings();

// --- Oczy i głowa: wybór oczu na całych rysunkach (pusta lista znaczy oczy dorysowane). ---
{
  const eyeDrawings = { ...drawings, ...buildEyeDrawings(drawings) };
  const expected = {
    czworonog: { eyes: [7, 8] },
    czworonogNiski: { eyes: [7, 8], head: 'lewo' },
    czworonogPyl: { eyes: [7, 8], head: 'lewo' },
    patyczak: { eyes: [6, 7], head: 'góra' },
    waz: { eyes: [1], head: 'lewo' },
    kleks: { eyes: [1, 2], head: 'góra' },
    drobiazg: { eyes: [0] },
    bazgrol: { eyes: [] },
    poGumce: { eyes: [] },
    cetkowany: { eyes: [] },
    wielkooki: { eyes: [1, 2], pupils: [[3], [4]], head: 'góra' },
  };
  for (const [name, want] of Object.entries(expected)) {
    const description = parseDrawing(eyeDrawings[name]);
    const eyes = description.eyes.map((eye) => eye.strokeIndex);
    const pupils = description.eyes.map((eye) => eye.pupils);
    const { headX, headY, tailX, tailY } = description.axis;
    const head = Math.abs(headY - tailY) >= Math.abs(headX - tailX) ? (headY < tailY ? 'góra' : 'dół') : headX < tailX ? 'lewo' : 'prawo';
    const ok =
      JSON.stringify(eyes) === JSON.stringify(want.eyes) &&
      (!want.pupils || JSON.stringify(pupils) === JSON.stringify(want.pupils)) &&
      (!want.head || head === want.head);
    const found = eyes.length === 0 ? 'dorysowane' : `kreski ${eyes.join(', ')}`;
    check('oczy i głowa', name, ok, `oczy: ${found}${want.pupils ? `, źrenice: ${JSON.stringify(pupils)}` : ''}, głowa: ${head}`);
  }
}

for (const [name, drawing] of Object.entries(drawings)) {
  const description = parseDrawing(drawing);
  const axisLength = description.axis.length;
  const maxSpeed = CREATURE_CONFIG.physics.maxSpeedAxes * axisLength;

  // --- Ruchy łagodne: minuta spoczynku z falowaniem i oddechem. ---
  {
    const rig = createRig(description);
    const size = rig.chain.count * 2;
    const previous = new Float64Array(size);
    let amplitude = 0;
    let frameStep = 0;
    let finite = true;
    for (let frame = 0; frame < 3600; frame += 1) {
      previous.set(rig.chain.positions);
      rig.update(FRAME_MS);
      const state = chainState(rig, axisLength);
      if (!state.finite) finite = false;
      if (frame > 120) amplitude = Math.max(amplitude, state.offset);
      for (let i = 0; i < size; i += 1) frameStep = Math.max(frameStep, Math.abs(rig.chain.positions[i] - previous[i]) / axisLength);
    }
    check(
      'ruchy łagodne',
      name,
      finite && amplitude > LIMITS.restAmplitudeMin && amplitude < LIMITS.restAmplitudeMax && frameStep < LIMITS.restFrameStep,
      `amplituda ${percent(amplitude)} osi, największy krok klatki ${percent(frameStep, 3)} osi`,
    );
  }

  // --- Brak drgań w spoczynku: rysowana poza równo z czasem, a bez falowania — pełny bezruch. ---
  {
    const stepMs = CREATURE_CONFIG.physics.stepMs;
    const smooth = unevenness(description, 2 * stepMs, 1250, false) * (FRAME_MS / (2 * stepMs)) ** 2;
    const shown = unevenness(description, FRAME_MS, 1200, true);
    check(
      'brak drgań w spoczynku',
      name,
      shown < smooth * LIMITS.poseUnevenness,
      `nierówność ruchu pozy ${(shown * 1e4).toFixed(2)}e-4 osi, wzorzec bez schodków ${(smooth * 1e4).toFixed(2)}e-4`,
    );

    const calm = {
      ...CREATURE_CONFIG,
      idle: { ...CREATURE_CONFIG.idle, swayFraction: 0 },
      breathing: { ...CREATURE_CONFIG.breathing, depth: 0 },
    };
    const rig = createRig(description, calm);
    rig.chain.velocities[0] = maxSpeed * description.axis.normX;
    rig.chain.velocities[1] = maxSpeed * description.axis.normY;
    for (let frame = 0; frame < 1800; frame += 1) rig.update(FRAME_MS);
    const state = chainState(rig, axisLength);
    let speed = 0;
    for (const value of rig.chain.velocities) speed = Math.max(speed, Math.abs(value));
    check(
      'brak drgań w spoczynku (bez falowania)',
      name,
      state.offset < LIMITS.restResidue && speed / axisLength < LIMITS.restResidue,
      `30 s po impulsie: wychył ${(state.offset * 100).toExponential(1)}% osi, prędkość ${(speed / axisLength).toExponential(1)} osi/s`,
    );
  }

  // --- Ruchy gwałtowne: 20 s kopnięć z pełną dozwoloną prędkością co 0,3 s, potem powrót. ---
  {
    const kicks = violentKicks(description, 1);
    const maxBend = (CREATURE_CONFIG.physics.maxBendDegrees * Math.PI) / 180;
    check(
      'ruchy gwałtowne',
      name,
      kicks.finite &&
        kicks.stretch <= CREATURE_CONFIG.physics.stretchTolerance + 1e-9 &&
        kicks.bend <= maxBend + 1e-6 &&
        kicks.settled < LIMITS.settleSeconds,
      `rozciąg segmentów ${percent(kicks.stretch)}, zgięcie ${degrees(kicks.bend)}°, spokój po ${seconds(kicks.settled)} s`,
    );
    const inkOk = kicks.finite && kicks.worstInk < LIMITS.inkStretchMax && kicks.inkShare < LIMITS.inkStretchShare;
    const inkDetail = `największe rozciągnięcie odcinka tuszu ×${kicks.worstInk.toFixed(2)}, ponad ×${LIMITS.inkStretchNoticeable}: ${percent(kicks.inkShare)} próbek`;
    if (name === 'czworonog' || name === 'patyczak') check('długie kończyny', name, inkOk, inkDetail);
    if (name === 'drobiazg') check('rysunki rzadkie', name, inkOk, inkDetail);
    if (name === 'bazgrol' || name === 'poGumce' || name === 'stres') check('rysunki gęste i dużo kresek', name, inkOk, inkDetail);
    // Tryb najgrubszy z dozwolonych (E6-04): te same progi, a zgięcie najwyżej limit od obwodu
    // podzielony przez mnożnik.
    const heavy = violentKicks(description, HEAVY_GIRTH);
    const heavyBend = bendLimit(description, HEAVY_GIRTH);
    check(
      `${HEAVY_LABEL}: ruchy gwałtowne`,
      name,
      heavy.finite &&
        heavy.stretch <= CREATURE_CONFIG.physics.stretchTolerance + 1e-9 &&
        heavy.bend <= heavyBend + 1e-6 &&
        heavy.settled < LIMITS.settleSeconds &&
        heavy.worstInk < LIMITS.inkStretchMax &&
        heavy.inkShare < LIMITS.inkStretchShare,
      `tusz ×${heavy.worstInk.toFixed(2)} (ciało z rysunku ×${kicks.worstInk.toFixed(2)}), ponad ×${LIMITS.inkStretchNoticeable}: ${percent(heavy.inkShare)} próbek, zgięcie ${degrees(heavy.bend)}° przy limicie ${degrees(heavyBend)}° (z rysunku ${degrees(kicks.bend)}°), spokój po ${seconds(heavy.settled)} s`,
    );
  }

  if (name === 'stres') continue; // dziesięć minut i zgięcia na 20 000 punktów niczego nie dodają

  // --- Brak eksplozji energii: 10 minut z kopnięciem co 5 s; energia mierzona tuż przed kopnięciem. ---
  {
    let restEnergy = 0;
    const quiet = createRig(description);
    for (let frame = 0; frame < 3600; frame += 1) {
      quiet.update(FRAME_MS);
      if (frame > 120) restEnergy = Math.max(restEnergy, chainState(quiet, axisLength).energy);
    }
    const rig = createRig(description);
    const random = seeded(5);
    let beforeKick = 0;
    let finite = true;
    for (let frame = 0; frame < 36000; frame += 1) {
      if (frame % 300 === 0) {
        if (frame > 0) beforeKick = Math.max(beforeKick, chainState(rig, axisLength).energy);
        const node = Math.floor(random() * rig.chain.count);
        rig.chain.velocities[2 * node] += (random() - 0.5) * 2 * maxSpeed;
        rig.chain.velocities[2 * node + 1] += (random() - 0.5) * 2 * maxSpeed;
      }
      rig.update(FRAME_MS);
      if (!chainState(rig, axisLength).finite) finite = false;
    }
    check(
      'brak eksplozji energii',
      name,
      finite && beforeKick <= restEnergy * LIMITS.energyBeforeKick,
      `energia tuż przed kolejnym kopnięciem najwyżej ${(beforeKick / restEnergy).toFixed(2)}× energii spoczynku (120 kopnięć w 10 min)`,
    );
  }

  // --- Kształt zachowany przy skręcaniu: czyste zgięcie pozy o 60° i 120°, punkty daleko od osi. ---
  {
    const rig = createRig(description);
    const { chain } = rig;
    const segmentLength = axisLength / (chain.count - 1);
    const probe = { x: 0, y: 0 };
    const offset = 0.25 * axisLength;
    let jump = 0;
    let reversals = 0;
    for (const totalDegrees of [60, 120]) {
      const turn = ((totalDegrees / 180) * Math.PI) / (chain.count - 2);
      let x = chain.restPose[0];
      let y = chain.restPose[1];
      let angle = Math.atan2(description.axis.dirY, description.axis.dirX);
      for (let i = 1; i < chain.count; i += 1) {
        x += Math.cos(angle) * segmentLength;
        y += Math.sin(angle) * segmentLength;
        chain.positions[2 * i] = x;
        chain.positions[2 * i + 1] = y;
        angle += turn;
      }
      for (let node = 1; node < chain.count - 1; node += 1) {
        const s = node / (chain.count - 1);
        rig.locate(s - 1e-6, offset, probe);
        const beforeX = probe.x;
        const beforeY = probe.y;
        rig.locate(s + 1e-6, offset, probe);
        jump = Math.max(jump, Math.hypot(probe.x - beforeX, probe.y - beforeY) / axisLength);
      }
      if (totalDegrees !== 60) continue;
      // Przy zgięciu 60° tusz po obu stronach osi nie zawraca (przy 120° szerokie ciało ma prawo się fałdować).
      for (const side of [-1, 1]) {
        let previousX = 0;
        let previousY = 0;
        let stepX = 0;
        let stepY = 0;
        for (let i = 0; i <= 400; i += 1) {
          rig.locate(i / 400, side * offset, probe);
          if (i > 1 && (probe.x - previousX) * stepX + (probe.y - previousY) * stepY < 0) reversals += 1;
          stepX = probe.x - previousX;
          stepY = probe.y - previousY;
          previousX = probe.x;
          previousY = probe.y;
        }
      }
    }
    check(
      'kształt zachowany przy skręcaniu',
      name,
      jump < LIMITS.bendJump && reversals === 0,
      `skok pozy przy węźle ${(jump * 100).toExponential(1)}% osi, zawrócenia tuszu przy 60°: ${reversals}`,
    );
  }

  // --- Szturchnięcie (E6-00): trafienie w sylwetkę na całym rysunku. ---
  {
    const rig = createRig(description);
    let inkMisses = 0;
    let inkTotal = 0;
    for (const { points } of description.strokes) {
      for (let i = 0; i < points.length; i += 2) {
        inkTotal += 1;
        if (!rig.poke(points[i], points[i + 1], 0)) inkMisses += 1;
        rig.chain.velocities.fill(0); // sprawdzamy samo trafienie, bez ruchu
      }
    }
    const { minX, minY, maxX, maxY, diag } = description.bounds;
    const away = LIMITS.pokeFarFraction * diag;
    let farHits = 0;
    for (const [x, y] of [
      [minX - away, minY - away],
      [maxX + away, minY - away],
      [minX - away, maxY + away],
      [maxX + away, maxY + away],
    ]) {
      if (rig.poke(x, y, 0)) farHits += 1;
    }
    check(
      'szturchnięcie: trafienie',
      name,
      inkMisses === 0 && farHits === 0,
      `pudła na tuszu: ${inkMisses}/${inkTotal}, trafienia daleko od tuszu: ${farHits}/4`,
    );
  }

  // --- Szturchnięcie w bok tułowia: widoczny odskok, limity geometrii i powrót do rysunku. ---
  {
    const rig = createRig(description);
    for (let frame = 0; frame < 60; frame += 1) rig.update(FRAME_MS);
    const [x, y] = pickInk(rig, description, 0.5);
    const hit = rig.poke(x, y, 0);
    let peak = 0;
    let squeeze = 0;
    let bend = 0;
    let worstInk = 0;
    let finite = true;
    let settled = Infinity;
    for (let frame = 0; frame < 360; frame += 1) {
      rig.update(FRAME_MS);
      rig.pose();
      const state = chainState(rig, axisLength);
      const ink = inkStretch(rig, description);
      if (!state.finite || !ink.finite) finite = false;
      peak = Math.max(peak, state.offset);
      squeeze = Math.max(squeeze, state.stretch);
      bend = Math.max(bend, state.bend);
      worstInk = Math.max(worstInk, ink.worst);
      if (state.offset <= LIMITS.settledOffset && state.stretch <= LIMITS.settledStretch) {
        if (settled === Infinity) settled = frame / 60;
      } else {
        settled = Infinity;
      }
    }
    const maxBend = (CREATURE_CONFIG.physics.maxBendDegrees * Math.PI) / 180;
    check(
      'szturchnięcie: odskok i powrót',
      name,
      hit &&
        finite &&
        peak >= LIMITS.pokeOffsetMin &&
        peak <= LIMITS.pokeOffsetMax &&
        squeeze <= CREATURE_CONFIG.physics.stretchTolerance + 1e-9 &&
        bend <= maxBend + 1e-6 &&
        worstInk < LIMITS.inkStretchMax &&
        settled < LIMITS.settleSeconds,
      `odskok ${percent(peak, 1)} osi, ściśnięcie segmentu ${percent(squeeze, 1)}, zgięcie ${((bend * 180) / Math.PI).toFixed(1)}°, tusz ×${worstInk.toFixed(2)}, spokój po ${settled === Infinity ? '>6' : settled.toFixed(1)} s`,
    );
  }

  // --- Seria szybkich stuknięć: 30 stuknięć w 3 s w widoczny tusz bieżącej pozy. ---
  {
    const rig = createRig(description);
    const random = seeded(11);
    let hits = 0;
    let squeeze = 0;
    let bend = 0;
    let worstInk = 0;
    let finite = true;
    for (let frame = 0; frame < 180; frame += 1) {
      if (frame % 6 === 0) {
        rig.pose();
        const stroke = rig.strokes[Math.floor(random() * rig.strokes.length)].points;
        const point = 2 * Math.floor((random() * stroke.length) / 2);
        if (rig.poke(stroke[point], stroke[point + 1], LIMITS.pokeSlopAxes * axisLength)) hits += 1;
      }
      rig.update(FRAME_MS);
      rig.pose();
      const state = chainState(rig, axisLength);
      const ink = inkStretch(rig, description);
      if (!state.finite || !ink.finite) finite = false;
      squeeze = Math.max(squeeze, state.stretch);
      bend = Math.max(bend, state.bend);
      worstInk = Math.max(worstInk, ink.worst);
    }
    let settled = Infinity;
    for (let frame = 0; frame < 360; frame += 1) {
      rig.update(FRAME_MS);
      const state = chainState(rig, axisLength);
      if (state.offset <= LIMITS.settledOffset && state.stretch <= LIMITS.settledStretch) {
        if (settled === Infinity) settled = frame / 60;
      } else {
        settled = Infinity;
      }
    }
    const maxBend = (CREATURE_CONFIG.physics.maxBendDegrees * Math.PI) / 180;
    check(
      'szturchnięcie: seria stuknięć',
      name,
      finite &&
        hits === 30 &&
        squeeze <= CREATURE_CONFIG.physics.stretchTolerance + 1e-9 &&
        bend <= maxBend + 1e-6 &&
        worstInk < LIMITS.inkStretchMax &&
        settled < LIMITS.settleSeconds,
      `trafienia ${hits}/30, rozciąg segmentów ${percent(squeeze, 1)}, zgięcie ${((bend * 180) / Math.PI).toFixed(1)}°, tusz ×${worstInk.toFixed(2)}, spokój po ${settled === Infinity ? '>6' : settled.toFixed(1)} s`,
    );
  }

  // --- Odruch mrugania: stuknięcie przy głowie zamyka oczy od razu, w ogon wydłużonego ciała — nie. ---
  {
    const blinkAfterPoke = (s) => {
      const rig = createRig(description);
      // Zwykłe mrugnięcia dopiero po ~5,5 s — w oknie pomiaru mruga tylko odruch.
      const eyes = createEyes(description, rig, CREATURE_CONFIG, { random: () => 0.999, gazeRandom: () => 0.999 });
      for (let frame = 0; frame < 60; frame += 1) {
        rig.update(FRAME_MS);
        eyes.update(rig.time());
      }
      const [x, y] = pickInk(rig, description, s);
      const start = rig.time();
      rig.poke(x, y, 0);
      for (let frame = 0; frame < 120; frame += 1) {
        rig.update(FRAME_MS);
        eyes.update(rig.time());
        if (eyes.eyes[0].openness < 1) return rig.time() - start;
      }
      return Infinity;
    };
    const head = blinkAfterPoke(0.05);
    const tail = blinkAfterPoke(0.95);
    const show = (seconds) => (seconds === Infinity ? 'brak' : `po ${Math.round(seconds * 1000)} ms`);
    // Krótkie albo okrągłe ciało odskakuje w całości (zasięg impulsu rośnie z obwodem), więc
    // stuknięcie w ogon szarpie też głową — tam mrugnięcie jest poprawną reakcją.
    const elongated = description.axis.elongation >= LIMITS.blinkTailElongation;
    check(
      'szturchnięcie: odruch mrugania',
      name,
      head < LIMITS.blinkReflexSeconds && (!elongated || tail === Infinity),
      `głowa: mrugnięcie ${show(head)}, ogon: ${show(tail)}${elongated ? '' : ' (ciało krótkie — dowolnie)'}`,
    );
  }

  // Przesunięcie stworka względem rysunku: przesunięcie pozy spoczynkowej (ruchomej kotwicy, D-20).
  const offsetOf = (rig) => [
    rig.chain.restPose[0] - description.spine[0],
    rig.chain.restPose[1] - description.spine[1],
  ];
  const maxBend = (CREATURE_CONFIG.physics.maxBendDegrees * Math.PI) / 180;

  // --- Szturchnięcie przesuwające: droga, limity w ślizgu, spokój i powrót do kształtu z rysunku. ---
  {
    const rig = createRig(description);
    for (let frame = 0; frame < 60; frame += 1) rig.update(FRAME_MS);
    const [x, y] = pickInk(rig, description, 0.5);
    const hit = rig.poke(x, y, 0, 'push');
    let squeeze = 0;
    let bend = 0;
    let worstInk = 0;
    let finite = true;
    let settled = Infinity;
    for (let frame = 0; frame < 360; frame += 1) {
      rig.update(FRAME_MS);
      rig.pose();
      const state = chainState(rig, axisLength); // względem przesuniętej pozy spoczynkowej
      const ink = inkStretch(rig, description);
      if (!state.finite || !ink.finite) finite = false;
      squeeze = Math.max(squeeze, state.stretch);
      bend = Math.max(bend, state.bend);
      worstInk = Math.max(worstInk, ink.worst);
      if (state.offset <= LIMITS.settledOffset && state.stretch <= LIMITS.settledStretch) {
        if (settled === Infinity) settled = frame / 60;
      } else {
        settled = Infinity;
      }
    }
    const travel = Math.hypot(...offsetOf(rig)) / axisLength;
    // Bez falowania i oddechu: po 30 s stworek stoi dokładnie w kształcie rysunku, tylko gdzie indziej.
    const calm = {
      ...CREATURE_CONFIG,
      idle: { ...CREATURE_CONFIG.idle, swayFraction: 0 },
      breathing: { ...CREATURE_CONFIG.breathing, depth: 0 },
    };
    const still = createRig(description, calm);
    still.poke(x, y, LIMITS.pokeSlopAxes * axisLength, 'push');
    for (let frame = 0; frame < 1800; frame += 1) still.update(FRAME_MS);
    still.pose();
    const [dx, dy] = offsetOf(still);
    let residue = 0;
    for (let s = 0; s < still.strokes.length; s += 1) {
      const now = still.strokes[s].points;
      const drawn = description.strokes[s].points;
      for (let i = 0; i < drawn.length; i += 2) {
        residue = Math.max(residue, Math.hypot(now[i] - drawn[i] - dx, now[i + 1] - drawn[i + 1] - dy));
      }
    }
    residue /= axisLength;
    check(
      'szturchnięcie przesuwające',
      name,
      hit &&
        finite &&
        travel >= LIMITS.glideTravelMin &&
        travel <= LIMITS.glideTravelMax &&
        squeeze <= CREATURE_CONFIG.physics.stretchTolerance + 1e-9 &&
        bend <= maxBend + 1e-6 &&
        worstInk < LIMITS.inkStretchMax &&
        settled < LIMITS.settleSeconds &&
        Math.hypot(dx, dy) > 0 &&
        residue < LIMITS.restResidue,
      `droga ${percent(travel, 0)} osi, zgięcie ${((bend * 180) / Math.PI).toFixed(1)}°, tusz ×${worstInk.toFixed(2)}, spokój po ${settled === Infinity ? '>6' : settled.toFixed(1)} s, kształt rysunku w nowym miejscu z dokładnością ${residue.toExponential(0)} osi`,
    );
  }

  // --- Brzeg sceny: seria przesuwających stuknięć prosto w ścianę, cztery ściany. ---
  {
    const wall = wallSeries(description, drawing, 1);
    check(
      'szturchnięcie przesuwające: brzeg sceny',
      name,
      wall.finite &&
        wall.overshoot <= LIMITS.wallOvershootAxes &&
        wall.squeeze <= CREATURE_CONFIG.physics.stretchTolerance + 1e-9 &&
        wall.bend <= maxBend + 1e-6,
      `tusz za sceną najwyżej ${percent(wall.overshoot, 1)} osi, rozciąg segmentów ${percent(wall.squeeze, 1)}, zgięcie ${degrees(wall.bend)}°`,
    );
    const heavy = wallSeries(description, drawing, HEAVY_GIRTH);
    check(
      `${HEAVY_LABEL}: brzeg sceny`,
      name,
      heavy.finite &&
        heavy.overshoot <= LIMITS.wallOvershootAxes &&
        heavy.squeeze <= CREATURE_CONFIG.physics.stretchTolerance + 1e-9 &&
        heavy.bend <= bendLimit(description, HEAVY_GIRTH) + 1e-6,
      `tusz za sceną najwyżej ${percent(heavy.overshoot, 1)} osi (ciało z rysunku ${percent(wall.overshoot, 1)}), rozciąg segmentów ${percent(heavy.squeeze, 1)}, zgięcie ${degrees(heavy.bend)}°`,
    );
  }

  // --- Oczy w ślizgu: wzrok w stronę ślizgu; stuknięcie w ogon wydłużonego ciała nie mruga. ---
  {
    const rig = createRig(description);
    const eyes = createEyes(description, rig, CREATURE_CONFIG, { random: () => 0.999, gazeRandom: () => 0.999 });
    for (let frame = 0; frame < 60; frame += 1) {
      rig.update(FRAME_MS);
      eyes.update(rig.time());
    }
    const [x, y] = pickInk(rig, description, 0.95);
    const [startX, startY] = offsetOf(rig);
    rig.poke(x, y, 0, 'push');
    let blinked = false;
    let follow = 0;
    for (let frame = 0; frame < 120; frame += 1) {
      rig.update(FRAME_MS);
      eyes.update(rig.time());
      if (eyes.eyes[0].openness < 1) blinked = true;
      // Kierunek ślizgu od stuknięcia i spojrzenie (ułamek pełnego wychylenia) wzdłuż niego.
      const [offsetX, offsetY] = offsetOf(rig);
      const glide = Math.hypot(offsetX - startX, offsetY - startY);
      const { lookX, lookY, travel } = eyes.eyes[0];
      if (glide > 0 && travel > 0) {
        follow = Math.max(follow, ((offsetX - startX) * lookX + (offsetY - startY) * lookY) / (glide * travel));
      }
    }
    const elongated = description.axis.elongation >= LIMITS.blinkTailElongation;
    check(
      'szturchnięcie przesuwające: oczy',
      name,
      follow >= LIMITS.glideGazeMin && (!elongated || !blinked),
      `wzrok wzdłuż ślizgu do ${percent(follow, 0)} pełnego wychylenia, mrugnięcie po stuknięciu w ogon: ${blinked ? 'tak' : 'nie'}${elongated ? '' : ' (ciało krótkie — dowolnie)'}`,
    );
  }

  // --- Zachowania (E6-01): przełączenie trybu w ruchu — bez skoku pozy, zmiana rozłożona na przejście. ---
  {
    let jump = 0; // rozjazd w pierwszej klatce między trybami o stałych poziomach
    let instantJump = Infinity; // to samo przy przełączeniu natychmiastowym — dowód, że pomiar widzi skok
    let pulse = 0; // wyjście z trybu pulsującego: rozjazd w pierwszej klatce jako ułamek kroku bliźniaka
    let spread = 0; // przejście poziomów: najszybsza klatka jako ułamek całej zmiany
    let finite = true;
    const errors = [];
    for (const [from, to] of [
      ['idle', 'puff'],
      ['puff', 'idle'],
      ['puff', 'roam'],
      ['roam', 'idle'],
      ['idle', 'wiggle'],
      ['puff', 'wiggle'],
      ['wiggle', 'roam'],
      ['wiggle', 'idle'],
      // Każdy tryb z rejestru: wejście z trybu o stałych poziomach i z tańca, wyjście do spoczynku.
      ...REGISTRY_MODES.flatMap((mode) => [
        ['idle', mode],
        ['puff', mode],
        ['wiggle', mode],
        [mode, 'idle'],
      ]),
    ]) {
      const smooth = switchInMotion(description, drawing, CREATURE_CONFIG, from, to, 60);
      if (!smooth.finite) finite = false;
      errors.push(...smooth.errors);
      // Wyjście z trybu, którego poziomy mogą zmieniać się w każdym kroku: poza ciągła, ale ruch
      // tego kroku zamiera w migawce — miarą jest krok klatki bliźniaka.
      if (from === 'wiggle' || REGISTRY_MODES.includes(from)) {
        pulse = Math.max(pulse, smooth.first / smooth.twinStep);
        continue;
      }
      jump = Math.max(jump, smooth.first);
      // Same poziomy i grubość, bez sił: cała zmiana to skok przełączenia natychmiastowego.
      if (to === 'puff' || (from === 'puff' && to === 'idle')) {
        const instant = switchInMotion(description, drawing, INSTANT_SWITCH, from, to, 1);
        instantJump = Math.min(instantJump, instant.first);
        spread = Math.max(spread, smooth.growth / instant.first);
      }
    }
    check(
      'zachowania: przełączenie w ruchu',
      name,
      finite &&
        errors.length === 0 &&
        jump <= LIMITS.switchJump &&
        instantJump > LIMITS.switchJump &&
        pulse <= LIMITS.switchPulseShare &&
        spread <= LIMITS.switchSpread,
      `skok w chwili przełączenia ${percent(jump, 3)} osi (natychmiastowe: od ${percent(instantJump, 1)}), wyjście z pulsu ${pulse.toFixed(2)} kroku klatki, najszybsza klatka przejścia ${percent(spread, 1)} zmiany${errors.length ? `; BŁĘDY TRYBÓW: ${errors.length}, pierwszy — ${errors[0]}` : ''}`,
    );
  }

  // --- Zachowania (E6-01): szybkie wielokrotne przełączanie — 20 s losowych trybów co 0,1–0,6 s ze stuknięciami. ---
  {
    const creature = behaving(description, drawing, CREATURE_CONFIG, 31);
    const { rig, manager } = creature;
    const { limits } = rig.anchor;
    const scene = {
      minX: -0.3 * axisLength,
      minY: -0.3 * axisLength,
      maxX: drawing.width + 0.3 * axisLength,
      maxY: drawing.height + 0.3 * axisLength,
    };
    const random = seeded(41);
    let nextSwitch = 30;
    let switches = 0;
    let pokes = 0;
    let squeeze = 0;
    let bend = 0;
    let worstInk = 0;
    let overshoot = 0;
    let anchored = true;
    let finite = true;
    for (let frame = 0; frame < 1200; frame += 1) {
      if (frame >= nextSwitch) {
        // Liczymy tylko prawdziwe zmiany: wybór trybu, który już trwa, niczego nie przełącza.
        const before = manager.current();
        manager.select(ALL_BEHAVIORS[Math.floor(random() * ALL_BEHAVIORS.length)].name);
        if (manager.current() !== before) switches += 1;
        nextSwitch = frame + 6 + Math.floor(random() * 30);
      }
      if (frame % 40 === 20) {
        const stroke = rig.strokes[Math.floor(random() * rig.strokes.length)].points;
        const point = 2 * Math.floor((random() * stroke.length) / 2);
        const mode = Math.floor(frame / 40) % 2 === 0 ? 'spring' : 'push';
        if (rig.poke(stroke[point], stroke[point + 1], LIMITS.pokeSlopAxes * axisLength, mode)) pokes += 1;
      }
      creature.frame();
      const state = chainState(rig, axisLength);
      const ink = inkStretch(rig, description);
      if (!state.finite || !ink.finite) finite = false;
      squeeze = Math.max(squeeze, state.stretch);
      bend = Math.max(bend, state.bend);
      worstInk = Math.max(worstInk, ink.worst);
      const offsetX = rig.anchor.offsetX();
      const offsetY = rig.anchor.offsetY();
      if (offsetX < limits.lowX || offsetX > limits.highX || offsetY < limits.lowY || offsetY > limits.highY) anchored = false;
      // Tusz za sceną tylko do wglądu: brzeg działa na kotwicę, nie na ciało (§7.2, E6-02).
      for (const { points } of rig.strokes) {
        for (let i = 0; i < points.length; i += 2) {
          const out = Math.max(scene.minX - points[i], points[i] - scene.maxX, scene.minY - points[i + 1], points[i + 1] - scene.maxY);
          overshoot = Math.max(overshoot, out / axisLength);
        }
      }
    }
    manager.select('idle');
    let settled = Infinity;
    for (let frame = 0; frame < 360; frame += 1) {
      creature.frame();
      const state = chainState(rig, axisLength);
      if (state.offset <= LIMITS.settledOffset && state.stretch <= LIMITS.settledStretch) {
        if (settled === Infinity) settled = frame / 60;
      } else {
        settled = Infinity;
      }
    }
    const { controls } = rig;
    const rest = controls.sway === 1 && controls.breath === 1 && controls.girth.every((value) => value === 1);
    const { errors } = creature;
    check(
      'zachowania: szybkie przełączanie',
      name,
      finite &&
        errors.length === 0 &&
        anchored &&
        squeeze <= CREATURE_CONFIG.physics.stretchTolerance + 1e-9 &&
        bend <= maxBend + 1e-6 &&
        worstInk < LIMITS.inkStretchMax &&
        settled < LIMITS.settleSeconds &&
        rest,
      `przełączeń ${switches}, stuknięć ${pokes}; rozciąg ${percent(squeeze, 1)}, zgięcie ${((bend * 180) / Math.PI).toFixed(1)}°, tusz ×${worstInk.toFixed(2)}, kotwica ${anchored ? 'w scenie' : 'POZA SCENĄ'}, spokój po ${settled === Infinity ? '>6' : settled.toFixed(1)} s, pokrętła spoczynku ${rest ? 'dokładnie 1' : 'ZŁE'} (tusz za sceną do ${percent(overshoot, 1)} osi, §7.2)${errors.length ? `; BŁĘDY TRYBÓW: ${errors.length}, pierwszy — ${errors[0]}` : ''}`,
    );
  }

  // --- Odkrywca (E6-02): minuta zwiedzania sceny — wyprawy, granice, limity geometrii, gładkość, wzrok bez odruchu. ---
  {
    const creature = behaving(description, drawing, CREATURE_CONFIG, 51);
    const { rig, manager, errors } = creature;
    const { limits } = rig.anchor;
    const scene = sceneOf(drawing, axisLength);
    for (let frame = 0; frame < 60; frame += 1) creature.frame();
    manager.select('explorer');
    let lastX = rig.anchor.offsetX();
    let lastY = rig.anchor.offsetY();
    let path = 0;
    let trips = 0;
    let moving = false;
    let lowX = lastX;
    let highX = lastX;
    let lowY = lastY;
    let highY = lastY;
    let margin = Infinity;
    let overshoot = 0;
    let squeeze = 0;
    let bend = 0;
    let worstInk = 0;
    let jump = 0;
    let jolt = 0;
    let finite = true;
    const v = rig.chain.velocities;
    let headX = v[0];
    let headY = v[1];
    const before = rig.strokes.map(({ points }) => Float64Array.from(points));
    for (let frame = 0; frame < 3600; frame += 1) {
      rig.strokes.forEach(({ points }, s) => before[s].set(points));
      creature.frame();
      const x = rig.anchor.offsetX();
      const y = rig.anchor.offsetY();
      path += Math.hypot(x - lastX, y - lastY);
      lastX = x;
      lastY = y;
      lowX = Math.min(lowX, x);
      highX = Math.max(highX, x);
      lowY = Math.min(lowY, y);
      highY = Math.max(highY, y);
      margin = Math.min(margin, x - limits.lowX, limits.highX - x, y - limits.lowY, limits.highY - y);
      const now = rig.anchor.moving();
      if (moving && !now) trips += 1;
      moving = now;
      const state = chainState(rig, axisLength);
      const ink = inkStretch(rig, description);
      if (!state.finite || !ink.finite) finite = false;
      squeeze = Math.max(squeeze, state.stretch);
      bend = Math.max(bend, state.bend);
      worstInk = Math.max(worstInk, ink.worst);
      // Szarpnięcie głowy: zmiana prędkości węzła głowy na sekundę między klatkami — to ją oczy
      // biorą za wstrząs i mrugają odruchowo (blinking.startleAccelAxes).
      jolt = Math.max(jolt, Math.hypot(v[0] - headX, v[1] - headY) / (FRAME_MS / 1000) / axisLength);
      headX = v[0];
      headY = v[1];
      for (let s = 0; s < rig.strokes.length; s += 1) {
        const p = rig.strokes[s].points;
        const q = before[s];
        for (let i = 0; i < p.length; i += 2) {
          jump = Math.max(jump, Math.hypot(p[i] - q[i], p[i + 1] - q[i + 1]) / axisLength);
          const out = Math.max(scene.minX - p[i], p[i] - scene.maxX, scene.minY - p[i + 1], p[i + 1] - scene.maxY);
          overshoot = Math.max(overshoot, out / axisLength);
        }
      }
    }
    // Pokrycie wzdłuż dłuższego boku zakresu kotwicy: połowa zakresu, ale nie więcej niż kilka osi —
    // maleńki stworek w wielkiej scenie nie obejdzie jej w minutę.
    const wide = limits.highX - limits.lowX >= limits.highY - limits.lowY;
    const visited = (wide ? highX - lowX : highY - lowY) / axisLength;
    const room = (wide ? limits.highX - limits.lowX : limits.highY - limits.lowY) / axisLength;
    const needed = Math.min(LIMITS.explorerCoverage * room, LIMITS.explorerCoverageAxes);
    manager.select('idle');
    let settled = Infinity;
    for (let frame = 0; frame < 360; frame += 1) {
      creature.frame();
      const state = chainState(rig, axisLength);
      if (state.offset <= LIMITS.settledOffset && state.stretch <= LIMITS.settledStretch) {
        if (settled === Infinity) settled = frame / 60;
      } else {
        settled = Infinity;
      }
    }
    const startle = CREATURE_CONFIG.blinking.startleAccelAxes;
    check(
      'odkrywca: zwiedzanie sceny',
      name,
      finite &&
        errors.length === 0 &&
        trips >= LIMITS.explorerTripsMin &&
        visited >= needed &&
        margin >= LIMITS.explorerEdgeShare * CREATURE_CONFIG.walk.edgeInsetAxes * axisLength &&
        overshoot <= LIMITS.explorerOvershootAxes &&
        squeeze <= CREATURE_CONFIG.physics.stretchTolerance + 1e-9 &&
        bend <= maxBend + 1e-6 &&
        worstInk < LIMITS.inkStretchMax &&
        jump <= LIMITS.explorerFrameStep &&
        jolt <= LIMITS.explorerJoltShare * startle &&
        settled < LIMITS.settleSeconds,
      `wypraw ${trips}, droga ${(path / axisLength).toFixed(1)} osi, zwiedzone ${visited.toFixed(2)} z ${room.toFixed(2)} osi, zapas od granicy ${(margin / axisLength).toFixed(3)} osi, tusz za sceną ${percent(overshoot, 1)} osi; rozciąg ${percent(squeeze, 1)}, zgięcie ${((bend * 180) / Math.PI).toFixed(1)}°, tusz ×${worstInk.toFixed(2)}, krok klatki ${percent(jump, 2)} osi, szarpnięcie głowy ${jolt.toFixed(1)} osi/s² (odruch od ${startle}), spokój po ${settled === Infinity ? '>6' : settled.toFixed(1)} s${errors.length ? `; BŁĘDY TRYBÓW: ${errors.length}, pierwszy — ${errors[0]}` : ''}`,
    );
  }

  // --- Odkrywca (E6-02): szturchnięcie przesuwające w marszu — ster puszczony, potem zwiedzanie dalej. ---
  {
    const creature = behaving(description, drawing, CREATURE_CONFIG, 53);
    const { rig, manager, errors } = creature;
    const { limits } = rig.anchor;
    const speedOf = () => Math.hypot(rig.anchor.velocityX(), rig.anchor.velocityY()) / axisLength;
    manager.select('explorer');
    for (let frame = 0; frame < 600 && speedOf() < LIMITS.explorerWalkSpeed; frame += 1) creature.frame();
    const walking = speedOf();
    const [x, y] = pickInk(rig, description, 0.5);
    const hit = rig.poke(x, y, 0, 'push');
    // Krok po kroku fizyki: bez sterowania prędkość kotwicy gaśnie samym tarciem (anchor.js), aż do
    // ściany albo zatrzymania. Każda inna zmiana to ster, który walczy ze szturchnięciem.
    const decay = 1 / (1 + (CREATURE_CONFIG.anchor.friction * CREATURE_CONFIG.physics.stepMs) / 1000);
    let vx = rig.anchor.velocityX();
    let vy = rig.anchor.velocityY();
    let freeSteps = 0;
    let fought = 0;
    for (let step = 0; step < 60; step += 1) {
      rig.update(CREATURE_CONFIG.physics.stepMs, manager.step); // dokładnie jeden krok fizyki
      const ox = rig.anchor.offsetX();
      const oy = rig.anchor.offsetY();
      if (ox <= limits.lowX || ox >= limits.highX || oy <= limits.lowY || oy >= limits.highY) break;
      const expectX = vx * decay;
      const expectY = vy * decay;
      vx = rig.anchor.velocityX();
      vy = rig.anchor.velocityY();
      if (vx === 0 && vy === 0) break;
      fought = Math.max(fought, Math.hypot(vx - expectX, vy - expectY) / axisLength);
      freeSteps += 1;
    }
    // Potem stworek staje, odpoczywa, rozgląda się i rusza na kolejną wyprawę.
    let stopped = -1;
    let resumed = -1;
    for (let frame = 0; frame < 600 && resumed < 0; frame += 1) {
      creature.frame();
      if (stopped < 0 && !rig.anchor.moving()) stopped = frame;
      else if (stopped >= 0 && rig.anchor.moving()) resumed = frame;
    }
    check(
      'odkrywca: szturchnięcie w marszu',
      name,
      walking >= LIMITS.explorerWalkSpeed &&
        hit &&
        freeSteps >= LIMITS.explorerFreeSteps &&
        fought < 1e-9 &&
        resumed > 0 &&
        errors.length === 0,
      `marsz ${walking.toFixed(2)} osi/s, stuknięcie ${hit ? 'trafione' : 'CHYBIONE'}, ślizg bez sterowania przez ${freeSteps} kroków fizyki (odchyłka od samego tarcia ${fought.toExponential(0)} osi/s), znów w drodze ${resumed > 0 ? `${((resumed - stopped) / 60).toFixed(1)} s po zatrzymaniu` : 'NIE'}${errors.length ? `; BŁĘDY TRYBÓW: ${errors.length}, pierwszy — ${errors[0]}` : ''}`,
    );
  }
  // Podążanie (E6-03): ten punkt stworka — środek osi z rysunku — idzie do wskazanego miejsca
  // (follower.js); stoi, gdy punkt jest najwyżej reach + start od niego.
  const midX = (description.axis.headX + description.axis.tailX) / 2;
  const midY = (description.axis.headY + description.axis.tailY) / 2;
  const gapOf = (rig, x, y) => Math.hypot(x - midX - rig.anchor.offsetX(), y - midY - rig.anchor.offsetY()) / axisLength;
  const restartAxes = CREATURE_CONFIG.follower.reachAxes + CREATURE_CONFIG.follower.startAxes;
  const nearAxes = restartAxes + 2 * CREATURE_CONFIG.walk.arriveAxes;
  const inset = CREATURE_CONFIG.walk.edgeInsetAxes * axisLength;
  const startle = CREATURE_CONFIG.blinking.startleAccelAxes;

  // --- Podążanie (E6-03): minuta kursora po scenie — dojście, granice, limity geometrii, gładkość, wzrok na punkcie. ---
  {
    const creature = behaving(description, drawing, CREATURE_CONFIG, 61);
    const { rig, manager, errors, eyes } = creature;
    const { limits } = rig.anchor;
    const scene = sceneOf(drawing, axisLength);
    const random = seeded(71);
    const speedOf = () => Math.hypot(rig.anchor.velocityX(), rig.anchor.velocityY()) / axisLength;
    for (let frame = 0; frame < 60; frame += 1) creature.frame();
    manager.select('follower');
    // Kursor hosta: sunie gładko (1–4 osi/s) w losowe miejsce sceny albo na stworka (jak przed
    // stuknięciem) i stoi tam 0,2–1,5 s; czasem schodzi ze sceny na 1–2 s i wraca gdzie indziej —
    // wtedy stworek zawraca w pełnym marszu.
    let cursorX = (midX + scene.maxX) / 2;
    let cursorY = midY;
    let fromX = cursorX;
    let fromY = cursorY;
    let toX = cursorX;
    let toY = cursorY;
    let live = true;
    let moveFrames = 0;
    let moved = 0;
    let holdFrames = 0;
    let moves = 0;
    let leaves = 0;
    let onto = 0;
    let stops = 0;
    let halts = 0;
    let wasNear = false;
    let moving = false;
    let path = 0;
    let lastX = rig.anchor.offsetX();
    let lastY = rig.anchor.offsetY();
    let margin = Infinity;
    let overshoot = 0;
    let squeeze = 0;
    let bend = 0;
    let worstInk = 0;
    let jump = 0;
    let jolt = 0;
    let finite = true;
    const v = rig.chain.velocities;
    let headX = v[0];
    let headY = v[1];
    const before = rig.strokes.map(({ points }) => Float64Array.from(points));
    for (let frame = 0; frame < 3600; frame += 1) {
      if (moved >= moveFrames && holdFrames <= 0) {
        const kind = random();
        moves += 1;
        if (kind < 0.12) {
          leaves += 1;
          live = false;
          cursorX = scene.minX + random() * (scene.maxX - scene.minX);
          cursorY = scene.minY + random() * (scene.maxY - scene.minY);
          moveFrames = 0;
          holdFrames = 60 + Math.floor(random() * 60);
        } else {
          live = true;
          fromX = cursorX;
          fromY = cursorY;
          if (kind < 0.32) {
            onto += 1;
            toX = midX + rig.anchor.offsetX() + (random() - 0.5) * 0.3 * axisLength;
            toY = midY + rig.anchor.offsetY() + (random() - 0.5) * 0.3 * axisLength;
          } else {
            toX = scene.minX + random() * (scene.maxX - scene.minX);
            toY = scene.minY + random() * (scene.maxY - scene.minY);
          }
          const handSpeed = (1 + 3 * random()) * axisLength;
          moveFrames = Math.max(1, Math.round((Math.hypot(toX - fromX, toY - fromY) / handSpeed) * 60));
          holdFrames = 12 + Math.floor(random() * 78);
        }
        moved = 0;
      }
      if (moved < moveFrames) {
        moved += 1;
        const f = moved / moveFrames;
        const ease = f * f * (3 - 2 * f);
        cursorX = fromX + (toX - fromX) * ease;
        cursorY = fromY + (toY - fromY) * ease;
      } else {
        holdFrames -= 1;
      }
      manager.input('point', live ? { x: cursorX, y: cursorY } : null);
      // Kursor wszedł na stworka idącego w marszu — stworek staje od razu (walk.halt).
      const near = live && gapOf(rig, cursorX, cursorY) <= CREATURE_CONFIG.follower.reachAxes && speedOf() >= LIMITS.explorerWalkSpeed;
      if (near && !wasNear) halts += 1;
      wasNear = near;
      rig.strokes.forEach(({ points }, s) => before[s].set(points));
      creature.frame();
      const x = rig.anchor.offsetX();
      const y = rig.anchor.offsetY();
      path += Math.hypot(x - lastX, y - lastY);
      lastX = x;
      lastY = y;
      margin = Math.min(margin, x - limits.lowX, limits.highX - x, y - limits.lowY, limits.highY - y);
      const now = rig.anchor.moving();
      if (moving && !now) stops += 1;
      moving = now;
      const state = chainState(rig, axisLength);
      const ink = inkStretch(rig, description);
      if (!state.finite || !ink.finite) finite = false;
      squeeze = Math.max(squeeze, state.stretch);
      bend = Math.max(bend, state.bend);
      worstInk = Math.max(worstInk, ink.worst);
      jolt = Math.max(jolt, Math.hypot(v[0] - headX, v[1] - headY) / (FRAME_MS / 1000) / axisLength);
      headX = v[0];
      headY = v[1];
      overshoot = Math.max(overshoot, inkOutside(rig, scene, axisLength));
      for (let s = 0; s < rig.strokes.length; s += 1) {
        const p = rig.strokes[s].points;
        const q = before[s];
        for (let i = 0; i < p.length; i += 2) jump = Math.max(jump, Math.hypot(p[i] - q[i], p[i + 1] - q[i + 1]) / axisLength);
      }
    }
    // Na koniec kursor staje po drugiej stronie zakresu stworka: stworek dochodzi i patrzy na kursor.
    const far = (low, high, now) => (now > (low + high) / 2 ? low + 0.1 * (high - low) : high - 0.1 * (high - low));
    const endX = midX + far(limits.lowX, limits.highX, rig.anchor.offsetX());
    const endY = midY + far(limits.lowY, limits.highY, rig.anchor.offsetY());
    manager.input('point', { x: endX, y: endY });
    let still = 0;
    let caught = 0;
    for (; caught < LIMITS.followerCatchUpS * 60 && still < 30; caught += 1) {
      creature.frame();
      still = rig.anchor.moving() ? 0 : still + 1;
    }
    const endGap = gapOf(rig, endX, endY);
    const arrived = still >= 30 && (endGap <= nearAxes || atWalkEdge(limits, rig.anchor.offsetX(), rig.anchor.offsetY(), axisLength));
    const gaze = gazeError(eyes, axisLength, endX, endY);
    manager.select('idle');
    let settled = Infinity;
    for (let frame = 0; frame < 360; frame += 1) {
      creature.frame();
      const state = chainState(rig, axisLength);
      if (state.offset <= LIMITS.settledOffset && state.stretch <= LIMITS.settledStretch) {
        if (settled === Infinity) settled = frame / 60;
      } else {
        settled = Infinity;
      }
    }
    check(
      'podążanie: kursor po scenie',
      name,
      finite &&
        errors.length === 0 &&
        margin >= LIMITS.explorerEdgeShare * inset &&
        overshoot <= LIMITS.explorerOvershootAxes &&
        squeeze <= CREATURE_CONFIG.physics.stretchTolerance + 1e-9 &&
        bend <= maxBend + 1e-6 &&
        worstInk < LIMITS.inkStretchMax &&
        jump <= LIMITS.followerFrameStep &&
        jolt <= LIMITS.followerJoltShare * startle &&
        arrived &&
        gaze <= LIMITS.followerGazeError &&
        settled < LIMITS.settleSeconds,
      `ruchów kursora ${moves} (na stworka ${onto}, poza scenę ${leaves}), postojów ${stops}, zatrzymań na kursorze ${halts}, droga ${(path / axisLength).toFixed(1)} osi, zapas od granicy ${(margin / axisLength).toFixed(3)} osi, tusz za sceną ${percent(overshoot, 1)} osi; rozciąg ${percent(squeeze, 1)}, zgięcie ${((bend * 180) / Math.PI).toFixed(1)}°, tusz ×${worstInk.toFixed(2)}, krok klatki ${percent(jump, 2)} osi, szarpnięcie głowy ${jolt.toFixed(1)} osi/s² (odruch od ${startle}); dojście ${arrived ? `po ${(caught / 60).toFixed(1)} s` : 'NIE'}, ${endGap.toFixed(2)} osi od kursora, wzrok ±${gaze.toFixed(3)}, spokój po ${settled === Infinity ? '>6' : settled.toFixed(1)} s${errors.length ? `; BŁĘDY TRYBÓW: ${errors.length}, pierwszy — ${errors[0]}` : ''}`,
    );
  }

  // --- Podążanie (E6-03): punkt za sceną — stworek idzie, ile może, staje przy brzegu zakresu i stamtąd patrzy. ---
  {
    const creature = behaving(description, drawing, CREATURE_CONFIG, 63);
    const { rig, manager, errors, eyes } = creature;
    const { limits } = rig.anchor;
    const scene = sceneOf(drawing, axisLength);
    for (let frame = 0; frame < 60; frame += 1) creature.frame();
    manager.select('follower');
    // Punkty 2 osie za sceną: za każdym bokiem i za rogiem. Stworek po kolei idzie do każdego,
    // aż postoi 0,5 s; potem jeszcze 2 s — bez dreptania pod ścianą.
    const outside = 2 * axisLength;
    const centerX = (scene.minX + scene.maxX) / 2;
    const centerY = (scene.minY + scene.maxY) / 2;
    const targets = [
      [scene.maxX + outside, centerY, ['highX']],
      [scene.minX - outside, centerY, ['lowX']],
      [centerX, scene.maxY + outside, ['highY']],
      [centerX, scene.minY - outside, ['lowY']],
      [scene.minX - outside, scene.minY - outside, ['lowX', 'lowY']],
    ];
    let nearest = Infinity;
    let farthest = 0;
    let slowest = 0;
    let unreached = 0;
    let shift = 0;
    let overshoot = 0;
    let gaze = 0;
    for (const [x, y, sides] of targets) {
      manager.input('point', { x, y });
      let still = 0;
      let frames = 0;
      for (; frames < LIMITS.followerCatchUpS * 60 && still < 30; frames += 1) {
        creature.frame();
        still = rig.anchor.moving() ? 0 : still + 1;
      }
      if (still < 30) unreached += 1;
      slowest = Math.max(slowest, frames / 60);
      const ox = rig.anchor.offsetX();
      const oy = rig.anchor.offsetY();
      for (const side of sides) {
        const edge = { lowX: ox - limits.lowX, highX: limits.highX - ox, lowY: oy - limits.lowY, highY: limits.highY - oy }[side] / axisLength;
        nearest = Math.min(nearest, edge);
        farthest = Math.max(farthest, edge);
      }
      for (let frame = 0; frame < 120; frame += 1) {
        creature.frame();
        overshoot = Math.max(overshoot, inkOutside(rig, scene, axisLength));
      }
      shift = Math.max(shift, Math.hypot(rig.anchor.offsetX() - ox, rig.anchor.offsetY() - oy) / axisLength);
      gaze = Math.max(gaze, gazeError(eyes, axisLength, x, y));
    }
    const edgeAxes = CREATURE_CONFIG.walk.edgeInsetAxes;
    check(
      'podążanie: punkt za sceną',
      name,
      errors.length === 0 &&
        unreached === 0 &&
        nearest >= LIMITS.explorerEdgeShare * edgeAxes &&
        farthest <= edgeAxes + 2 * CREATURE_CONFIG.walk.arriveAxes &&
        shift === 0 &&
        overshoot <= LIMITS.explorerOvershootAxes &&
        gaze <= LIMITS.followerGazeError,
      `${targets.length} punktów 2 osie za sceną: staje ${nearest.toFixed(3)}–${farthest.toFixed(3)} osi od granicy zakresu (odstęp celu ${edgeAxes}), najdłużej po ${slowest.toFixed(1)} s${unreached ? `, NIE STANĄŁ: ${unreached}` : ''}, potem ${shift === 0 ? 'bez drgnięcia' : `DREPCZE ${percent(shift, 3)} osi`}, tusz za sceną ${percent(overshoot, 1)} osi, wzrok ±${gaze.toFixed(3)}${errors.length ? `; BŁĘDY TRYBÓW: ${errors.length}, pierwszy — ${errors[0]}` : ''}`,
    );
  }

  // --- Podążanie (E6-03): szturchnięcie przesuwające w marszu — ślizg bez steru, potem znowu za punktem. ---
  {
    const creature = behaving(description, drawing, CREATURE_CONFIG, 65);
    const { rig, manager, errors, eyes } = creature;
    const { limits } = rig.anchor;
    const stepMs = CREATURE_CONFIG.physics.stepMs;
    const speedOf = () => Math.hypot(rig.anchor.velocityX(), rig.anchor.velocityY()) / axisLength;
    for (let frame = 0; frame < 60; frame += 1) creature.frame();
    manager.select('follower');
    // Punkt przy dalszym brzegu dłuższego boku zakresu, w scenie.
    const wide = limits.highX - limits.lowX >= limits.highY - limits.lowY;
    const pointX = wide ? midX + limits.highX + 0.3 * axisLength : midX;
    const pointY = wide ? midY : midY + limits.highY + 0.3 * axisLength;
    manager.input('point', { x: pointX, y: pointY });
    for (let frame = 0; frame < 600 && speedOf() < LIMITS.explorerWalkSpeed; frame += 1) creature.frame();
    const walking = speedOf();
    const [x, y] = pickInk(rig, description, 0.5);
    const hit = rig.poke(x, y, 0, 'push');
    // Krok po kroku fizyki: bez sterowania prędkość kotwicy gaśnie samym tarciem (anchor.js) aż do
    // zatrzymania albo brzegu (odbicie od niego to nie ster). Każda inna zmiana to ster, który walczy
    // ze szturchnięciem.
    const decay = 1 / (1 + (CREATURE_CONFIG.anchor.friction * stepMs) / 1000);
    let vx = rig.anchor.velocityX();
    let vy = rig.anchor.velocityY();
    let freeSteps = 0;
    let fought = 0;
    let steps = 0;
    for (; steps < 3000; steps += 1) {
      rig.update(stepMs, manager.step); // dokładnie jeden krok fizyki
      const ox = rig.anchor.offsetX();
      const oy = rig.anchor.offsetY();
      if (ox <= limits.lowX || ox >= limits.highX || oy <= limits.lowY || oy >= limits.highY) break;
      const expectX = vx * decay;
      const expectY = vy * decay;
      vx = rig.anchor.velocityX();
      vy = rig.anchor.velocityY();
      if (vx === 0 && vy === 0) break;
      fought = Math.max(fought, Math.hypot(vx - expectX, vy - expectY) / axisLength);
      freeSteps += 1;
    }
    for (; steps < 6000 && rig.anchor.moving(); steps += 1) rig.update(stepMs, manager.step);
    const stopGap = gapOf(rig, pointX, pointY);
    // Stworek stanął daleko od punktu: rusza za nim od razu, bez odpoczynku odkrywcy.
    let wait = -1;
    if (stopGap > restartAxes) {
      wait = 0;
      for (; wait < 600 && !rig.anchor.moving(); wait += 1) rig.update(stepMs, manager.step);
    }
    let still = 0;
    let caught = 0;
    for (; caught < LIMITS.followerCatchUpS * 60 && still < 30; caught += 1) {
      creature.frame();
      still = rig.anchor.moving() ? 0 : still + 1;
    }
    const endGap = gapOf(rig, pointX, pointY);
    const arrived = still >= 30 && (endGap <= nearAxes || atWalkEdge(limits, rig.anchor.offsetX(), rig.anchor.offsetY(), axisLength));
    const gaze = gazeError(eyes, axisLength, pointX, pointY);
    check(
      'podążanie: szturchnięcie w marszu',
      name,
      walking >= LIMITS.explorerWalkSpeed &&
        hit &&
        freeSteps >= LIMITS.explorerFreeSteps &&
        fought < 1e-9 &&
        wait <= 1 &&
        arrived &&
        gaze <= LIMITS.followerGazeError &&
        errors.length === 0,
      `marsz ${walking.toFixed(2)} osi/s, stuknięcie ${hit ? 'trafione' : 'CHYBIONE'}, ślizg bez sterowania przez ${freeSteps} kroków fizyki (odchyłka od samego tarcia ${fought.toExponential(0)} osi/s), stanął ${stopGap.toFixed(2)} osi od punktu, ${wait < 0 ? 'w zasięgu — stoi' : `rusza po ${wait} kroku`}, dojście ${arrived ? `po ${(caught / 60).toFixed(1)} s` : 'NIE'} (${endGap.toFixed(2)} osi od punktu), wzrok ±${gaze.toFixed(3)}${errors.length ? `; BŁĘDY TRYBÓW: ${errors.length}, pierwszy — ${errors[0]}` : ''}`,
    );
  }

  // Impreza (E6-04): zegar trybu rusza z jego wyborem, a po startBeats uderzeń taniec jest pełny.
  // Zapas zgięcia liczy się od limitu przy największej grubości tańca (puls na akcencie) — najostrzejszego.
  const party = CREATURE_CONFIG.party;
  const beatS = 60 / party.tempoBpm;
  const danceLimit = bendLimit(description, 1 + party.puff * party.accent);
  const accentOf = (beat) => (beat % party.beatsPerBar === 0 ? party.accent : 1);
  /** Przesunięcie głowy od bieżącej pozy spoczynkowej w osiach: wzdłuż osi (ku ogonowi) i w poprzek (axis.norm). */
  const headShift = (rig) => {
    const { positions, restPose } = rig.chain;
    const { dirX, dirY, normX, normY } = description.axis;
    const dx = positions[0] - restPose[0];
    const dy = positions[1] - restPose[1];
    return [(dx * dirX + dy * dirY) / axisLength, (dx * normX + dy * normY) / axisLength];
  };

  // --- Impreza (E6-04): minuta tańca — w miejscu, limity z zapasem, gładko, bez odruchu mrugania; takt i wzrok. ---
  {
    const creature = behaving(description, drawing, CREATURE_CONFIG, 81);
    const { rig, manager, errors, eyes } = creature;
    const scene = sceneOf(drawing, axisLength);
    const { normX, normY } = description.axis;
    for (let frame = 0; frame < 60; frame += 1) creature.frame();
    manager.select('party');
    const start = rig.time();
    let stayed = true;
    let overshoot = 0;
    let squeeze = 0;
    let bend = 0;
    let worstInk = 0;
    let jump = 0;
    let jolt = 0;
    let finite = true;
    const v = rig.chain.velocities;
    let headX = v[0];
    let headY = v[1];
    // Głowa i wzrok w klatce najbliższej każdego uderzenia po rozkręceniu tańca.
    const beats = [];
    let nextBeat = party.startBeats;
    let last = null;
    const before = rig.strokes.map(({ points }) => Float64Array.from(points));
    for (let frame = 0; frame < 3600; frame += 1) {
      rig.strokes.forEach(({ points }, s) => before[s].set(points));
      creature.frame();
      if (rig.anchor.moving() || rig.anchor.offsetX() !== 0 || rig.anchor.offsetY() !== 0) stayed = false;
      const state = chainState(rig, axisLength);
      const ink = inkStretch(rig, description);
      if (!state.finite || !ink.finite) finite = false;
      squeeze = Math.max(squeeze, state.stretch);
      bend = Math.max(bend, state.bend);
      worstInk = Math.max(worstInk, ink.worst);
      jolt = Math.max(jolt, Math.hypot(v[0] - headX, v[1] - headY) / (FRAME_MS / 1000) / axisLength);
      headX = v[0];
      headY = v[1];
      for (let s = 0; s < rig.strokes.length; s += 1) {
        const p = rig.strokes[s].points;
        const q = before[s];
        for (let i = 0; i < p.length; i += 2) {
          jump = Math.max(jump, Math.hypot(p[i] - q[i], p[i + 1] - q[i + 1]) / axisLength);
          const out = Math.max(scene.minX - p[i], p[i] - scene.maxX, scene.minY - p[i + 1], p[i + 1] - scene.maxY);
          overshoot = Math.max(overshoot, out / axisLength);
        }
      }
      const [along, across] = headShift(rig);
      const eye = eyes.eyes[0];
      const record = {
        t: rig.time() - start,
        along,
        across,
        // Wzrok w poprzek osi jako ułamek pełnego wychylenia oka (NaN — stworek bez oczu).
        gaze: eye !== undefined && eye.travel > 0 ? (eye.lookX * normX + eye.lookY * normY) / eye.travel : NaN,
      };
      const at = nextBeat * beatS;
      if (last !== null && last.t < at && record.t >= at) {
        beats.push({ beat: nextBeat, ...(at - last.t < record.t - at ? last : record) });
        nextBeat += 1;
      }
      last = record;
    }
    const bendShare = bend / danceLimit;
    check(
      'impreza: minuta tańca',
      name,
      finite &&
        errors.length === 0 &&
        stayed &&
        overshoot <= LIMITS.explorerOvershootAxes &&
        squeeze <= CREATURE_CONFIG.physics.stretchTolerance + 1e-9 &&
        bendShare <= LIMITS.partyBendShare &&
        worstInk < LIMITS.inkStretchNoticeable &&
        jump <= LIMITS.partyFrameStep &&
        jolt <= LIMITS.partyJoltShare * startle,
      `${stayed ? 'w miejscu' : 'KOTWICA RUSZONA'}, tusz za sceną ${percent(overshoot, 1)} osi; rozciąg ${percent(squeeze, 1)}, zgięcie ${degrees(bend)}° (${percent(bendShare, 0)} limitu ${degrees(danceLimit)}° przy grubości ×${(1 + party.puff * party.accent).toFixed(2)}), tusz ×${worstInk.toFixed(2)}, krok klatki ${percent(jump, 2)} osi, szarpnięcie głowy ${jolt.toFixed(1)} osi/s² (odruch od ${startle})${errors.length ? `; BŁĘDY TRYBÓW: ${errors.length}, pierwszy — ${errors[0]}` : ''}`,
    );
    // Takt: przysiad na każdym uderzeniu (głębszy na akcencie), wychylenie na przemian, wzrok w jego stronę.
    let dipLow = Infinity;
    let dipHigh = 0;
    let accented = Infinity;
    let plain = 0;
    let leanLow = Infinity;
    let leanHigh = 0;
    let alternate = true;
    let gazeLow = Infinity;
    const seeing = eyes.eyes.length > 0;
    for (let i = 0; i < beats.length; i += 1) {
      const { beat, along, across, gaze } = beats[i];
      const dip = along / (party.dipAxes * accentOf(beat));
      dipLow = Math.min(dipLow, dip);
      dipHigh = Math.max(dipHigh, dip);
      if (accentOf(beat) > 1) accented = Math.min(accented, along);
      else plain = Math.max(plain, along);
      const lean = Math.abs(across) / party.leanAxes;
      leanLow = Math.min(leanLow, lean);
      leanHigh = Math.max(leanHigh, lean);
      if (i > 0 && Math.sign(across) !== -Math.sign(beats[i - 1].across)) alternate = false;
      if (seeing) gazeLow = Math.min(gazeLow, gaze * Math.sign(across));
    }
    check(
      'impreza: takt i wzrok',
      name,
      beats.length >= 100 &&
        dipLow >= LIMITS.partyDipShare &&
        accented >= LIMITS.partyAccentRatio * plain &&
        leanLow >= LIMITS.partyLeanMin &&
        leanHigh <= LIMITS.partyLeanMax &&
        alternate &&
        (!seeing || gazeLow >= LIMITS.partyGazeMin),
      `uderzeń ${beats.length}: przysiad ${dipLow.toFixed(2)}–${dipHigh.toFixed(2)} zadanego, na akcencie ${(accented / plain).toFixed(2)}× najgłębszego zwykłego; wychylenie ${leanLow.toFixed(2)}–${leanHigh.toFixed(2)} zadanego, ${alternate ? 'na przemian' : 'NIE NA PRZEMIAN'}; ${seeing ? `wzrok w stronę wychylenia od ${gazeLow.toFixed(2)} pełnego` : 'bez oczu'}`,
    );
  }

  // --- Impreza (E6-04): szturchnięcie przesuwające w tańcu — ślizg bez steru, potem taniec w nowym miejscu. ---
  {
    const creature = behaving(description, drawing, CREATURE_CONFIG, 83);
    const { rig, manager, errors } = creature;
    const { limits } = rig.anchor;
    const stepMs = CREATURE_CONFIG.physics.stepMs;
    for (let frame = 0; frame < 60; frame += 1) creature.frame();
    manager.select('party');
    const start = rig.time();
    while (rig.time() - start < (party.startBeats + 1.5) * beatS) creature.frame();
    const [x, y] = pickInk(rig, description, 0.5);
    const hit = rig.poke(x, y, 0, 'push');
    // Krok po kroku fizyki: tryb nie steruje kotwicą, więc jej prędkość gaśnie samym tarciem
    // (anchor.js) aż do zatrzymania albo brzegu. Każda inna zmiana to ster.
    const decay = 1 / (1 + (CREATURE_CONFIG.anchor.friction * stepMs) / 1000);
    let vx = rig.anchor.velocityX();
    let vy = rig.anchor.velocityY();
    let freeSteps = 0;
    let fought = 0;
    let steps = 0;
    for (; steps < 3000; steps += 1) {
      rig.update(stepMs, manager.step); // dokładnie jeden krok fizyki
      const ox = rig.anchor.offsetX();
      const oy = rig.anchor.offsetY();
      if (ox <= limits.lowX || ox >= limits.highX || oy <= limits.lowY || oy >= limits.highY) break;
      const expectX = vx * decay;
      const expectY = vy * decay;
      vx = rig.anchor.velocityX();
      vy = rig.anchor.velocityY();
      if (vx === 0 && vy === 0) break;
      fought = Math.max(fought, Math.hypot(vx - expectX, vy - expectY) / axisLength);
      freeSteps += 1;
    }
    for (; steps < 6000 && rig.anchor.moving(); steps += 1) rig.update(stepMs, manager.step);
    const stopped = !rig.anchor.moving();
    const stopX = rig.anchor.offsetX();
    const stopY = rig.anchor.offsetY();
    const moved = Math.hypot(stopX, stopY) / axisLength;
    let squeeze = 0;
    let bend = 0;
    let worstInk = 0;
    let finite = true;
    const watch = () => {
      creature.frame();
      const state = chainState(rig, axisLength);
      const ink = inkStretch(rig, description);
      if (!state.finite || !ink.finite) finite = false;
      squeeze = Math.max(squeeze, state.stretch);
      bend = Math.max(bend, state.bend);
      worstInk = Math.max(worstInk, ink.worst);
    };
    // Takt i dwa uderzenia na uspokojenie: stworek zatrzymany przy brzegu odsuwa się od niego, gdy puls
    // grubości dochodzi do akcentu — ramka tuszu rośnie z grubością trybu (wspólny limit, E6-04). Potem
    // dwa takty tańca wokół nowego miejsca, w którym już stoi.
    const settle = rig.time() + (party.beatsPerBar + 2) * beatS;
    while (rig.time() < settle) watch();
    const placeX = rig.anchor.offsetX();
    const placeY = rig.anchor.offsetY();
    const nudge = Math.hypot(placeX - stopX, placeY - stopY) / axisLength;
    let beat = Math.ceil((rig.time() - start) / beatS);
    let leanLow = Infinity;
    let leanHigh = 0;
    let alternate = true;
    let previous = 0;
    for (let n = 0; n < 2 * party.beatsPerBar; n += 1, beat += 1) {
      while (rig.time() - start + FRAME_MS / 2000 < beat * beatS) watch();
      const across = headShift(rig)[1];
      leanLow = Math.min(leanLow, Math.abs(across) / party.leanAxes);
      leanHigh = Math.max(leanHigh, Math.abs(across) / party.leanAxes);
      if (previous !== 0 && Math.sign(across) !== -previous) alternate = false;
      previous = Math.sign(across);
    }
    const kept = !rig.anchor.moving() && rig.anchor.offsetX() === placeX && rig.anchor.offsetY() === placeY;
    check(
      'impreza: szturchnięcie w tańcu',
      name,
      hit &&
        finite &&
        errors.length === 0 &&
        fought < 1e-9 &&
        stopped &&
        moved > 0 &&
        nudge <= LIMITS.partyEdgeNudgeAxes &&
        kept &&
        leanLow >= LIMITS.partyLeanMin &&
        leanHigh <= LIMITS.partyLeanMax &&
        alternate &&
        squeeze <= CREATURE_CONFIG.physics.stretchTolerance + 1e-9 &&
        bend <= maxBend + 1e-6 &&
        worstInk < LIMITS.inkStretchMax,
      `stuknięcie ${hit ? 'trafione' : 'CHYBIONE'}, ślizg bez sterowania przez ${freeSteps} kroków fizyki (odchyłka od samego tarcia ${fought.toExponential(0)} osi/s), stworek przesunięty o ${moved.toFixed(2)} osi, na akcencie odsunięty od brzegu o ${nudge.toFixed(3)} osi${kept ? ' i stoi' : ' — POTEM SUNIE'}; w nowym miejscu wychylenie ${leanLow.toFixed(2)}–${leanHigh.toFixed(2)} zadanego, ${alternate ? 'na przemian' : 'NIE NA PRZEMIAN'}; rozciąg ${percent(squeeze, 1)}, zgięcie ${degrees(bend)}°, tusz ×${worstInk.toFixed(2)}${errors.length ? `; BŁĘDY TRYBÓW: ${errors.length}, pierwszy — ${errors[0]}` : ''}`,
    );
  }

  // --- Impreza (E6-04): wyjście z tańca w ośmiu fazach uderzenia — powrót do spoczynku bez łamania tuszu i odruchu. ---
  {
    let bend = 0;
    let worstInk = 0;
    let jolt = 0;
    let settledWorst = 0;
    let finite = true;
    const errors = [];
    for (let phase = 0; phase < 8; phase += 1) {
      const creature = behaving(description, drawing, CREATURE_CONFIG, 85);
      const { rig, manager } = creature;
      for (let frame = 0; frame < 60; frame += 1) creature.frame();
      manager.select('party');
      const start = rig.time();
      while (rig.time() - start < (party.startBeats + 2 + phase / 8) * beatS) creature.frame();
      const v = rig.chain.velocities;
      let headX = v[0];
      let headY = v[1];
      manager.select('idle');
      let settled = Infinity;
      for (let frame = 0; frame < 360; frame += 1) {
        creature.frame();
        const state = chainState(rig, axisLength);
        const ink = inkStretch(rig, description);
        if (!state.finite || !ink.finite) finite = false;
        bend = Math.max(bend, state.bend);
        worstInk = Math.max(worstInk, ink.worst);
        jolt = Math.max(jolt, Math.hypot(v[0] - headX, v[1] - headY) / (FRAME_MS / 1000) / axisLength);
        headX = v[0];
        headY = v[1];
        if (state.offset <= LIMITS.settledOffset && state.stretch <= LIMITS.settledStretch) {
          if (settled === Infinity) settled = frame / 60;
        } else {
          settled = Infinity;
        }
      }
      settledWorst = Math.max(settledWorst, settled);
      errors.push(...creature.errors);
    }
    const plainLimit = bendLimit(description, 1);
    check(
      'impreza: wyjście z tańca',
      name,
      finite &&
        errors.length === 0 &&
        worstInk < LIMITS.inkStretchNoticeable &&
        jolt <= LIMITS.partyJoltShare * startle &&
        settledWorst < LIMITS.settleSeconds,
      `8 faz uderzenia: zgięcie do ${degrees(bend)}° (${percent(bend / plainLimit, 0)} limitu rysunku), tusz ×${worstInk.toFixed(2)}, szarpnięcie głowy ${jolt.toFixed(1)} osi/s² (odruch od ${startle}), spokój po ${seconds(settledWorst)} s${errors.length ? `; BŁĘDY TRYBÓW: ${errors.length}, pierwszy — ${errors[0]}` : ''}`,
    );
  }
}

// --- Lustro u gościa (E6-06, D-02): cały łańcuch od silnika hosta do ekranu gościa. Host: 40 s trybów
// (odkrywca, podążanie, impreza, spoczynek) ze szturchnięciami, klatki 60 Hz. Poza z ostatniej narysowanej
// klatki co 66 ms z własnego zegara (jak setInterval w app.js — niezgrany z klatkami), przez JSON. Sieć:
// opóźnienie 40 ms z rozrzutem do 50 ms, co 5 s zator na 250 ms (Wi-Fi telefonu w oszczędzaniu energii),
// raz luka 1,5 s; dostawa w kolejności wysłania (kanał uporządkowany, K-2). Gość: zegar z innym zerem,
// ekran 90 Hz, bufor póz i ciało lustra. Wzorzec: tusz hosta z każdej klatki 60 Hz, interpolowany do
// chwili hosta, którą lustro w danej klatce pokazuje. ---
{
  const SECONDS = 40;
  const SEND_MS = 66;
  const GUEST_FRAME_MS = 1000 / 90;
  const GUEST_CLOCK = 123_456.7; // zegar gościa = zegar hosta + stała (strony mają różne zera)
  const GAP = [25_000, 26_500]; // długa luka: pozy wysłane w tym czasie dochodzą dopiero po niej
  const { clockSlew } = CREATURE_CONFIG.mirror;
  const modes = ['explorer', 'follower', 'party', 'idle'];
  for (const [name, drawing] of Object.entries(drawings)) {
    if (name === 'stres') continue; // limit K-1 — osobno: wydajność lustra niżej
    const description = parseDrawing(drawing);
    const axisLength = description.axis.length;
    const scene = sceneOf(drawing, axisLength);
    const frameRect = { x: scene.minX, y: scene.minY, width: scene.maxX - scene.minX, height: scene.maxY - scene.minY };
    const host = behaving(description, drawing, CREATURE_CONFIG, 6060);
    const { rig, eyes, manager } = host;
    const body = createMirrorBody(drawing, JSON.parse(JSON.stringify(skeletonOf(description))));
    const buffer = createPoseBuffer({ count: body.count, ...CREATURE_CONFIG.mirror });
    const network = seeded(31337);

    // Klatki hosta z ostatnich 4 s: czas i kopia tuszu — wzorzec dla lustra (opóźnienie z luką < 4 s).
    const HISTORY = 240;
    const inkSize = rig.strokes.reduce((sum, stroke) => sum + stroke.points.length, 0);
    const history = Array.from({ length: HISTORY }, () => ({ frame: -1, ink: new Float64Array(inkSize) }));
    const reference = new Float64Array(inkSize);

    const inFlight = [];
    let lastArrival = -Infinity;
    let lastSentTime = -Infinity;
    let nextSend = 0;
    let nextGuest = 5.3; // klatki gościa w czasie hosta (przesunięte względem klatek hosta)
    let invalid = 0;
    let previousShown = NaN;
    let worst = 0;
    let errorSum = 0;
    let errorCount = 0;
    let lagSum = 0;
    let lagCount = 0;
    let backward = 0;
    const jumps = [];
    let holdFrames = 0;
    let holds = 0;
    let holding = false;
    const delayFor = (sent) => {
      if (sent >= GAP[0] && sent < GAP[1]) return GAP[1] + 40 - sent;
      const phase = sent % 5000;
      if (phase >= 2000 && phase < 2250) return 2250 + 40 - phase;
      return 40 + network() * 50;
    };

    for (let f = 0; f <= SECONDS * 60; f += 1) {
      const hostTime = f * FRAME_MS;
      if (f % 600 === 0) manager.select(modes[(f / 600) % modes.length]);
      const t = f / 60;
      manager.input('point', {
        x: (scene.minX + scene.maxX) / 2 + 0.35 * (scene.maxX - scene.minX) * Math.cos(0.7 * t),
        y: (scene.minY + scene.maxY) / 2 + 0.35 * (scene.maxY - scene.minY) * Math.sin(0.9 * t),
      });
      if (f % 150 === 75) {
        const { positions } = rig.chain;
        rig.poke(positions[6] + 0.02 * axisLength, positions[7], 0.2 * axisLength, f % 300 === 75 ? 'spring' : 'push');
      }
      host.frame();
      const slot = history[f % HISTORY];
      slot.frame = f;
      let k = 0;
      for (const stroke of rig.strokes) for (let p = 0; p < stroke.points.length; p += 1) slot.ink[k++] = stroke.points[p];

      // Zegar wysyłki hosta: chwile w [ta klatka, następna) widzą tę klatkę jako ostatnią narysowaną;
      // ta sama klatka drugi raz nie wychodzi (stworek bez nowej klatki nie ma nowej pozy).
      while (nextSend < hostTime + FRAME_MS) {
        if (hostTime > lastSentTime) {
          const text = JSON.stringify(
            capturePose({
              time: hostTime,
              nodes: rig.nodes,
              widths: rig.widths,
              open: eyes.eyes[0].openness,
              lookX: eyes.gazeX(),
              lookY: eyes.gazeY(),
              frame: frameRect,
            }),
          );
          lastArrival = Math.max(lastArrival, nextSend + delayFor(nextSend));
          inFlight.push({ arrival: lastArrival, text });
          lastSentTime = hostTime;
        }
        nextSend += SEND_MS;
      }

      // Klatki gościa do tej chwili hosta.
      while (nextGuest < hostTime + FRAME_MS) {
        const now = nextGuest + GUEST_CLOCK;
        while (inFlight.length > 0 && inFlight[0].arrival <= nextGuest) {
          const { arrival, text } = inFlight.shift();
          const pose = JSON.parse(text);
          if (isPose(pose, body.count)) buffer.push(pose, arrival + GUEST_CLOCK);
          else invalid += 1;
        }
        const sample = buffer.sample(now);
        if (sample !== null) {
          body.show(sample);
          // Wzorzec: tusz hosta w chwili sample.time — między dwiema sąsiednimi klatkami 60 Hz.
          const fa = Math.floor(sample.time / FRAME_MS + 1e-9);
          const a = history[fa % HISTORY];
          const b = history[(fa + 1) % HISTORY];
          if (a.frame === fa && b.frame === fa + 1) {
            const w = sample.time / FRAME_MS - fa;
            let frameWorst = 0;
            let i = 0;
            for (const stroke of body.strokes) {
              for (let p = 0; p < stroke.points.length; p += 1, i += 1) {
                reference[i] = a.ink[i] + (b.ink[i] - a.ink[i]) * w;
                frameWorst = Math.max(frameWorst, Math.abs(stroke.points[p] - reference[i]));
              }
            }
            worst = Math.max(worst, frameWorst / axisLength);
            errorSum += frameWorst / axisLength;
            errorCount += 1;
          }
        }
        // Płynność: chwila hosta widoczna w tej klatce gościa (klatka bez zmian — poprzednia).
        const visible = sample !== null ? sample.time : previousShown;
        if (!Number.isNaN(visible)) {
          if (!Number.isNaN(previousShown)) {
            const step = visible - previousShown;
            if (step < -1e-9) backward += 1;
            if (step > GUEST_FRAME_MS * (1 + clockSlew) + 1e-6) jumps.push(Math.round(nextGuest));
            if (step === 0 && visible > 0) {
              holdFrames += 1;
              if (!holding) holds += 1;
              holding = true;
            } else holding = false;
          }
          lagSum += nextGuest - visible;
          lagCount += 1;
          previousShown = visible;
        }
        nextGuest += GUEST_FRAME_MS;
      }
    }
    const lag = lagSum / lagCount;
    const mean = errorSum / errorCount;
    check(
      'lustro u gościa',
      name,
      invalid === 0 &&
        host.errors.length === 0 &&
        backward === 0 &&
        // Przeskok tylko po długiej luce (ponad resyncMs): lustro przechodzi wtedy do bieżącej chwili.
        jumps.every((at) => at >= GAP[1] && at <= GAP[1] + 500) &&
        worst <= LIMITS.mirrorInkWorstAxes &&
        mean <= LIMITS.mirrorInkMeanAxes &&
        lag <= LIMITS.mirrorLagMeanMs,
      `tusz od hosta: najwięcej ${percent(worst)} osi, średnio ${percent(mean, 3)}; opóźnienie średnio ${lag.toFixed(0)} ms; postoje: ${holds} (${(holdFrames * GUEST_FRAME_MS / 1000).toFixed(1)} s); przeskoki: ${jumps.length ? jumps.join(', ') + ' ms' : 'brak'}; cofnięcia: ${backward}${invalid ? `; BŁĘDNE POZY: ${invalid}` : ''}${host.errors.length ? `; BŁĘDY TRYBÓW: ${host.errors.length}` : ''}`,
    );
  }
}

// --- Lustro przy limicie K-1: ustawienie ciała z próbki bufora mieści się w budżecie klatki gościa. ---
{
  const description = parseDrawing(drawings.stres);
  const rig = createRig(description);
  for (let frame = 0; frame < 120; frame += 1) {
    rig.update(FRAME_MS);
    rig.pose();
  }
  const body = createMirrorBody(drawings.stres, skeletonOf(description));
  const sample = { nodes: rig.nodes, widths: rig.widths, open: 1, lookX: 0, lookY: 0 };
  const start = performance.now();
  for (let i = 0; i < 300; i += 1) body.show(sample);
  const perFrame = (performance.now() - start) / 300;
  check(
    'lustro u gościa',
    'stres: wydajność',
    perFrame < LIMITS.mirrorFrameMs,
    `ustawienie lustra ${perFrame.toFixed(2)} ms na klatkę przy 20 000 punktów (klatka 60 Hz to 16,7 ms)`,
  );
}

// --- Wydajność przy limitach K-1. ---
{
  const description = parseDrawing(drawings.stres);
  const rig = createRig(description);
  const start = performance.now();
  for (let frame = 0; frame < 600; frame += 1) {
    rig.update(FRAME_MS);
    rig.pose();
  }
  const perFrame = (performance.now() - start) / 600;
  check(
    'rysunki gęste i dużo kresek',
    'stres: wydajność',
    perFrame < LIMITS.frameBudgetMs,
    `fizyka i poza ${perFrame.toFixed(2)} ms na klatkę przy 20 000 punktów (klatka 60 Hz to 16,7 ms)`,
  );
}

// Wyniki grupami, w kolejności pierwszego wystąpienia grupy (sprawdzenia powstają rysunek po rysunku).
const groups = new Map();
for (const result of results) {
  if (!groups.has(result.group)) groups.set(result.group, []);
  groups.get(result.group).push(result);
}
let failed = 0;
for (const [group, checks] of groups) {
  console.log(`\n${group}`);
  for (const result of checks) {
    if (!result.ok) failed += 1;
    console.log(`  ${result.ok ? 'PASS' : 'FAIL'}  ${result.name.padEnd(18)} ${result.detail}`);
  }
}
console.log(`\nWYNIK: ${failed === 0 ? 'PASS' : 'FAIL'} — ${results.length - failed}/${results.length} sprawdzeń`);
process.exitCode = failed === 0 ? 0 : 1;
