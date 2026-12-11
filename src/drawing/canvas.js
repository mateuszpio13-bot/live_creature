// Płótno dopasowane do kontenera: ostra rozdzielczość (devicePixelRatio) i ponowne rysowanie po zmianie rozmiaru.
// Treść nie jest kopiowana jako bitmapa — po każdej zmianie rozmiaru (i po odzyskaniu utraconego kontekstu)
// woła się `draw`, który rysuje ją od nowa z modelu. Dzięki temu obrót telefonu czy zmiana okna niczego
// nie gubią i nie rozmywają. Tu jest też rysowanie kresek rysunku (K-1) — to samo u gościa i u hosta.

import { traceSmoothPath } from './smoothing.js';

// Style niezbędne do działania modułu ustawiane wprost, niezależnie od arkuszy CSS: płótno nie może wpływać
// na rozmiar kontenera, inaczej większy bufor powiększałby kontener, a ResizeObserver — znowu bufor (pętla).
const CANVAS_STYLE = 'position:absolute;inset:0;width:100%;height:100%;display:block';

/**
 * Rozmiar bufora płótna w pikselach urządzenia dla rozmiaru CSS i gęstości ekranu.
 * @param {number} cssWidth
 * @param {number} cssHeight
 * @param {number} dpr
 * @returns {{ width: number, height: number }}
 */
export function backingSize(cssWidth, cssHeight, dpr) {
  const ratio = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  return {
    width: Math.max(1, Math.round(cssWidth * ratio)),
    height: Math.max(1, Math.round(cssHeight * ratio)),
  };
}

/**
 * Skala kartki wpisanej w obszar z zachowaniem proporcji: ile pikseli CSS ma jedna jednostka rysunku.
 * @param {{ width: number, height: number }} drawing wymiary kartki (K-1)
 * @param {{ width: number, height: number }} size obszar w pikselach CSS
 * @returns {number} 0 dla obszaru o zerowym rozmiarze
 */
export function sheetScale(drawing, size) {
  return Math.min(size.width / drawing.width, size.height / drawing.height);
}

/**
 * Ustawia na kontekście przejście z jednostek rysunku do pikseli CSS: kartka wpisana w obszar `size`
 * z zachowaniem proporcji i wyśrodkowana. Wspólne dla kartki i sceny stworka — bez save/restore,
 * o to dba wołający. Punkty przeliczają tak samo sheetToScene i sceneToSheet.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{ width: number, height: number }} drawing wymiary kartki (K-1)
 * @param {{ width: number, height: number }} size obszar w pikselach CSS
 */
export function applySheetTransform(ctx, drawing, size) {
  const scale = sheetScale(drawing, size);
  ctx.translate((size.width - drawing.width * scale) / 2, (size.height - drawing.height * scale) / 2);
  ctx.scale(scale, scale);
}

/**
 * Punkt kartki (jednostki rysunku) → punkt obszaru `size` w pikselach CSS: to samo przejście,
 * które applySheetTransform ustawia na kontekście.
 * @param {{ width: number, height: number }} drawing
 * @param {{ width: number, height: number }} size
 * @param {number} x
 * @param {number} y
 * @returns {{ x: number, y: number }}
 */
export function sheetToScene(drawing, size, x, y) {
  const scale = sheetScale(drawing, size);
  return {
    x: (size.width - drawing.width * scale) / 2 + x * scale,
    y: (size.height - drawing.height * scale) / 2 + y * scale,
  };
}

/**
 * Punkt obszaru `size` w pikselach CSS → jednostki rysunku: odwrotność sheetToScene. Punkt poza
 * kartką (pas obok wpisanej kartki) daje wartości spoza 0…width i 0…height. Obszar o zerowym
 * rozmiarze daje wartości nieskończone albo NaN — sprawdza je wołający.
 * @param {{ width: number, height: number }} drawing
 * @param {{ width: number, height: number }} size
 * @param {number} x
 * @param {number} y
 * @returns {{ x: number, y: number }}
 */
export function sceneToSheet(drawing, size, x, y) {
  const scale = sheetScale(drawing, size);
  return {
    x: (x - (size.width - drawing.width * scale) / 2) / scale,
    y: (y - (size.height - drawing.height * scale) / 2) / scale,
  };
}

/**
 * Rysuje jedną kreskę (K-1) w jednostkach rysunku — styl (kolor, zakończenia) ustawia wołający.
 * To ta jedna funkcja rysowania kreski dla gościa, hosta i stworka (K-1): wszędzie te same
 * gładkie krzywe, kropki jako koła i grubość kreski.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{ points: ReadonlyArray<number>, lineWidth: number }} stroke
 */
export function drawStroke(ctx, stroke) {
  const { points, lineWidth } = stroke;
  ctx.beginPath();
  if (points.length === 2) {
    // Kropka (np. oko): odcinek zerowej długości nie w każdej przeglądarce dostaje okrągłe
    // zakończenie, więc rysujemy koło wprost.
    ctx.arc(points[0], points[1], lineWidth / 2, 0, 2 * Math.PI);
    ctx.fill();
  } else {
    ctx.lineWidth = lineWidth;
    traceSmoothPath(ctx, points);
    ctx.stroke();
  }
}

/**
 * Rysuje kreski rysunku (K-1) na kontekście ustawionym w pikselach CSS (jak w `draw` z createCanvas).
 * Kartka jest wpisana w obszar `size` z zachowaniem proporcji i wyśrodkowana: na scenie hosta o innym
 * kształcie rysunek nie jest rozciągany. U gościa płótno ma już proporcje kartki, więc kartka wypełnia
 * je całe — tak, jak wejście wskaźnika przelicza położenie. Kreski są gładkimi krzywymi (smoothing.js),
 * każda swoją grubością z K-1 (w jednostkach rysunku, więc skaluje się razem z kartką).
 * @param {CanvasRenderingContext2D} ctx
 * @param {{ width: number, height: number, strokes: ReadonlyArray<{ points: ReadonlyArray<number>, lineWidth: number }> }} drawing
 * @param {{ width: number, height: number }} size
 * @param {{ color: string }} style
 */
export function drawStrokes(ctx, drawing, size, style) {
  const { strokes } = drawing;
  if (strokes.length === 0) return;
  ctx.save();
  applySheetTransform(ctx, drawing, size);
  ctx.strokeStyle = style.color;
  ctx.fillStyle = style.color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Pętla po indeksach, bez tworzenia obiektów: na hoście to samo rysowanie idzie w każdej klatce (§4.4).
  for (let s = 0; s < strokes.length; s += 1) drawStroke(ctx, strokes[s]);
  ctx.restore();
}

/**
 * Tworzy płótno wypełniające kontener. Rozmiar kontenera musi wynikać z CSS, a nie z jego treści;
 * kontener niepozycjonowany dostaje `position: relative`, żeby płótno wypełniało właśnie jego.
 * `draw` dostaje kontekst przeskalowany tak, że rysuje się w pikselach CSS (0…width, 0…height).
 * Obiekt rozmiaru jest tylko do odczytu i powstaje wyłącznie przy zmianie rozmiaru.
 * `redraw` rysuje od razu; `requestRedraw` — raz, przed najbliższą klatką, choćby wołano je wiele razy.
 * Gdy płótno ma własną pętlę animacji (stworek u hosta), rysuje tylko ona: `requestRedraw` dołożyłby
 * drugie pełne przerysowanie w tej samej klatce (§4.4).
 * @param {HTMLElement} container
 * @param {{ draw: (ctx: CanvasRenderingContext2D, size: Readonly<{ width: number, height: number }>) => void, label?: string }} options
 * @returns {{ canvas: HTMLCanvasElement, redraw: () => void, requestRedraw: () => void, destroy: () => void }}
 */
export function createCanvas(container, { draw, label }) {
  const canvas = document.createElement('canvas');
  canvas.style.cssText = CANVAS_STYLE;
  if (label) {
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', label);
  }
  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
  const ctx = canvas.getContext('2d');
  container.append(canvas);

  // Ten sam obiekt aż do zmiany rozmiaru: redraw() wołane w pętli animacji (etap 4)
  // nie może tworzyć nowych obiektów w każdej klatce (§4.4).
  let cssSize = Object.freeze({ width: 0, height: 0 });

  function redraw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (cssSize.width === 0 || cssSize.height === 0) return;
    // Skala z rzeczywistego bufora, a nie z devicePixelRatio — po zaokrągleniu oba mogą się minimalnie różnić.
    ctx.setTransform(canvas.width / cssSize.width, 0, 0, canvas.height / cssSize.height, 0, 0);
    draw(ctx, cssSize);
  }

  // Jedno zdarzenie wskaźnika niesie kilka punktów, a każdy zmienia model — płótno i tak pokaże
  // tylko jedną klatkę, więc wszystkie zmiany z jej czasu rysujemy jednym przebiegiem.
  let frameRequest = 0;
  const onFrame = () => {
    frameRequest = 0;
    redraw();
  };
  function requestRedraw() {
    if (!frameRequest) frameRequest = requestAnimationFrame(onFrame);
  }

  function resize() {
    const rect = container.getBoundingClientRect();
    if (rect.width !== cssSize.width || rect.height !== cssSize.height) {
      cssSize = Object.freeze({ width: rect.width, height: rect.height });
    }
    // Rozmiar liczymy zawsze z devicePixelRatio, a nie z devicePixelContentBoxSize: ten drugi
    // nie uwzględnia emulowanej gęstości w narzędziach testowych, więc wynik byłby nie do sprawdzenia.
    const next = backingSize(rect.width, rect.height, window.devicePixelRatio);
    // Przypisanie width/height czyści płótno, więc robimy je tylko przy rzeczywistej zmianie.
    if (canvas.width !== next.width) canvas.width = next.width;
    if (canvas.height !== next.height) canvas.height = next.height;
    // Rysowanie od razu, w tym samym wywołaniu: ResizeObserver działa przed odmalowaniem klatki,
    // więc użytkownik nie zobaczy pustego płótna.
    redraw();
  }

  // Zmianę samej gęstości ekranu (powiększenie, przeniesienie okna na inny monitor) zgłasza ResizeObserver
  // w trybie device-pixel-content-box. Przeglądarki bez tego trybu (np. Safari) odrzucają go wyjątkiem —
  // wtedy zastępuje go nasłuch zapytania o gęstość.
  const observer = new ResizeObserver(resize);
  let densityQuery = null;
  const onDensityChange = () => {
    watchDensity();
    resize();
  };
  function watchDensity() {
    densityQuery?.removeEventListener('change', onDensityChange);
    densityQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    densityQuery.addEventListener('change', onDensityChange);
  }
  try {
    observer.observe(container, { box: 'device-pixel-content-box' });
  } catch {
    observer.observe(container);
    watchDensity();
  }

  // Przeglądarka może odebrać płótnu pamięć (np. gdy telefon trzyma kartę w tle);
  // po odzyskaniu kontekst jest pusty, więc treść trzeba narysować od nowa.
  canvas.addEventListener('contextrestored', redraw);

  return {
    canvas,
    redraw,
    requestRedraw,
    destroy() {
      cancelAnimationFrame(frameRequest);
      observer.disconnect();
      densityQuery?.removeEventListener('change', onDensityChange);
      canvas.removeEventListener('contextrestored', redraw);
      canvas.remove();
    },
  };
}
