# Sift

Windows Electron + React + TypeScript culling app. What it is and why: `docs/CONCEPT.md`;
how it is built: `docs/ARCHITECTURE.md`. Sift never changes photographs or originals.

- Default branch is `claude/kind-cori-s9xrbw` (not `main`); pull requests target it.
- `npm ci` also runs `scripts/fetch-models.mjs`, which downloads the MediaPipe models.

## Working rules (token kit)

These keep sessions cheap. Follow them unless the person asks otherwise.

**Checks**
- Type check: `npm run typecheck`
- One test file: `npx vitest run tests/<name>.test.ts` (all tests: `npm test`)
- While fixing, re-run only the file that failed. Run the full suite once at the end.
- For a full run, prefer the `test-runner` subagent: it returns failures only.

**Reading code**
- To find where something is, use Grep/Glob or the `scout` subagent (returns `file:line`), not whole-file reads.
- Read a file in slices (offset/limit) once you know the lines. Don't re-read a file you just edited.
- Never print a whole log, lockfile, `package-lock.json`, build output or binary. Use `tail`, `head -n`, or grep.
- Keep command output short: `--quiet`, `| tail -n 40`, `| grep -c`.

**Working**
- One task per session. When the task is done, stop; start a new session for the next one.
- Plan briefly, then act. Don't restate the plan or narrate what you are about to do.
- Make the smallest change that does the job. No unrequested refactors or new files.
- Don't use subagents for small things you can do in one or two tool calls; use them to keep noisy output out of the main context.
- If the context grows past ~150k tokens, finish the current step, summarise, and suggest a fresh session.

**Replies**
- Lead with the result. Short, plain sentences. No recap of the work unless asked.

**Usage**
- A Stop hook (`.claude/hooks/usage.js`) saves a token summary of every session.
  Weekly report: `node .claude/hooks/usage.js report` (add `--scan --days 30` on your own computer for older sessions).
