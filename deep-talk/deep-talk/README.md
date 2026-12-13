# Deep Talk

A private voice conversation partner for philosophy, politics, religion, and anything else, powered by Nuance Labs. It runs only on your computer.

## First-time setup (about 2 minutes)

1. Open this folder in VS Code.
2. Make a copy of `.env.example` and name the copy `.env`.
3. In `.env`, paste your Nuance Labs key right after `NUANCE_API_KEY=` (no spaces, no quotes). Save.
4. Open the VS Code terminal (View > Terminal) and run:

   ```
   npm install
   npm start
   ```

5. Your browser opens at http://127.0.0.1:5173. Press **Start talking** and allow the microphone.

After the first time, just run `npm start`.

## Changing its personality

Edit `persona.md`. That's the briefing the persona gets before every conversation. Save it, and the next conversation uses the new version. No restart needed.

## Other settings (in `.env`)

- `NUANCE_PERSONA`: the face and voice, `sam`, `sonia`, or `mira`
- `NUANCE_EXPRESSIVENESS`: how animated the face is, from `0` (calm) to `2` (very expressive)

## How your key stays private

Your key lives only in `.env` on your computer. When you press Start, a small local server uses it to get a one-time session token from Nuance Labs, and only that token goes to the browser page. `.env` is listed in `.gitignore`, so it won't end up on GitHub.

## If something goes wrong

- **"No API key yet"**: the `.env` file is missing or the key isn't pasted in. The file must be named exactly `.env`.
- **Microphone blocked**: click the lock icon in the browser's address bar and allow the microphone.
- **Stuck on connecting**: turn off any VPN or privacy extension and try again.
- **"Session ended by safety filter"**: Nuance Labs runs its own content filter on their servers. Frank conversation about sensitive topics is fine; repeated flags will pause new sessions for a while.
- Error details also appear in the VS Code terminal.
