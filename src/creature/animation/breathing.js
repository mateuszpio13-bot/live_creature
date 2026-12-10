// Oddychanie (E5-06): organiczny ruch w spoczynku — tułów miarowo grubieje i wraca.
// Idzie tym samym kanałem co squash & stretch: skala grubości ciała w węzłach kręgosłupa, przez
// którą rig mnoży odsunięcie punktów w poprzek osi. Trzy rzeczy robią z tego oddech, a nie pompkę:
//   1. profil wzdłuż ciała z mas węzłów — najgłębiej oddycha tam, gdzie jest najwięcej tuszu
//      (tułów), końce ciała i cienki ogon ledwo;
//   2. kształt oddechu jak u żywych stworzeń — krótszy wdech, dłuższy rozluźniony wydech, gładkie
//      przejścia (zerowa prędkość na szczycie i na dnie);
//   3. nieregularność bez losowości — tempo i głębokość płyną powoli w rytmach niewspółmiernych
//      z oddechem (jak druga składowa falowania), więc kolejne oddechy nie są identyczne, a ruch
//      jest deterministyczny i taki sam w każdym egzemplarzu silnika (D-02).
// Rysunek to stan po wydechu: oddech tylko dodaje grubości, więc w chwili ożywienia stworek jest
// dokładnie rysunkiem i zaczyna od pierwszego wdechu. Czas płynie krokami symulacji — zatrzymany
// stworek nie oddycha. Czysta logika bez DOM (D-16), bez alokacji w kroku (§4.4); wartości
// parametrów są w creature-config.js (§4.5).

/**
 * @param {{ masses: ReadonlyArray<number>, tempo: number }} body
 *   masses — masy węzłów kręgosłupa (spineMasses z parsera): profil głębokości oddechu;
 *   tempo — mnożnik częstotliwości z wielkości stworka (ten sam co dla falowania: mały żyje szybciej)
 * @param {{ rateHz: number, depth: number, inhaleFraction: number, rateVariation: number,
 *   depthVariation: number, rateDriftRatio: number, depthDriftRatio: number }} options
 *   rateHz — oddechy na sekundę przy tempie 1; depth — o jaki ułamek tułów grubieje na szczycie
 *   wdechu; inhaleFraction — część cyklu na wdech; rateVariation/depthVariation — o jaki ułamek
 *   płyną tempo i głębokość; rateDriftRatio/depthDriftRatio — rytm tych zmian względem oddechu
 * @returns {{ update: (dt: number) => void, scales: Float64Array }}
 *   scales — skala grubości w każdym węźle (1 = po wydechu, jak na rysunku), nadpisywana w miejscu;
 *   update — jeden stały krok symulacji
 */
export function createBreathing(
  { masses, tempo },
  { rateHz, depth, inhaleFraction, rateVariation, depthVariation, rateDriftRatio, depthDriftRatio },
) {
  const count = masses.length;
  // Profil: najcięższy węzeł oddycha pełną głębokością, lżejsze proporcjonalnie słabiej.
  let heaviest = 0;
  for (let i = 0; i < count; i += 1) if (masses[i] > heaviest) heaviest = masses[i];
  const profile = new Float64Array(count);
  for (let i = 0; i < count; i += 1) profile[i] = heaviest > 0 ? masses[i] / heaviest : 1;

  const scales = new Float64Array(count).fill(1);
  const baseRate = rateHz * tempo;
  let phase = 0; // położenie w bieżącym oddechu, 0…1
  let clock = 0; // czas oddychania w sekundach — napędza powolne zmiany tempa i głębokości

  /** Jeden stały krok: przesuwa fazę oddechu i przelicza skalę grubości węzłów. */
  function update(dt) {
    clock += dt;
    const drift = 2 * Math.PI * baseRate * clock;
    // Tempo płynie sinusem (zaczyna od bazowego), głębokość cosinusem (pierwszy wdech najgłębszy).
    phase += baseRate * (1 + rateVariation * Math.sin(drift * rateDriftRatio)) * dt;
    phase -= Math.floor(phase);
    const depthNow = depth * (1 + depthVariation * Math.cos(drift * depthDriftRatio));
    // Uniesienie 0…1: wdech i wydech to połówki cosinusa — gładko, z zerową prędkością na końcach,
    // więc granica między oddechami nie ma szarpnięcia mimo zmieniającego się tempa.
    const lift =
      phase < inhaleFraction
        ? 0.5 - 0.5 * Math.cos((Math.PI * phase) / inhaleFraction)
        : 0.5 + 0.5 * Math.cos((Math.PI * (phase - inhaleFraction)) / (1 - inhaleFraction));
    for (let i = 0; i < count; i += 1) scales[i] = 1 + depthNow * profile[i] * lift;
  }

  return { update, scales };
}
