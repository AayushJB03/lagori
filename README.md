# Lagori

The Indian street game of seven stones, in the browser. Smash the stack, rebuild it, don't get hit.

**Phone:** flick up to throw. Drag to run, lift your thumb by the stack to place a stone neatly, tap to dash.
**Laptop:** drag the mouse up to throw. WASD or arrows to run, Space to dash, P to pause.

- Knock down 4 or more stones within 3 throws, then rebuild all 7.
- A red line shows a throw coming. Hit on the full and that kid is out. You have three; one returns every second round.
- Slow down to place a stone neatly. Barge through and the tower leans.
- Dash through a loose ball to kick it away.

## Run it

```
npm install
npm run dev              # http://localhost:5273
npm run dev -- --host    # also open it on a phone on the same Wi-Fi
npm test                 # physics checks, then bots play full matches
npm run build            # static site in dist/
```

## How it's built

Three.js draws, Rapier does the physics, Vite builds. Sound and music are synthesised in code; there are no model, image or audio files to load.

| File | What it does |
|---|---|
| `src/sim.js` | Physics: stones, ball, throwing, placing |
| `src/game.js` | Rules, opponents, difficulty, scoring (no graphics, so bots can test it) |
| `src/world.js` | The lane, characters, particles |
| `src/audio.js` | Sound effects and the dhol loop |
| `src/main.js` | Input, camera, slow motion, menus |
