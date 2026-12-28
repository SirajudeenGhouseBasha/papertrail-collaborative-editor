# Papertrail — Recruiter Demo & Code Walkthrough Guide

Use this guide while screen-recording your walkthrough for the recruiter.

---

## 1. Tech Stack (Simple Overview)

| Layer | Technology | Why it was chosen |
|---|---|---|
| **Frontend** | **React 18 + Vite 6** (`src/main.jsx`, `src/styles.css`) | Fast dev experience, clean component state, small production bundle (~53 KB gzipped JS) |
| **Backend API** | **Node.js 20+ + Express 4** (`server/index.js`) | Single lightweight server serving both `/api/*` and the built React `dist/` folder |
| **Persistence** | **Atomic JSON file store** (`server/store.js` → `data/store.json`) | Zero setup or cloud credentials needed for reviewers; writes to a temp file and renames atomically to prevent corruption |
| **File Parsing & Security** | **Node built-in `zlib` + custom utilities** (`server/document-utils.js`) | Zero external Office dependencies for `.docx`, grouped Markdown parsing, HTML-escaped `.txt`, and allowlist HTML sanitizer |
| **Testing** | **Node built-in test runner (`node:test` + `node:assert/strict`)** | Fast unit tests (`test/document-utils.test.js`) and in-process Express API lifecycle tests (`test/api.test.js`) |
| **Deployment & CI** | **Docker, Docker Compose, Render Free Blueprint, GitHub Actions** | Reproducible container build, `/api/health` check, and automated CI on every push |

---

## 2. Exact API Flow for One Feature: **Sharing a Document**

> Pick **Sharing a Document** for your recording — it cleanly shows React UI → HTTP API → Authorization check → Validation → Persistence → Response → UI refresh → Permission verification as another user.

```mermaid
sequenceDiagram
    participant U as Browser (React UI)
    participant A as Express API (server/index.js)
    participant S as Store (server/store.js)
    participant D as Disk (data/store.json)

    U->>A: POST /api/documents/:id/share { userId, targetUserId, role }
    A->>S: readStore(dataFile)
    S->>D: Read & parse JSON
    A->>A: authUser() + findDoc() + owner check + role validation
    A->>S: Add or update grant in document.grants
    A->>S: writeStore(store, dataFile)
    S->>D: Write .tmp file → atomic rename to store.json
    A-->>U: 200 OK (hydrated document with role, owner, grants)
    U->>A: GET /api/documents?userId=jordan
    A-->>U: 200 OK (refreshed sidebar list)
```

### Step-by-Step Code Walkthrough (Exact Files)

1. **User clicks "Share" in the dialog**
   - File: [src/main.jsx](src/main.jsx) — `ShareDialog` component
   - Calls `onShare(shareTarget, shareRole)` (e.g., target = `'sam'`, role = `'viewer'` or `'editor'`).

2. **React sends HTTP `POST` request**
   - File: [src/main.jsx](src/main.jsx) — `shareDocument()` → `api()` helper
   - Sends:
     ```http
     POST /api/documents/q3-brief/share
     Content-Type: application/json

     {
       "userId": "jordan",
       "targetUserId": "sam",
       "role": "viewer"
     }
     ```

3. **Express receives and authorizes the request**
   - File: [server/index.js](server/index.js) — `app.post('/api/documents/:id/share', ...)`
   - Step A: `readStore(dataFile)` loads users and documents from `data/store.json`.
   - Step B: `authUser(store, req.body?.userId)` verifies the caller exists (returns `401` if not).
   - Step C: `findDoc(store, req.params.id)` finds the document (returns `404` if missing or caller has no access).
   - Step D: Checks `document.ownerId !== owner.id` (returns `403` — only the owner can share).
   - Step E: Validates target user exists and is not the owner (`400`), and validates `role` is strictly `'editor'` or `'viewer'` (`400`).

4. **Server updates the grant and persists atomically**
   - Updates existing grant or pushes `{ userId, role, grantedAt }` into `document.grants`.
   - Calls `writeStore(store, dataFile)` in [server/store.js](server/store.js):
     - Writes formatted JSON to `data/store.json.<pid>.<timestamp>.tmp`.
     - Runs `fs.renameSync(temp, dataFile)` so a crash mid-write never corrupts `store.json`.

5. **Server responds with hydrated document**
   - Calls `hydrateDocument(store, document, owner.id)` in [server/store.js](server/store.js).
   - Returns `200 OK` JSON including `role`, `owner`, `grants` (with full user display names/emails/avatars), `revision`, and `versionCount`.

6. **React updates the UI immediately**
   - In `shareDocument()` ([src/main.jsx](src/main.jsx)):
     - Updates `document` state with the new `grants` (so the avatar stack and Share dialog list update right away) while preserving the editor's current `content` in place.
     - Shows the toast `"Updated sharing permissions."`.
     - Calls `loadDocuments()` (`GET /api/documents?userId=jordan`) to refresh the sidebar metadata.

7. **Verify permission enforcement as the second user (great demo moment!)**
   - Switch the bottom-left profile selector to **Sam Rivera**.
   - React calls `GET /api/documents?userId=sam` → `visibleDocuments()` in [server/store.js](server/store.js) returns only documents where `roleFor(document, 'sam')` is non-null.
   - Click **Shared with me** → the document shows a **`Can view`** badge, the toolbar and inputs are disabled, and even a direct `PATCH /api/documents/:id` is blocked by the server with `403 Forbidden`.

---

## 3. Simple 2-Minute Recording Script

1. **0:00–0:20 — Intro**: "This is Papertrail, a lightweight collaborative document editor built with React, Vite, Express, and an atomic JSON store — zero setup required."
2. **0:20–0:45 — Core Editing**: Show **Q3 Product Brief**, edit text (bold/heading/list), show **All changes saved** auto-save, rename title, create a new doc, refresh browser to prove persistence.
3. **0:45–1:05 — Import & Export**: Import a `.txt`, `.md`, or `.docx` file (note HTML escaping & allowlist sanitization). Click **.md** or **PDF** export and open **History** to show version checkpoints & restore.
4. **1:05–1:35 — Sharing Flow (main feature)**: Open **Share**, grant **Sam Rivera** `Can view`, briefly show the `POST /api/documents/:id/share` path (`src/main.jsx` → `server/index.js` → `server/store.js` → `data/store.json`). Switch user to **Sam**, click **Shared with me**, show read-only mode. Change Sam to `Can edit` or **Avery** to show editing enabled but rename/delete/share blocked.
5. **1:35–2:00 — Engineering Quality**: Mention automated unit + API tests (`npm test`), allowlist XSS sanitizer, Docker + Render blueprint, GitHub Actions CI, and the tradeoff of JSON store now vs PostgreSQL for multi-instance production.
