// Tempo życia stworka (E5-03; wspólny wzór od E6-02): mnożnik częstotliwości jego rytmów z wielkości
// rysunku — √(osi odniesienia / osi) w widełkach. Mały stworek trzepocze, oddycha i drepcze szybciej,
// duży kołysze się, oddycha i kroczy wolniej. Jeden wzór dla rig-a (falowanie, oddech) i zachowań
// (rytm kroków odkrywcy), żeby rytmy jednego stworka do siebie pasowały. Parametry w grupie idle (§4.5).

/**
 * @param {number} axisLength długość osi ciała w jednostkach rysunku
 * @param {{ referenceAxisLength: number, frequencyScaleMin: number, frequencyScaleMax: number }} idle
 *   grupa idle z creature-config.js
 * @returns {number} mnożnik częstotliwości: 1 dla stworka o osi odniesienia
 */
export function lifeTempo(axisLength, idle) {
  const { referenceAxisLength, frequencyScaleMin, frequencyScaleMax } = idle;
  return Math.min(frequencyScaleMax, Math.max(frequencyScaleMin, Math.sqrt(referenceAxisLength / axisLength)));
}
