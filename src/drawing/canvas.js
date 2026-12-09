// Płótno dopasowane do kontenera: ostra rozdzielczość (devicePixelRatio) i ponowne rysowanie po zmianie rozmiaru.
// Treść nie jest kopiowana jako bitmapa — po każdej zmianie rozmiaru (i po odzyskaniu utraconego kontekstu)
// woła się `draw`, który rysuje ją od nowa z modelu. Dzięki temu obrót telefonu czy zmiana okna niczego
// nie gubią i nie rozmywają.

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
 * Tworzy płótno wypełniające kontener. Rozmiar kontenera musi wynikać z CSS, a nie z jego treści;
 * kontener niepozycjonowany dostaje `position: relative`, żeby płótno wypełniało właśnie jego.
 * `draw` dostaje kontekst przeskalowany tak, że rysuje się w pikselach CSS (0…width, 0…height).
 * Obiekt rozmiaru jest tylko do odczytu i powstaje wyłącznie przy zmianie rozmiaru.
 * @param {HTMLElement} container
 * @param {{ draw: (ctx: CanvasRenderingContext2D, size: Readonly<{ width: number, height: number }>) => void, label?: string }} options
 * @returns {{ canvas: HTMLCanvasElement, redraw: () => void, destroy: () => void }}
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
    destroy() {
      observer.disconnect();
      densityQuery?.removeEventListener('change', onDensityChange);
      canvas.removeEventListener('contextrestored', redraw);
      canvas.remove();
    },
  };
}
