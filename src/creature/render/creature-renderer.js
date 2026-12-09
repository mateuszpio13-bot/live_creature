// Renderer stworka (E4-04/05): rysuje zdeformowane kreski z szkieletu (rig.strokes) i oczy na scenie.
// Kreski idą przez drawStroke z drawing/canvas.js — K-1 wymaga, żeby host i stworek rysowali je tą
// samą funkcją (te same gładkie krzywe, kropki jako koła, grubość każdej kreski): ożywiony rysunek
// wygląda dokładnie jak na kartce, różni się tylko pozą. Mrugnięcie ściska kreskę narysowanego oka
// wokół jego bieżącego środka; oko dorysowane (rysunek nie miał oczu) to koło spłaszczane do szparki.
// Wszystko, co klatkowe, jest nadpisywane w miejscu (poza w rig.strokes, stan oczu z blinking.js) —
// klatka niczego nie tworzy (§4.4).

import { applySheetTransform, drawStroke } from '../../drawing/canvas.js';

/**
 * @param {{
 *   width: number,
 *   height: number,
 *   strokes: Array<{ points: Float64Array | number[], lineWidth: number }>,
 *   style: { color: string },
 *   eyes?: Array<{ strokeIndex: number, x: number, y: number, radius: number, openness: number }>,
 * }} options wymiary kartki z migawki K-1 (skala stworka), zdeformowane kreski z rig-a,
 *   styl atramentu sceny i stan oczu z blinking.js (aktualizowany w miejscu)
 * @returns {{ draw: (ctx: CanvasRenderingContext2D, size: { width: number, height: number }) => void }}
 *   draw pasuje do wywołania z createCanvas: scena w pikselach CSS, kartka wpisana i wyśrodkowana.
 */
export function createCreatureRenderer({ width, height, strokes, style, eyes = [] }) {
  const sheet = { width, height };
  // Które kreski są oczami — raz, nie w klatce.
  const eyeByStroke = new Map();
  for (const eye of eyes) {
    if (eye.strokeIndex >= 0) eyeByStroke.set(eye.strokeIndex, eye);
  }
  return {
    draw(ctx, size) {
      ctx.save();
      applySheetTransform(ctx, sheet, size);
      ctx.strokeStyle = style.color;
      ctx.fillStyle = style.color;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 0; i < strokes.length; i += 1) {
        const eye = eyeByStroke.get(i);
        if (eye && eye.openness < 1) {
          // Mrugnięcie: ścisk w pionie wokół bieżącego środka oka (środek jedzie za szkieletem).
          ctx.save();
          ctx.translate(eye.x, eye.y);
          ctx.scale(1, eye.openness);
          ctx.translate(-eye.x, -eye.y);
          drawStroke(ctx, strokes[i]);
          ctx.restore();
        } else {
          drawStroke(ctx, strokes[i]);
        }
      }
      // Oczy dorysowane (rysunek ich nie miał): koła w skali ciała, mrugnięcie spłaszcza je do szparki.
      for (let i = 0; i < eyes.length; i += 1) {
        const eye = eyes[i];
        if (eye.strokeIndex >= 0) continue;
        ctx.beginPath();
        ctx.ellipse(eye.x, eye.y, eye.radius, eye.radius * eye.openness, 0, 0, 2 * Math.PI);
        ctx.fill();
      }
      ctx.restore();
    },
  };
}
