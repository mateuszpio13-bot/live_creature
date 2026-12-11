// Elastyczny łańcuch sprężyn (E4-03): bezwładność, sprężystość i tłumienie kręgosłupa stworka (D-13).
// Dwa rodzaje sprężyn: strukturalne między sąsiednimi węzłami (trzymają długość ciała) i kotwiczące
// każdy węzeł do pozy spoczynkowej (pamięć kształtu — bez niej falujący rysunek powoli by się
// rozjeżdżał). Węzły mogą mieć różne masy (E5-03): sprężyny liczą przyspieszenie a = F/m, a tłumienie
// działa jak siła oporu (c·v/m) — ciężki tułów reaguje ospale i długo sunie, lekki ogon śmiga.
// Całkowanie półniejawnym Eulerem stałym krokiem (§4.4); tłumienie mnożnikiem 1/(1+(c/m)·dt),
// który jest stabilny przy każdym kroku i każdej masie, oraz limit prędkości jako bezpiecznik.
// Czysta logika na płaskich tablicach, bez alokacji w kroku (§4.4) i bez DOM (D-16).
// Wartości parametrów są w creature-config.js (§4.5) — ten moduł dostaje je w opcjach.

/**
 * @param {{
 *   rest: ReadonlyArray<number>,
 *   structuralStiffness: number,
 *   anchorStiffness: number,
 *   damping: number,
 *   maxSpeed: number,
 *   masses?: ReadonlyArray<number>,
 * }} options
 *   rest — płaska lista [x0, y0, …] pozy spoczynkowej (co najmniej dwa węzły);
 *   sztywności w 1/s² (przyspieszenie na jednostkę odchylenia przy masie 1), tłumienie w 1/s,
 *   maxSpeed w jednostkach rysunku na sekundę; masses — masa każdego węzła (> 0, domyślnie 1;
 *   dostarcza parser, E5-03).
 * @returns {{
 *   count: number,
 *   positions: Float64Array,
 *   velocities: Float64Array,
 *   restPose: Float64Array,
 *   step: (dt: number) => void,
 * }} positions i velocities wolno czytać i pisać (zaburzenia, zachowania, testy). restPose — cel
 *   sprężyn kotwiczących; przesuwa ją wyłącznie ruchoma kotwica (anchor.js, E6-00): cały rysunek
 *   naraz, bez obrotu, z walidacją — długości odcinków liczone tu na starcie zostają ważne.
 */
export function createSpringChain({ rest, structuralStiffness, anchorStiffness, damping, maxSpeed, masses }) {
  const count = rest.length / 2;
  const restPose = Float64Array.from(rest);
  const positions = Float64Array.from(rest);
  const velocities = new Float64Array(rest.length);
  // Siły zbierane do tablicy wielokrotnego użytku — zero alokacji w kroku (§4.4).
  const forces = new Float64Array(rest.length);
  // Odwrotności mas raz, na starcie: krok mnoży zamiast dzielić (E5-03).
  const invMass = new Float64Array(count).fill(1);
  if (masses) for (let i = 0; i < count; i += 1) invMass[i] = 1 / masses[i];
  // Długości spoczynkowe odcinków — cel sprężyn strukturalnych.
  const segmentLengths = new Float64Array(count - 1);
  for (let i = 0; i < count - 1; i += 1) {
    segmentLengths[i] = Math.hypot(restPose[2 * i + 2] - restPose[2 * i], restPose[2 * i + 3] - restPose[2 * i + 1]);
  }

  /** Jeden stały krok fizyki. @param {number} dt czas kroku w sekundach */
  function step(dt) {
    // Kotwice: siła wprost do pozy spoczynkowej.
    for (let i = 0; i < count; i += 1) {
      forces[2 * i] = anchorStiffness * (restPose[2 * i] - positions[2 * i]);
      forces[2 * i + 1] = anchorStiffness * (restPose[2 * i + 1] - positions[2 * i + 1]);
    }
    // Sprężyny strukturalne: wzdłuż odcinka, proporcjonalnie do rozciągnięcia, przeciwnie na oba końce.
    for (let i = 0; i < count - 1; i += 1) {
      const ax = positions[2 * i];
      const ay = positions[2 * i + 1];
      const bx = positions[2 * i + 2];
      const by = positions[2 * i + 3];
      const dx = bx - ax;
      const dy = by - ay;
      const length = Math.hypot(dx, dy);
      if (length < 1e-9) continue; // węzły w jednym punkcie: kierunek nieokreślony, kotwice je rozdzielą
      const pull = (structuralStiffness * (length - segmentLengths[i])) / length;
      const fx = pull * dx;
      const fy = pull * dy;
      forces[2 * i] += fx;
      forces[2 * i + 1] += fy;
      forces[2 * i + 2] -= fx;
      forces[2 * i + 3] -= fy;
    }
    // Półniejawny Euler: najpierw prędkość (siła/masa, tłumienie i limit), potem położenie.
    for (let i = 0; i < count; i += 1) {
      const inv = invMass[i];
      const damp = 1 / (1 + damping * inv * dt);
      let vx = (velocities[2 * i] + forces[2 * i] * inv * dt) * damp;
      let vy = (velocities[2 * i + 1] + forces[2 * i + 1] * inv * dt) * damp;
      const speed = Math.hypot(vx, vy);
      if (speed > maxSpeed) {
        vx *= maxSpeed / speed;
        vy *= maxSpeed / speed;
      }
      velocities[2 * i] = vx;
      velocities[2 * i + 1] = vy;
      positions[2 * i] += vx * dt;
      positions[2 * i + 1] += vy * dt;
    }
  }

  return { count, positions, velocities, restPose, step };
}
