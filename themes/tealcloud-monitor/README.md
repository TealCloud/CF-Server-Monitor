# TealCloud Monitor

CF-Server-Monitor's bundled dashboard theme. It uses the TealCloud blog's Caramellatte and Dracula palettes, Fugaz One for the wordmark, and Noto Serif for the dashboard.

Run `npm run build:frontend` at the Worker repository root to build both the bundled dashboard and the native administration page. The Worker serves the bundled dashboard on the front page and the native administration page at `/admin`. Theme Store previews and configured external themes use the existing theme loader.

Run `npm ci`, `npm run build` and `npm test` in this directory to exercise the standalone theme against its local browser fixture.
