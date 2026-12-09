# Live Creature — wskaźnik dla asystenta

Jedynym źródłem prawdy o projekcie jest `plan_pracy_live_creature.md`. Ten plik celowo nie zawiera wiedzy o projekcie — pokazuje tylko, gdzie ona jest.

- Na starcie każdego okna rozmowy hook `SessionStart` (`.claude/hooks/session-briefing.mjs`) wstrzykuje blok „LIVE CREATURE — BRIEFING SESJI”: zasady, stan bieżący i zadania aktywnego etapu.
- Jeśli tego bloku nie ma w rozmowie, hook nie zadziałał. Powiedz o tym użytkownikowi, uruchom `node .claude/hooks/session-briefing.mjs --podglad` i potraktuj wynik jako briefing; gdyby skrypt też zawiódł, przeczytaj z planu tylko sekcję 0 i sekcję aktywnego etapu.
- Wiadomość użytkownika zaczynająca się od „START ETAPU” znaczy: wykonaj listę „Start” z sekcji 0.3 briefingu dla aktywnego etapu (albo dla etapu o podanym numerze).
- Pracuj wyłącznie w folderze `live_creature`. Niczego nie pobieraj ani nie instaluj bez wyraźnej zgody użytkownika. (Powtórzone z planu celowo: ta zasada obowiązuje także wtedy, gdy hook zawiedzie.)
