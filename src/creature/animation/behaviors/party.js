// Impreza (K-4, E6-04): stworek tańczy w miejscu w stałym takcie — party.tempoBpm z zegara symulacji
// (w E8-04 takt da muzyka). Na każde uderzenie przysiad: głowa szybko schodzi ku ogonowi, który stoi
// jak stopy, i wolniej wraca, a ciało ściska się i odbija — grubość z tego liczy squash & stretch
// (E5-05). Między uderzeniami ciało przechyla się na drugą stronę: na uderzeniu jest w skrajnym
// wychyleniu, a oczy patrzą w stronę wychylenia. Co beatsPerBar uderzeń akcent: głębszy przysiad
// i mocniejszy puls grubości (własny mnożnik trybu, K-4). Falowanie i oddech przyciszone, żeby takt
// czytał się wyraźnie.
// Tor, a nie pchnięcia: tryb dodaje węzłom przyspieszenie, które w liniowym zakresie sprężyn prowadzi
// każdy z nich po zadanym torze — kompensuje jego sprężynę kotwiczącą, tłumienie i masę (sterowanie
// wyprzedzające). Przysiad i wychylenie mają więc zadaną głębokość w osiach ciała przy każdym
// rozkładzie tuszu, najniższy punkt przysiadu wypada na uderzeniu, a lekka głowa nie trzepocze
// mocniej niż ciężki tułów. Sprężyny strukturalne zostają fizyce: ściśnięte odpychają końce ciała,
// co daje naturalne odbicie i rozciągnięcie po przysiadzie.
// Taniec rozkręca się od zera przez startBeats uderzeń: tor zaczyna się w pozie spoczynkowej, więc
// węzły o różnych masach wchodzą w niego razem, bez zgięcia ciała.
// Kotwicy nie rusza: szturchnięcie dodaje się do tańca (odruchy wygrywają, K-4), a po szturchnięciu
// przesuwającym stworek tańczy w nowym miejscu.
// Bez alokacji w kroku (§4.4), bez DOM (D-16); parametry w grupie party, stałe sprężyn z grupy spine (§4.5).

/** @type {import('../behavior-manager.js').Behavior} */
export const PARTY = Object.freeze({
  name: 'party',
  create(body, config) {
    const { chain, axis, masses } = body;
    const { count, positions, velocities } = chain;
    const { dirX, dirY, normX, normY } = axis;
    const settings = config.party;
    const { anchorStiffness, damping } = config.spine;
    const unit = axis.length;
    const beatS = 60 / settings.tempoBpm;
    // Wychylenie: pół okresu na uderzenie, więc strona zmienia się co uderzenie.
    const omega = Math.PI / beatS;
    const dipDepth = settings.dipAxes * unit;
    const leanDepth = settings.leanAxes * unit;
    const gazeReach = settings.gazeAxes * unit;
    // Przysiad: zejście w ostatniej części uderzenia (fall), powrót w pozostałej (rise).
    const fall = settings.dipFraction;
    const rise = 1 - fall;
    const startS = settings.startBeats * beatS;
    // Udział węzła w torze: pełny przy głowie, zero przy ogonie. Przysiad ściska wtedy każdy odcinek
    // tak samo, a wychylenie obraca ciało wokół ogona bez zmiany długości odcinków.
    const share = new Float64Array(count);
    // Sterowanie wyprzedzające: tłumienie i sztywność kotwiczenia na jednostkę masy węzła.
    const drag = new Float64Array(count);
    const spring = new Float64Array(count);
    for (let i = 0; i < count; i += 1) {
      share[i] = 1 - i / (count - 1);
      drag[i] = damping / masses[i];
      spring[i] = anchorStiffness / masses[i];
    }
    const girth = new Float64Array(count).fill(1);

    let beat = 0; // numer uderzenia od wejścia w tryb
    let phase = 0; // faza w uderzeniu 0…1: 0 — uderzenie, najniższy punkt przysiadu
    let side = 1; // strona, ku której ciało przechyla się w tym uderzeniu: ±1 wzdłuż axis.norm
    let elapsed = 0; // czas od wejścia w tryb (s) — rozkręcanie

    function accentOf(n) {
      return n % settings.beatsPerBar === 0 ? settings.accent : 1;
    }

    const self = {
      sway: settings.sway,
      breath: settings.breath,
      girth,
      enter() {
        beat = 0;
        phase = 0;
        side = 1;
        elapsed = 0;
        girth.fill(1);
      },
      update(dt, weight) {
        if (!(dt > 0)) return;
        elapsed += dt;
        phase += dt / beatS;
        if (phase >= 1) {
          const passed = Math.floor(phase);
          phase -= passed;
          beat += passed;
          if (passed % 2 === 1) side = -side;
        }
        // Rozkręcanie e (smootherstep): na początku zero, z zerową prędkością i przyspieszeniem — tor
        // e·y zaczyna się w pozie spoczynkowej. Pochodne po czasie, bo wchodzą do toru.
        let e = 1;
        let e1 = 0;
        let e2 = 0;
        if (elapsed < startS) {
          const x = elapsed / startS;
          e = x * x * x * (10 - 15 * x + 6 * x * x);
          e1 = (30 * x * x * (1 - x) * (1 - x)) / startS;
          e2 = (60 * x * (1 - x) * (1 - 2 * x)) / (startS * startS);
        }
        // Przysiad g: 1 na uderzeniu, 0 na szczycie (faza rise) — dwa kawałki kosinusa, gładkie na
        // złączach. Zejście prowadzi do następnego uderzenia, więc ma jego akcent; na szczycie g = 0,
        // więc zmiana akcentu nie robi skoku.
        let g;
        let g1;
        let g2;
        let accent;
        if (phase < rise) {
          const u = Math.PI * (phase / rise);
          const rate = Math.PI / (rise * beatS);
          g = 0.5 + 0.5 * Math.cos(u);
          g1 = -0.5 * rate * Math.sin(u);
          g2 = -0.5 * rate * rate * Math.cos(u);
          accent = accentOf(beat);
        } else {
          const u = Math.PI * ((phase - rise) / fall);
          const rate = Math.PI / (fall * beatS);
          g = 0.5 - 0.5 * Math.cos(u);
          g1 = 0.5 * rate * Math.sin(u);
          g2 = 0.5 * rate * rate * Math.cos(u);
          accent = accentOf(beat + 1);
        }
        const dip = dipDepth * accent;
        const d0 = dip * g * e;
        const d1 = dip * (g1 * e + g * e1);
        const d2 = dip * (g2 * e + 2 * g1 * e1 + g * e2);
        // Wychylenie t: −side·cos(πφ) — skrajne na uderzeniach, przez środek w połowie uderzenia.
        const tilt = -side * Math.cos(Math.PI * phase);
        const l0 = leanDepth * tilt;
        const l1 = side * leanDepth * omega * Math.sin(Math.PI * phase);
        const l2 = -omega * omega * l0;
        const y0 = l0 * e;
        const y1 = l1 * e + l0 * e1;
        const y2 = l2 * e + 2 * l1 * e1 + l0 * e2;
        // Przyspieszenie węzła po torze: y'' + (c/m)·y' + (k/m)·y, ze skalą udziału węzła i wagą przejścia.
        for (let i = 0; i < count; i += 1) {
          const along = share[i] * (d2 + drag[i] * d1 + spring[i] * d0);
          const across = share[i] * (y2 + drag[i] * y1 + spring[i] * y0);
          velocities[2 * i] += weight * (along * dirX + across * normX) * dt;
          velocities[2 * i + 1] += weight * (along * dirY + across * normY) * dt;
        }
        girth.fill(1 + settings.puff * accent * g * e);
        // Wzrok w stronę wychylenia: punkt z boku głowy, tym dalej, im mocniej ciało jest przechylone.
        const look = gazeReach * tilt * e;
        body.lookAt(positions[0] + normX * look, positions[1] + normY * look);
      },
      exit() {},
    };

    return self;
  },
});
