// Panel pokoju hosta: kod, kod QR i link z przyciskiem kopiowania. Kod i link podaje app.js z sesji sieci;
// panel je pokazuje, rysuje z linku QR (qr-code.js) i kopiuje link do schowka.

import { APP_CONFIG } from '../config/app-config.js';
import { logger } from '../utils/logger.js';
import { createQrSvg, loadQrLibrary, qrMatrix } from './qr-code.js';

const { copyFeedbackMs } = APP_CONFIG.room;
const COPY_LABEL = 'Kopiuj';
const QR_PLACEHOLDER_LABEL = 'Tu pojawi się kod QR do zeskanowania telefonem';

// Zastępnik kodu, zanim pokój powstanie (albo gdy nie powstał): kropki dla oka, zdanie dla czytnika ekranu.
const EMPTY_CODE = `<span aria-hidden="true">····</span><span
  class="visually-hidden">Kod pokoju jeszcze nie istnieje</span>`;

/**
 * Czy adres prowadzi tylko do tego komputera (localhost, 127.x.x.x, ::1) — wtedy telefon go nie otworzy.
 * Zdarza się przy pracy na serwerze deweloperskim; na hostingu (D-15) nigdy.
 * @param {string} href
 */
export function isLocalOnlyUrl(href) {
  let host;
  try {
    host = new URL(href).hostname;
  } catch {
    return false;
  }
  return host === 'localhost' || host.endsWith('.localhost') || host === '[::1]' || /^127(\.\d{1,3}){3}$/.test(host);
}

/**
 * @returns {{
 *   element: HTMLElement,
 *   setRoom: (room: { code: string, link: string } | null) => void,
 *   destroy: () => void,
 * }} setRoom — istniejący pokój (kod i link dla gościa) albo null, gdy pokoju nie ma
 */
export function createRoomPanel() {
  const element = document.createElement('section');
  element.className = 'room';
  element.setAttribute('aria-label', 'Pokój');
  element.innerHTML = `
    <div class="room__main">
      <div class="room__code-block">
        <p class="room__label">Kod pokoju</p>
        <p class="room__code room__code--empty">${EMPTY_CODE}</p>
      </div>
      <div class="room__qr" role="img" aria-label="${QR_PLACEHOLDER_LABEL}"><span>QR</span></div>
    </div>
    <div class="room__link-row">
      <input class="input room__link" type="text" readonly value=""
        placeholder="Link dla gościa pojawi się tutaj" aria-label="Link dla gościa">
      <button type="button" class="button button--small room__copy" disabled>${COPY_LABEL}</button>
    </div>
    <p class="room__note room__copy-hint" hidden>Link jest zaznaczony — skopiuj go ręcznie (Ctrl+C).</p>
    <p class="room__note room__local-note" hidden>Telefon nie otworzy adresu tego komputera. Otwórz tę stronę
      adresem z sieci lokalnej (192.168…), który podaje serwer.</p>
    <p class="visually-hidden room__announce" aria-live="polite"></p>`;
  const codeElement = element.querySelector('.room__code');
  const linkInput = element.querySelector('.room__link');
  const copyButton = element.querySelector('.room__copy');
  const copyHint = element.querySelector('.room__copy-hint');
  const localNote = element.querySelector('.room__local-note');
  const announce = element.querySelector('.room__announce');
  const qrBox = element.querySelector('.room__qr');
  let feedbackTimer = null;
  // Numer ostatniego zlecenia QR: wynik wczytywania biblioteki dla poprzedniego pokoju (albo po zamknięciu
  // panelu) przychodzi za późno i jest pomijany.
  let qrRequest = 0;

  function showQrPlaceholder() {
    qrRequest += 1;
    qrBox.hidden = false;
    qrBox.classList.remove('room__qr--ready');
    qrBox.innerHTML = '<span>QR</span>';
    qrBox.setAttribute('aria-label', QR_PLACEHOLDER_LABEL);
  }

  async function showQr({ code, link }) {
    const request = qrRequest;
    try {
      const qrcode = await loadQrLibrary();
      if (request !== qrRequest) return;
      qrBox.replaceChildren(createQrSvg(qrMatrix(qrcode, link)));
      qrBox.classList.add('room__qr--ready');
      qrBox.setAttribute('aria-label', `Kod QR z linkiem do pokoju ${code} — zeskanuj go aparatem telefonu`);
    } catch (error) {
      if (request !== qrRequest) return;
      // Bez QR pokój działa dalej: zostają kod i link. Brak pliku biblioteki to błąd wdrożenia — do konsoli.
      logger.error('qr', error);
      qrBox.hidden = true;
    }
  }

  function resetCopyFeedback() {
    clearTimeout(feedbackTimer);
    copyButton.textContent = COPY_LABEL;
    copyHint.hidden = true;
    announce.textContent = '';
  }

  function showCopyResult(copied) {
    resetCopyFeedback();
    copyButton.textContent = copied ? 'Skopiowano' : 'Zaznaczono';
    // Porażka zostawia zaznaczony link i podpowiedź na stałe (do następnej próby): użytkownik musi coś zrobić.
    copyHint.hidden = copied;
    announce.textContent = copied ? 'Link skopiowany.' : copyHint.textContent;
    feedbackTimer = setTimeout(() => {
      copyButton.textContent = COPY_LABEL;
      announce.textContent = '';
    }, copyFeedbackMs);
  }

  // Schowek przez Clipboard API działa tylko na stronie bezpiecznej (HTTPS, localhost). Na adresie
  // http://192.168… z serwera deweloperskiego go nie ma — wtedy zostaje stare kopiowanie zaznaczenia,
  // a gdy i ono zawiedzie, zaznaczony link do skopiowania ręcznie.
  async function copyLink() {
    const link = linkInput.value;
    if (!link) return;
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(link);
        copied = true;
      }
    } catch {
      /* brak zgody przeglądarki — niżej zapasowa droga */
    }
    if (linkInput.value !== link) return; // w międzyczasie zmienił się pokój
    if (!copied) {
      linkInput.focus();
      linkInput.select();
      try {
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      }
    }
    showCopyResult(copied);
  }

  // Kliknięcie w pole zaznacza cały link — do skopiowania ręcznego wystarczy wtedy skrót.
  const selectLink = () => linkInput.select();
  linkInput.addEventListener('focus', selectLink);
  copyButton.addEventListener('click', copyLink);

  // Sesja zgłasza każdą zmianę stanu (gość się łączy, wychodzi…), a pokój zostaje ten sam — wtedy nic
  // się nie zmienia: QR nie miga, a „Skopiowano” nie znika przed czasem.
  let shownKey = null;

  function setRoom(room) {
    const key = room ? `${room.code} ${room.link}` : null;
    if (key === shownKey) return;
    shownKey = key;
    codeElement.classList.toggle('room__code--empty', !room);
    // Kod i link trafiają na stronę wyłącznie jako tekst.
    if (room) codeElement.textContent = room.code;
    else codeElement.innerHTML = EMPTY_CODE;
    linkInput.value = room?.link ?? '';
    copyButton.disabled = !room;
    localNote.hidden = !room || !isLocalOnlyUrl(room.link);
    resetCopyFeedback();
    showQrPlaceholder();
    if (room) showQr(room);
  }

  return {
    element,
    setRoom,
    destroy() {
      clearTimeout(feedbackTimer);
      qrRequest += 1;
      linkInput.removeEventListener('focus', selectLink);
      copyButton.removeEventListener('click', copyLink);
      element.remove();
    },
  };
}
