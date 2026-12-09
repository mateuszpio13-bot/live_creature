// Panel pokoju hosta: kod, link z przyciskiem kopiowania i miejsce na QR.
// Na razie bez danych — kod pokaże sieć (E3-01, E3-04), link, kopiowanie i QR doda E3-05.

/**
 * @returns {{ element: HTMLElement, destroy: () => void }}
 */
export function createRoomPanel() {
  const element = document.createElement('section');
  element.className = 'room';
  element.setAttribute('aria-label', 'Pokój');
  element.innerHTML = `
    <div class="room__main">
      <div class="room__code-block">
        <p class="room__label">Kod pokoju</p>
        <p class="room__code room__code--empty"><span aria-hidden="true">····</span><span
          class="visually-hidden">Kod pokoju jeszcze nie istnieje</span></p>
      </div>
      <div class="room__qr" role="img" aria-label="Tu pojawi się kod QR do zeskanowania telefonem">
        <span>QR</span>
      </div>
    </div>
    <div class="room__link-row">
      <input class="input room__link" type="text" readonly value=""
        placeholder="Link dla gościa pojawi się tutaj" aria-label="Link dla gościa">
      <button type="button" class="button button--small room__copy" disabled>Kopiuj</button>
    </div>`;

  return {
    element,
    destroy() {
      element.remove();
    },
  };
}
