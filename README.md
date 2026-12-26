# Lagori

The Indian street game of seven stones, in the browser. Smash the stack, rebuild it, don't get hit.

**[Play it now](https://lagori-kappa.vercel.app/)** on your phone or laptop. Nothing to install.

![The ball bursting the stack of seven stones in a sunlit lane](docs/smash.jpg)

| Dodge the throw | Finish the stack |
|---|---|
| ![Carrying a stone while a red line warns of a throw](docs/dodge.jpg) | ![A player cheering behind the rebuilt stack as petals fall](docs/win.jpg) |

On a phone:

<p>
  <img src="docs/phone-title.jpg" width="24%" alt="Title screen on a phone">
  <img src="docs/phone-smash.jpg" width="24%" alt="Smashing the stack on a phone">
  <img src="docs/phone-dodge.jpg" width="24%" alt="Dodging a throw on a phone">
  <img src="docs/phone-win.jpg" width="24%" alt="Winning a round on a phone">
</p>

## How to play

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

## License

[MIT](LICENSE)
