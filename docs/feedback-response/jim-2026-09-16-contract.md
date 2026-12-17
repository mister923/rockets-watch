# Build contract: 16 September review

Branch `feat/jim-review-0916`. One owner per file. If you need a change in somebody else's file,
write it in your final report instead of editing it.

| Stream | Owns |
| --- | --- |
| sync | `src/eventData/EventStore.ts`, `src/eventData/sync/**`, `worker/db.ts`, `worker/index.ts`, `server/db.mjs`, the `/api/db` part of `vite.config.ts`, `src/eventData/ActiveEventProvider.tsx`, `migrations/0016_*`, `scripts/test-event-*.mjs`, `server/db.test.mjs` |
| accounts | `worker/auth.ts`, `worker/accountAccess.ts`, `server/auth.mjs`, `server/auth.test.mjs`, `src/lib/auth.tsx`, `src/lib/gate.ts`, `src/main.tsx`, `src/routes/{LoginPage,SignupPage,PageGate,AuthGate}.tsx`, `src/routes/manage/StaffConsole.tsx`, `src/styles/gate.css`, `migrations/0017_*`, `scripts/test-account-*.mjs` |
| board | `src/eventData/{salvo,salvoService,categories,padAllocation,pads,teamNotes,feedbackImport,types,roles,opsService}.ts`, `src/scoring/**`, `src/routes/SalvoBoardPage.tsx`, `src/routes/input/{SalvoTab,FlightInformation,RecoveryColumns,FeedbackImport}.tsx`, `src/styles/salvo.css`, `migrations/0018_*`, `scripts/test-jim-*.mjs`, `scripts/test-feedback-browser.mjs` |
| app | every other route, template and stylesheet |

`package.json`: add scripts only. `wrangler.jsonc`: nobody.

## EventStore interface (sync provides, everybody uses)
Existing callers keep working: `get()`, `subscribe()`, `update(mutator, opts?)`, `replace()`, `undo()`, `redo()`,
`canUndo`, `canRedo`, `practice`, `resetPractice()`, `saveError`. New:

```ts
type SaveStatus = 'loading' | 'saved' | 'saving' | 'offline' | 'rejected';
store.status: SaveStatus;      // subscribers are notified when it changes
store.pendingCount: number;    // local edits the server has not confirmed
store.lastSavedAt?: string;
store.ready: boolean;          // false until real event data has loaded; never show sample teams as real
```

## Rules
1. An edit is never silently dropped. If the server refuses one, the person is told which.
2. Notes: any signed-in account with `read` on the event may add a `Team.notes` entry.
3. Two operators changing different fields or different teams both succeed.
4. Text on operator pages is at least 12px, AA contrast, no clipping at 1366x768 or 1440x900.
5. Never touch production: no deploys, no `--remote`, no writes to app.rockets.watch. Nobody sends email.
6. The repo is public: no real contacts, snapshots, tokens or private messages in commits.

## Running it
`node scripts/dev-stack.mjs --port <port> --state <snapshot.json>` builds the app and runs the real Worker with
local D1. `.stack/tokens.json` has a session token per role; put one in `localStorage['rw-auth-token']`.
