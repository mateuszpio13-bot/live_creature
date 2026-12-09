// Jedno miejsce na błędy i ostrzeżenia (§4.1). Powtórka tego samego komunikatu w krótkim czasie
// (np. w każdej klatce albo przy każdej próbie połączenia) nie zalewa konsoli: trafia do niej raz
// na okno czasowe, a następny wpis mówi, ile powtórzeń pominięto. Nowe zdarzenie po upływie okna
// jest znowu widoczne — druga awaria po kilku minutach nie może zniknąć z logu.

import { APP_CONFIG } from '../config/app-config.js';

/**
 * @param {{
 *   sink?: Pick<Console, 'error' | 'warn' | 'info'>,
 *   debug?: boolean,
 *   repeatWindowMs?: number,
 *   maxTrackedKeys?: number,
 *   now?: () => number,
 * }} [options]
 *   sink — dokąd pisać (domyślnie console; w testach atrapa), debug — czy pokazywać `info`,
 *   now — zegar (w testach sterowany ręcznie).
 */
export function createLogger({
  sink = console,
  debug = false,
  repeatWindowMs = APP_CONFIG.log.repeatWindowMs,
  maxTrackedKeys = APP_CONFIG.log.maxTrackedKeys,
  now = () => Date.now(),
} = {}) {
  /** klucz komunikatu → kiedy ostatnio wypisany i ile powtórzeń od tego czasu pominięto */
  const recent = new Map();
  let showInfo = debug;

  function report(level, context, detail) {
    const message = detail instanceof Error ? detail.message : String(detail ?? '');
    const key = `${level}|${context}|${message}`;
    const time = now();
    const seen = recent.get(key);
    if (seen && time - seen.at < repeatWindowMs) {
      seen.skipped += 1;
      return false;
    }
    const suffix = seen?.skipped ? ` (pominięte powtórzenia: ${seen.skipped})` : '';
    // Usunięcie i ponowne wstawienie przesuwa klucz na koniec Map — najstarszy jest zawsze pierwszy.
    recent.delete(key);
    recent.set(key, { at: time, skipped: 0 });
    if (recent.size > maxTrackedKeys) recent.delete(recent.keys().next().value);
    sink[level](`[${context}] ${message}${suffix}`, ...(detail instanceof Error ? [detail] : []));
    return true;
  }

  return {
    error: (context, detail) => report('error', context, detail),
    warn: (context, detail) => report('warn', context, detail),
    info: (context, detail) => (showInfo ? report('info', context, detail) : false),
    /** Tryb diagnostyczny: konsola dostaje też wpisy `info` (włącza go app.js — §4.3). */
    setDebug(on) {
      showInfo = Boolean(on);
    },
  };
}

/** Wspólny logger aplikacji. */
export const logger = createLogger();
