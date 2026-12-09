// Wygładzanie kresek bez opóźnienia. Dwie części, obie bez DOM:
// 1. Próbkowanie przy wejściu (farEnough): punkt bliżej niż kilka pikseli ekranu od poprzedniego nic nie
//    wnosi do kształtu, a niesie drgania palca i dokłada danych do przesłania — wejście go pomija.
// 2. Interpolacja przy rysowaniu (traceSmoothPath): zamiast łamanej — krzywa przez środki kolejnych
//    odcinków, z zapisanymi punktami jako punktami kontrolnymi. Szybka kreska (rzadkie punkty) wygląda
//    jak łuk, a nie wielokąt. Krzywa zaczyna się w pierwszym i kończy w ostatnim punkcie, więc kreska
//    nie zostaje w tyle za palcem — w przeciwieństwie do filtrów uśredniających położenie.

/**
 * Czy punkt (x, y) leży co najmniej `minDistance` od punktu (fromX, fromY).
 * @param {number} fromX
 * @param {number} fromY
 * @param {number} x
 * @param {number} y
 * @param {number} minDistance
 * @returns {boolean}
 */
export function farEnough(fromX, fromY, x, y, minDistance) {
  const dx = x - fromX;
  const dy = y - fromY;
  return dx * dx + dy * dy >= minDistance * minDistance;
}

/**
 * Wyznacza gładką ścieżkę przez punkty kreski (bez rysowania: wywołujący woła potem stroke()).
 * Punkty pośrednie to punkty kontrolne krzywych kwadratowych między środkami sąsiednich odcinków —
 * krzywa jest gładka w miejscach łączenia. Nie tworzy obiektów: na hoście idzie w każdej klatce (§4.4).
 * Kreskę z jednym punktem (kropkę) rysuje wywołujący osobno.
 * @param {Pick<CanvasRenderingContext2D, 'moveTo' | 'lineTo' | 'quadraticCurveTo'>} path kontekst albo Path2D
 * @param {ReadonlyArray<number>} points płaska lista [x0, y0, x1, y1, …], co najmniej dwa punkty
 */
export function traceSmoothPath(path, points) {
  const last = points.length - 2;
  path.moveTo(points[0], points[1]);
  if (last === 2) {
    path.lineTo(points[2], points[3]);
    return;
  }
  // Od pierwszego punktu prosto do środka pierwszego odcinka, potem łuki od środka do środka
  // wokół kolejnych punktów, a na końcu prosto do ostatniego punktu.
  path.lineTo((points[0] + points[2]) / 2, (points[1] + points[3]) / 2);
  for (let i = 2; i < last; i += 2) {
    path.quadraticCurveTo(points[i], points[i + 1], (points[i] + points[i + 2]) / 2, (points[i + 1] + points[i + 3]) / 2);
  }
  path.lineTo(points[last], points[last + 1]);
}
