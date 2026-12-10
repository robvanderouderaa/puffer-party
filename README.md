# 🐡 Krillion Puffer Party

Party quiz game with **your own questions**. Puffer fish chase krill (points), puff up on streaks, raid each other's krill and tap-race in the Krill Rush mini-game. Plain HTML/CSS/JS, no build step, no server.

*Name interpretation:* **krill = points**, **puffer = the players**, **party = power-ups + mini-games + multiplayer**.

## Play
- **Solo vs bots**: 0–5 bots, each with its own skill (Sleepy 35 % … Genius 98 % correct) and human-like answer delays.
- **Host a party**: you get a 4-letter room code + invite link. Friends open the site on their phone, enter the code, play. Your browser is the game host, so keep that tab open. Empty seats can be filled with bots.
- Points: 100 + speed bonus (up to 100) + streak bonus. 3 in a row = **puffed up** 🐡.
- Power-ups (every 3rd right answer, or Krill Rush win): 🫧 Bubble Pop (50/50), 🐡 Puff Up ×2, 🦐 Krill Raid (steal 100 from leader), 🛡️ Bubble Shield (blocks a raid).
- 🦐 **Krill Rush**: every N questions, 6-second tap race for bonus krill + a power-up.

## Your questions
Open **My questions**: add/edit in the editor, paste text or upload a file, export as JSON/CSV/Markdown. Stored in the browser (localStorage), so export a backup now and then. Multiple choice and short answer (typos forgiven, `|` = alternatives). Samples: [`samples/`](samples/).

```
Q: Which animal puffs up?          Q: Capital of France?
A) Cat                             Answer: Paris | paris france
*B) Pufferfish   (* = correct)     Explain: optional note
C) Dog
```
CSV: `question,answer,wrong1,wrong2,wrong3` (no wrongs = short answer). JSON: `[{"q":"..","options":[..],"correct":1},{"q":"..","answers":[".."]}]`.
In multiplayer the **host's** questions are used.

## Accessibility
Lexend font, big buttons (≥56 px), text size A / A+ / A++, high contrast, calm mode (no motion), shapes + letters not just colours, **read-aloud** (Web Speech API, 🔊 button or auto), "No timer" option, reveal screen with explanations.

## Run locally
```bash
python3 -m http.server 8000     # then open http://localhost:8000
node tests/run.js               # parser + engine tests
```
Multiplayer needs internet for the free PeerJS signalling broker; game data itself is peer-to-peer WebRTC. Very strict networks may block WebRTC.

## Deploy on GitHub Pages
1. Create an empty repo on GitHub (e.g. `puffer-party`).
2. In this folder:
   ```bash
   git remote add origin git@github.com:YOURNAME/puffer-party.git
   git push -u origin main
   ```
3. GitHub → repo **Settings → Pages → Source: GitHub Actions**. The included workflow (`.github/workflows/pages.yml`) runs the tests and deploys on every push to `main`.
4. Site appears at `https://YOURNAME.github.io/puffer-party/` (first deploy ~1 min). Share `…/#join=CODE` links to invite friends.

*No Actions?* Settings → Pages → "Deploy from a branch" → `main` / `/ (root)` also works (`.nojekyll` is included).

## Layout
`index.html` · `css/style.css` · `js/parse.js` (import/export, answer matching) · `js/game.js` (host-authoritative engine + bots) · `js/net.js` (PeerJS) · `js/app.js` (UI, editor) · `vendor/peerjs.min.js` (v1.5.4, MIT) · `fonts/` (Lexend, OFL).
