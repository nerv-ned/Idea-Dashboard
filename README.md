# Trading Notes

Self-hosted mini-Notion for sharing trading ideas, results and EA files with friends.
No npm dependencies. One container, data in one folder (SQLite + uploads).

## Features
- Accounts (first account = admin), sign-up protected by an invite code
- Start page shows your sites and your friends' sites
- Each user can create unlimited mini sites, each with multiple pages
- Block editor: text, headings, bullets, to-dos, quotes, callouts, code, dividers, results tables (paste from Excel), images, file uploads (.ex5, .mq5, .set, .zip, .pdf ...)
- Type `/` in an empty block for the block menu; drag/drop or paste images and files onto a page
- Per-site visibility: all friends / private (owner and admin can view and edit) / anyone with the link
- Autosave
- **Copy all text** button on every idea: title, facts and all pages as plain text
- Random slogans in the header: one per line in `slogans.txt` (on the NAS: `data/slogans.txt`), picked at random on every page change

## Install on QNAP (Container Station)
1. Copy this whole folder to the NAS, e.g. `/share/Container/tradingnotes/`.
2. Set a new random `INVITE_CODE` in a private `.env` file next to the compose file (or in Container Station). Replace any previously published code. Change the port if 8085 is taken.
3. Container Station → **Applications → Create** → paste the compose file (or choose the folder) → name `tradingnotes` → Create.
   (Or via SSH: `cd /share/Container/tradingnotes && docker compose up -d --build`)
4. Open `http://NAS-IP:8085`, sign up first with the code (you become admin), then send friends the link + invite code.

## Sharing with friends outside your home network
- Easiest/safest: Tailscale on the NAS and your friends' devices, or a QNAP myQNAPcloud link.
- Or port-forward + HTTPS via a reverse proxy (QNAP's built-in or Caddy/Nginx Proxy Manager), then set `COOKIE_SECURE: "1"`.
- Do not expose plain HTTP to the internet: passwords would travel unencrypted.

## Slogans
Edit `data/slogans.txt` (created from `slogans.txt` on first start). One slogan per line, `#` = comment. No restart needed.

## Backup
While running, use `node backup.js ../snapshot-01` with the server's DATA_DIR.
In Docker use `docker compose exec tradingnotes node backup.js /data/snapshot-01`.
Copy only the finished snapshot directory to secure storage elsewhere. Use a new name each time.
SQLite includes committed WAL changes. If a file disappears during copying, discard the
`.partial-*` directory and retry. Keep backups private (accounts, sessions, uploads).

For a manual folder copy, stop the server first. To restore, stop it, keep the old
data folder aside, replace it with the snapshot as a whole and restart with the same settings.

## Test on your PC first (Windows)
First set `INVITE_CODE` in `local-settings.bat` as shown in `start.bat`. Double-click `start.bat` (or `index.html`, which tells you to). It starts the server and opens http://localhost:3000. Data goes to the `data` folder – delete it to start fresh before moving to the NAS.

## Run without Docker
Node 22.13+ with `INVITE_CODE` set in the environment. Run `node server.js` (env: `PORT`, `DATA_DIR`, `INVITE_CODE`, `MAX_UPLOAD_MB`).

## Optional automation
Choose **Access key** after logging in. Copy the key once to your bot's secret store.
Revoke it in the same dialog before replacing it. Only the SHA-256 digest is stored.
Use HTTPS and send `Authorization: Bearer <key>` on every request. Never put keys in URLs.
Even an admin's bot is limited to its owner's ideas. No deletion, file access or account management.

- `GET /api/sites` lists your ideas. `GET /api/sites/ID` includes the page IDs.
- `POST /api/sites` with `{"title":"Example"}` creates a private idea for the bot.
- `PATCH /api/sites/ID` with `{"stats":{"pf":1.3,"dd":"4%"}}` changes just those metrics.
  Send an empty string to clear a metric. The bot can also change visibility.
- `POST /api/sites/ID/pages` adds a page. Use `GET /api/pages/ID` and `PUT /api/pages/ID`
  to read and update it. If supplied, `blocks` replaces the entire array.

## Optional evidence on cards
`PATCH /api/sites/ID` also accepts e.g.
`{"evidence":{"kind":"backtest","period":"Jan–Jun 2026","trades":82,"costs":true,"vsHold":-1.5}}`.
Choose `idea`, `backtest`, `paper` or `real`. Use the same asset and period for both returns.
`vsHold` is the strategy return minus the buy-and-hold return in percentage points.
Leave unknown fields out. Set an individual field to `null` to clear it.
