# pi-provider-kimi-code — read this before you touch anything

**The `kimi-coding` provider for pi/ronin — OAuth device flow, model discovery, streaming, caching
and tool-schema handling for Kimi Code, without losing the Kimi-specific bits.**

**Last verified: 2026-08-07.** If this contradicts what you observe on disk, **the disk wins — say
so and fix this file.**

## 1. What this is

- **Package / artefact:** `pi-provider-kimi-code`, currently **`0.6.8-ironin.3`**. ESM, TypeScript
  loaded directly — `npm run build` is literally `echo 'nothing to build'`.
- **Repo + remote:** `https://github.com/iRonin/pi-provider-kimi-code.git`.
  **Branch that matters: `integration/kimi-allegro`, not `main`.**
- **Ships into:** the operator's live install — **but NOT from this directory.** See §4. This is the
  single most important thing on the page.
- **This provider is the fleet default.** The workspace standing default model is
  `kimi-coding/k3`, so a regression here degrades every agent that does not override it.

## 2. Layout

| Path | What it holds |
|---|---|
| `index.ts` | extension entry point |
| `src/` | `oauth` · `device` · `models` · `stream` · `payload` · `config` · `usage` · `schema-dedup` · `project-trust` · `settings-ui` · `tools/` |
| `tests/` | `node --test` suites (config, datasource, device-model, discovery, extension-registration, …) |
| `scripts/sync-local-package.sh` | **⭐ the step that makes an edit real.** §4 |
| `docs/` | `architecture.md` · `caching.md` · `ENV.md` · `TESTING.md` · `tool-schema-dedup.md` · `programmatic-usage.md` |

## 3. Build / test / verify — the real commands

```bash
npm run check        # tsc --noEmit
npm test             # node --test tests/*.test.ts
npm run lint         # oxlint
npm run format:check # oxfmt --check
```

Toolchain is **oxlint / oxfmt**, not ESLint/Prettier. `npm run build` and `npm run clean` are no-ops
by design; don't go looking for a build output.

**Name the trap: a green `npm test` says nothing about what is running.** See §4.
And never run a harness binary without `env -u PI_CODING_AGENT_DIR -u RONIN_CODING_AGENT_DIR
HOME=$(mktemp -d)` — `--version` is **not** inert; it overwrites extensions under `$HOME/.pi/agent/`.

## 4. ⛔ Do NOT touch / what fails silently

**🔴 THE LIVE COPY IS SOMEWHERE ELSE, AND NOTHING SYNCS IT FOR YOU.**

`~/.pi/agent/settings.json` loads:

```
/Users/ironin/.pi/agent/local-packages/pi-provider-kimi-code
```

**That is an independent directory, not a symlink back here** (verified 2026-08-07: `readlink`
returns nothing, it is a real dir). So the whole loop —

> edit `src/stream.ts` → `npm test` green → `npm run check` clean → restart ronin → **the old code
> still runs**

— produces no error at any layer. Your tests genuinely passed. They tested a copy nobody executes.

**The sync is MANUAL.** Verified: no git hook, no `postinstall`, no CI step references it. One
command:

```bash
scripts/sync-local-package.sh          # target overridable via $PI_LOCAL_PACKAGE_DIR
```

**⭐ THE CHECK — the live copy stamps its own provenance.** `PROVENANCE` in the live directory
records the commit it was built from:

```
iRonin/pi-provider-kimi-code v0.6.8-ironin.3
commit b0edc3a65a502f62b6cf234411c6dc1ac123b3a7 (integration/kimi-allegro)
synced 2026-07-24 from /Users/ironin/Work/Pi-Agent/pi-provider-kimi-code
```

**Before believing a fix is live, compare that commit to `git rev-parse HEAD`:**

```bash
rg -o '[0-9a-f]{40}' ~/.pi/agent/local-packages/pi-provider-kimi-code/PROVENANCE
git rev-parse HEAD
```

They matched on 2026-08-07 (`b0edc3a6`) — **because someone ran the sync on 2026-07-24 and nobody
has landed a source change since. That is a coincidence of timing, not a property of the setup.**
It stops holding the moment you commit anything.

⚠️ `PROVENANCE` records a **commit**, so it cannot see uncommitted work: a dirty tree can match the
stamp exactly and still differ from what runs. **The stamp answers "which commit was synced", never
"is my current edit live".**

**⛔ `~/.pi/agent/settings.json` is SINGLE-WRITER** (workspace `AGENTS.md` §6) — propose changes,
never edit it. **⛔ Do not repoint it at this working tree to "fix" the two-copy problem**; that
makes every half-finished edit live for the whole fleet, on a provider every agent defaults to.

## 5. Where the docs are

| Need | Go to |
|---|---|
| how it is put together | `docs/architecture.md` |
| test strategy, incl. e2e | `docs/TESTING.md`, `scripts/e2e/` |
| env vars | `docs/ENV.md` |
| caching / schema dedup | `docs/caching.md`, `docs/tool-schema-dedup.md` |
| workspace-wide layout | `/Users/ironin/Work/Pi-Agent/docs/LAYOUT.md` |
| workspace orientation | `/Users/ironin/Work/Pi-Agent/AGENTS.md` |

## 6. How to report

`ask_user` for decisions; `intercom` to your parent for work coordination. **Paths in messages must
be absolute** — and in this repo, always say **which** copy you mean: the working tree, or
`~/.pi/agent/local-packages/`.
