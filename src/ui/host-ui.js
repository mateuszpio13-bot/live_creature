// Widok hosta: scena-tło na całe okno, panel pokoju, kartka gościa, pole stworka i przycisk OŻYW.
// Kartka gościa stoi w wolnej części ekranu obok panelu i pojawia się z pierwszym rysunkiem od gościa
// (migawka po połączeniu) — wcześniej nie wiadomo, jakie ma proporcje (D-14). Po OŻYW kartka się chowa,
// a stworek staje w jej polu siatki (decyzja E4-06): dostaje całą wolną przestrzeń i nic na niego nie
// nachodzi; kolejne OŻYW podmienia stworka na aktualny rysunek, więc kartka nie musi wracać sama.
// Silnikiem stworka zarządza app.js (cykl życia ekranu) — widok tylko zgłasza kliknięcie OŻYW
// i przełącza pola (§3.3: ui bez fizyki).

import { createCanvas, drawStrokes } from '../drawing/canvas.js';
import { createRoomPanel } from './room-ui.js';
import { createNotice, createStatusIndicator } from './status-ui.js';

/**
 * @param {HTMLElement} container
 * @param {{
 *   drawing: ReturnType<typeof import('../drawing/strokes.js').createDrawing>,
 *   onAnimate?: () => void,
 * }} options
 *   drawing — rysunek gościa u hosta (K-1), który tworzy app.js, a wypełnia sesja sieci;
 *   onAnimate — kliknięcie czynnego OŻYW (app.js ożywia wtedy aktualną migawkę rysunku)
 * @returns {{
 *   setStatus: (state: string) => void,
 *   setRoom: (room: { code: string, link: string } | null) => void,
 *   setRoomVisible: (visible: boolean) => void,
 *   setCreatureVisible: (visible: boolean) => void,
 *   creatureMount: HTMLElement,
 *   showNotice: ReturnType<typeof createNotice>['show'],
 *   hideNotice: () => void,
 *   focus: () => void,
 *   destroy: () => void,
 * }} komunikat o połączeniu stoi w panelu pod stanem, którego dotyczy; setRoomVisible(false) chowa
 *   dane pokoju (kod, QR, link), gdy pokoju nie ma i nie będzie bez działania użytkownika;
 *   creatureMount — kontener sceny stworka (K-3), setCreatureVisible przełącza kartkę ↔ stworka
 */
export function createHostView(container, { drawing, onAnimate }) {
  const view = document.createElement('section');
  view.className = 'host';
  view.setAttribute('aria-label', 'Widok hosta');
  view.innerHTML = `
    <div class="host__scene" role="img" aria-label="Scena stworka"></div>
    <aside class="host__panel">
      <header class="host__panel-header">
        <h1 class="host__title" tabindex="-1">Live Creature</h1>
        <div class="host__status"></div>
      </header>
    </aside>
    <div class="host__stage" hidden>
      <div class="host__sheet">
        <p class="host__sheet-hint">Tu pojawi się rysunek gościa</p>
      </div>
    </div>
    <div class="host__creature" hidden></div>
    <div class="host__actions">
      <button type="button" class="button button--primary host__animate" disabled
        aria-describedby="host-animate-hint">OŻYW</button>
      <p id="host-animate-hint" class="host__hint">Przycisk ożyje, gdy gość coś narysuje.</p>
    </div>`;

  const panel = view.querySelector('.host__panel');
  const notice = createNotice();
  const roomPanel = createRoomPanel();
  panel.append(notice.element, roomPanel.element);
  const status = createStatusIndicator('host');
  view.querySelector('.host__status').append(status.element);
  container.append(view);

  const title = view.querySelector('.host__title');

  // Te same kreski co u gościa: kolor tuszu z motywu, a grubość każdej kreski z rysunku (K-1) — na większej
  // kartce hosta kreska jest proporcjonalnie tak samo gruba jak u gościa.
  const strokeStyle = {
    color: getComputedStyle(view).getPropertyValue('--ink').trim(),
  };
  const stage = view.querySelector('.host__stage');
  const sheetHint = view.querySelector('.host__sheet-hint');
  const sheet = createCanvas(view.querySelector('.host__sheet'), {
    label: 'Rysunek gościa',
    draw: (ctx, size) => drawStrokes(ctx, drawing, size, strokeStyle),
  });

  // Pole stworka i OŻYW: kartka i stworek dzielą jedno pole siatki, widać dokładnie jedno z nich.
  const creatureMount = view.querySelector('.host__creature');
  const animateButton = view.querySelector('.host__animate');
  const animateHint = view.querySelector('.host__hint');
  let creatureShown = false;
  let stageReady = false; // kartka ma sens dopiero od pierwszej migawki gościa (proporcje, D-14)
  const showStage = () => {
    stage.hidden = creatureShown || !stageReady;
  };

  // Podpowiedź tylko na pustej kartce; atrybut zmieniany tylko przy zmianie stanu, nie przy każdym punkcie.
  let shownEmpty = null;
  const showEmptiness = () => {
    if (drawing.isEmpty === shownEmpty) return;
    shownEmpty = drawing.isEmpty;
    sheetHint.hidden = !shownEmpty;
  };

  // OŻYW i jego podpowiedź idą za stanem rysunku i stworka; tekst zmieniany tylko przy zmianie
  // stanu, nie przy każdym punkcie kreski.
  let animateState = '';
  const showAnimateState = () => {
    const next = `${drawing.isEmpty ? 'empty' : 'ready'}|${creatureShown}`;
    if (next === animateState) return;
    animateState = next;
    animateButton.disabled = drawing.isEmpty;
    animateHint.textContent = drawing.isEmpty
      ? 'Przycisk ożyje, gdy gość coś narysuje.'
      : creatureShown
        ? 'OŻYW podmieni stworka na aktualny rysunek gościa.'
        : 'Ożyw rysunek gościa.';
  };
  animateButton.addEventListener('click', () => {
    if (!drawing.isEmpty) onAnimate?.();
  });

  // Rysunek hosta zmienia tylko sieć: migawka (`load`) niesie kartkę gościa, zmiany — kreski.
  const unsubscribe = drawing.subscribe((change) => {
    if (change.type === 'load') {
      view.style.setProperty('--sheet-aspect', String(drawing.width / drawing.height));
      stageReady = true;
      showStage();
    }
    showEmptiness();
    showAnimateState();
    sheet.requestRedraw();
  });
  showEmptiness();
  showAnimateState();

  return {
    setStatus: status.set,
    setRoom: roomPanel.setRoom,
    setRoomVisible: (visible) => {
      roomPanel.element.hidden = !visible;
    },
    setCreatureVisible: (visible) => {
      creatureShown = visible;
      creatureMount.hidden = !visible;
      showStage();
      animateState = ''; // wymuś odświeżenie podpowiedzi OŻYW
      showAnimateState();
    },
    creatureMount,
    showNotice: notice.show,
    hideNotice: notice.hide,
    focus: () => title.focus(),
    destroy() {
      unsubscribe();
      sheet.destroy();
      roomPanel.destroy();
      view.remove();
    },
  };
}
