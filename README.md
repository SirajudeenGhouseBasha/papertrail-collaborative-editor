# Papertrail

Papertrail is a lightweight collaborative document editor built for the Ajaia exercise. It supports document creation, renaming, deletion, browser rich-text editing with debounced autosave, version history with restore, local persistence, `.txt`/`.md`/`.markdown`/`.docx` import, Markdown/PDF export, and explicit sharing with seeded workspace users.

## Run locally

Requirements: Node.js 20+.

```bash
npm install
npm run dev
```

Open http://localhost:5173. The API runs on http://localhost:3001 and stores data in `data/store.json`; refreshes and server restarts preserve documents, sharing grants, and version history. `npm run start` serves the production build from `dist/` on the same origin after `npm run build`.

## Supported file formats

- **Import**: `.txt`, `.md`, `.markdown`, and `.docx` (up to 5 MB) — either as a **new editable document** (sidebar **Import new**) or **appended into an existing draft** (editor **Insert file**).
  - Plain text (`.txt`) is HTML-escaped safely into paragraphs.
  - Markdown (`.md`, `.markdown`) converts headings, inline formatting (`**bold**`, `*italic*`, `` `code` ``), blockquotes, code blocks, and grouped bulleted/numbered lists into editable HTML.
  - Word (`.docx`) parses `word/document.xml` directly using Node's built-in `zlib` (no external Office dependency), preserving headings, bold/italic/underline runs, and lists.
  - Other formats (such as `.pdf`) are rejected with HTTP `415` and an inline error message in the UI.
- **Export**: Download as Markdown (`.md`) or open a print-ready HTML view to save as PDF.

## Product walkthrough

1. Start as **Jordan Miller** (default demo user) and create, import, or open a document.
2. Edit content with the toolbar: normal text, headings (H1–H3), bold, italic, underline, bulleted lists, and numbered lists. Changes auto-save after a short pause (or press `Ctrl+S` / `Cmd+S` / **Save**).
3. Use **History** to inspect snapshots, create a manual checkpoint, or restore an older revision forward (history is preserved).
4. Use **Share** to grant **Avery**, **Sam**, or **Taylor** `Can edit` or `Can view` access, change roles inline, or revoke access.
5. Switch the demo user from the profile selector in the lower-left and click **Shared with me** to verify access boundaries: viewers are read-only, editors can edit/restore versions but cannot rename, delete, or manage sharing, and owners have full control.

## Architecture note

- **Client**: React + Vite (`src/main.jsx`, `src/styles.css`) using a clean document canvas, debounced autosave with stale-response protection, responsive mobile controls, and accessible focus/ARIA states.
- **Server**: Express API (`server/index.js`) with an allowlist-based HTML sanitizer, zero-dependency `.docx` XML extractor, Markdown importer/exporter (`server/document-utils.js`), and an atomic file-backed repository (`server/store.js`).
- **Why this trade-off**: A single Node process + file-backed JSON store lets reviewers run and inspect the entire app immediately without cloud credentials or external services. Every request checks ownership/grants on the server, HTML is sanitized before persistence, and `createApp({ dataFile })` isolates automated tests. For multi-instance production scaling, swap `server/store.js` for PostgreSQL (a companion modular blueprint for Postgres migrations, real-time presence, comments/suggestions, and extended RBAC is also included under `enhancements/`).

## Verification

```bash
npm test
npm run build
```

- `test/document-utils.test.js` covers Markdown grouping, `.txt` HTML escaping, `.docx` archive parsing, allowlist HTML sanitization, unsupported-file rejection, and HTML→Markdown export.
- `test/api.test.js` runs an end-to-end HTTP lifecycle test against an isolated temporary store covering create, share validation, owner/editor/viewer authorization, version checkpoints & restore, export headers, revoke, 404/403 separation, persistence on disk, and delete.
- The API also exposes `GET /api/health` for deployment smoke checks.

## Repository layout

- `src/` — React + Vite editor UI (`main.jsx`, `styles.css`).
- `server/` — Express API (`index.js`), atomic JSON repository (`store.js`), and import/export/sanitizer utilities (`document-utils.js`).
- `test/` — Unit tests (`document-utils.test.js`) and end-to-end API lifecycle test (`api.test.js`).
- `Dockerfile`, `docker-compose.yml`, `render.yaml`, `.github/workflows/ci.yml` — Container, free-tier hosting blueprint, and CI verification.
- `enhancements/` — Optional standalone blueprint modules (real-time presence, comments/suggestions, LCS version diffs, extended RBAC, PostgreSQL migration) kept outside the runtime bundle to keep the core slice small and fast to review.

## Deployment path (Free Tier — Render Blueprint)

Papertrail ships with a ready-to-deploy **Render free-tier blueprint** ([render.yaml](./render.yaml)):

1. Push this repository to GitHub (CI runs `npm test`, `npm run build`, and `docker build` automatically via [.github/workflows/ci.yml](./.github/workflows/ci.yml)).
2. Open https://dashboard.render.com/blueprints, connect the repository, and apply `render.yaml`.
3. Render builds the `Dockerfile`, exposes HTTPS on your `*.onrender.com` URL, and monitors `GET /api/health`.

> **Free-tier tradeoff**: Render's free web service sleeps after inactivity and uses an ephemeral filesystem across redeploys/restarts. Documents persist in memory/disk while the container runs; for durable multi-deploy production storage, attach a persistent disk at `/app/data` or swap `server/store.js` for PostgreSQL.

### Run via Docker or Docker Compose

```bash
docker compose up --build
```

Or build and run the container directly:

```bash
docker build -t papertrail .
docker run -p 3001:3001 -v papertrail-data:/app/data papertrail
```

Without Docker: `npm install && npm run build && npm start` (respecting `PORT` and optional `DATA_FILE`; see `.env.example`).

No public deployment URL is live yet because pushing to GitHub and connecting Render requires authenticating with your Render account.

## AI-native workflow note

- **Tools used**: AI coding assistants for initial UI/API scaffolding, parallel enhancement modules (`enhancements/`), bug audit, and test authoring.
- **Where AI sped up work**: Rapidly bootstrapping the React/Vite layout, Express CRUD/sharing endpoints, zero-dependency `.docx` ZIP/XML reader, and full API integration test suite.
- **What was changed or rejected**: Rejected expanding the runtime into heavy cloud infrastructure (PostgreSQL/Blob Storage provisioning) for the initial review path; replaced the initial regex blocklist sanitizer with an allowlist-based sanitizer; fixed an unescaped `.txt` import XSS gap, ungrouped Markdown list tags, non-debounced keystroke saves that risked caret jumps/races, a dead `"Shared with me"` nav anchor, and a Share dialog bug that pre-selected the owner; added `.docx` import, version history, export, and real API tests.
- **How correctness was verified**: Automated unit and end-to-end API tests (`npm test`), production Vite build (`npm run build`), and live HTTP smoke checks against the built server serving static assets.
