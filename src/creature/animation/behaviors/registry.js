// Rejestr trybów stworka (K-4): nowy tryb to plik w tym katalogu i jeden wpis tutaj — silnik
// (creature.js, rig) się nie zmienia. Nazwy są unikalne, a 'idle' jest wymagany: to tryb startowy
// i powrót po błędzie. Kolejność rejestru to kolejność przycisków trybów u hosta i gościa
// (BEHAVIOR_NAMES, K-3): 'idle' pierwszy.

import { EXPLORER } from './explorer.js';
import { FOLLOWER } from './follower.js';
import { IDLE } from './idle.js';
import { PARTY } from './party.js';

/** @type {ReadonlyArray<import('../behavior-manager.js').Behavior>} */
export const BEHAVIORS = Object.freeze([IDLE, EXPLORER, FOLLOWER, PARTY]);
