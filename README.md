# offline-field-sync

**Offline-first PWA for recording field collections without signal, with idempotent sync to the office.**

| Saved with no signal | Signal is back |
|---|---|
| <img src="docs/offline.png" width="300" alt="Two collections pending while offline"> | <img src="docs/synced.png" width="300" alt="All collections synced"> |

## In plain words

Think of a delivery driver with a paper notebook. At each farm they write down what they picked up. At the end of the day someone in the office copies the notebook into a spreadsheet.

This app replaces the notebook with the driver's phone:

```mermaid
flowchart LR
    A["Driver at the farm<br/>(no signal)"] -->|"writes the pickup<br/>in the app"| B["Saved inside<br/>the phone"]
    B -->|"signal comes back"| C["Sent to the office<br/>automatically"]
    C --> D["Office downloads<br/>an Excel file"]
```

- **No signal? No problem.** The phone keeps everything, like the notebook would.
- **Nobody has to remember to send.** When the phone finds signal again, it sends on its own.
- **Nothing is counted twice.** Each pickup gets a unique label the moment it is written. If the phone sends the same pickup again, the office recognizes the label and ignores the copy. That matters because a pickup counted twice means a farmer paid twice.

The rest of this page explains how that works for developers.

## The problem

A fruit buyer sends drivers to farms where there is no mobile signal. Today they write each pickup on a paper pad and someone types it into the office spreadsheet later. The app has to:

1. Work with **zero signal**, for hours, and survive the phone being locked or the app being closed.
2. Send everything when the signal returns, **without the driver doing anything**.
3. **Never duplicate a pickup**, even when the connection drops in the middle of a send.
4. Give the office a file that **Brazilian Excel** opens correctly (accents, `;` separator, `,` decimals).

## How it works

```mermaid
flowchart LR
    subgraph Phone["Driver's phone (PWA)"]
        UI["Form"] -->|"save, id = UUID made here"| IDB[("IndexedDB<br/>status: pending")]
        IDB --> S["syncNow()"]
        SW["Service worker<br/>caches the app shell"]
    end
    S -->|"POST /api/sync/push<br/>all pending records"| API["Hono API"]
    API -->|"INSERT ... ON CONFLICT (id) DO NOTHING"| DB[("SQLite / Postgres")]
    API -->|"accepted ids"| S
    S -->|"mark synced"| IDB
    S -->|"GET /api/sync/pull?since=cursor"| API
    Office["Office"] -->|"GET /api/export.csv"| API
```

Sync runs when the phone comes back online, every 30 seconds, after each save, and on the button. Only one sync runs at a time.

### Why a retry can't duplicate

The dangerous case is not "no signal". It's **the server saved the batch, and the response never reached the phone**. The phone thinks it failed and sends again.

```mermaid
sequenceDiagram
    participant P as Phone
    participant A as API
    participant D as Database
    P->>A: push [id=a1, id=b2]
    A->>D: INSERT a1, b2
    D-->>A: 2 inserted
    A--xP: response lost (signal dropped)
    Note over P: a1, b2 still "pending"
    P->>A: push [id=a1, id=b2] again
    A->>D: INSERT a1, b2 ON CONFLICT DO NOTHING
    D-->>A: 0 inserted, 2 duplicates
    A-->>P: accepted [a1, b2]
    Note over P: a1, b2 marked "synced"
```

Two decisions make this work:

- **The id is born on the phone** (`crypto.randomUUID()`), before any network call. The same pickup keeps the same id on every attempt, so it works as an idempotency key.
- **The server returns every id it accepted, duplicates included.** If it only returned the newly inserted ones, the phone in the diagram above would keep `a1` and `b2` pending forever.

## Decisions and trade-offs

| Decision | Why | What it costs |
|---|---|---|
| IndexedDB (Dexie) is the app's database; the server is the copy | The driver never waits for the network to save | Data can exist on only one phone for a while. If the phone is lost before syncing, those pickups are lost |
| Client-generated UUID + `ON CONFLICT DO NOTHING` | Retries are safe without any extra "have you seen this?" round trip | The server trusts the phone's id format, so it validates it as a UUID |
| Pickups are **append-only** (no editing after saving) | No conflict resolution needed: two phones never edit the same row | A mistake is fixed with a new record, not by editing. Fine for a log of pickups, wrong for something like a shared stock count |
| Pull cursor is the server's `seq`, not a timestamp | Phone clocks are wrong often enough; `seq` is the order the server actually received things | One more column, and the cursor means nothing outside this server |
| Each push is one transaction | A batch lands whole or not at all, so the phone never has to guess which half made it | One invalid record rejects the whole batch (the form validates before saving, so this should not happen in practice) |
| CSV with BOM and `;` instead of `.xlsx` | Opens with a double click in Excel, no library, and the office's VBA can import it | No formatting or multiple sheets |
| The service worker caches only the app shell, never `/api` | Offline data has one home (IndexedDB), so there is no stale API cache to debug | Nothing worth noting |

**Not in this demo, on purpose:** login. In production each driver signs in once while online, and the server takes the driver from the session instead of from the request body.

## Run it

Requires Node 24 (it runs TypeScript directly and uses the built-in `node:sqlite`).

```bash
npm install
npm run dev          # API on :8787 + app on :5173
```

To test offline: open DevTools → Network → **Offline**, save a few pickups, then go back online.

```bash
npm test             # 9 tests
npm run build && npm start   # one process serves the API and the built PWA on :8787
```

## Tests

What breaks expensively is tested against the real API, in memory, with a fake IndexedDB:

- saving with no signal keeps the record pending on the phone
- when signal returns, pending records go up and are marked as sent
- **the response is lost after the server saved, and the retry does not duplicate**
- a second phone receives what the first one sent
- sending the same batch twice inserts nothing new
- pull returns only what came after the cursor
- one bad record rejects the whole batch
- the CSV starts with a UTF-8 BOM and uses `;` and `,` the way Brazilian Excel expects

## Stack

React 19, Vite, vite-plugin-pwa (Workbox), Dexie (IndexedDB), Hono, Zod, `node:sqlite`, Vitest, fake-indexeddb.

SQLite keeps the demo to one command. The SQL is the same in PostgreSQL, including `ON CONFLICT (id) DO NOTHING`.

## Files

```
server/schema.ts   Zod schema of a pickup (the contract between phone and server)
server/db.ts       tables, idempotent insert, pull by cursor
server/app.ts      routes: push, pull, export.csv
server/csv.ts      CSV that Brazilian Excel opens correctly
src/db.ts          IndexedDB tables on the phone
src/sync.ts        save, push pending, pull new, one sync at a time
src/App.tsx        form, list with status, online badge
test/              the tests above
```

## License

[MIT](LICENSE).
