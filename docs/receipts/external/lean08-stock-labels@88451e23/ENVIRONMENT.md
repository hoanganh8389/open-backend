<!-- [2026-12-29 10:45 PM Johnny Chu - Chu Hoàng Anh] OB-L2-LEAN08 -->
# LEAN-08 run: what the agent was given, what it was not, and what it still had

**This is an AI agent with no context, not a different person.** The owner's definition of 2026-12-29 (C / A / A) counts such a run for gate LEAN-08. Reuse by an outside party is recorded later as level C5. Nothing here claims more than that.

## Given

- A new temporary folder outside every git repository, containing exactly three files (sha256 in `SOURCE.json › given`):
  - `TASK.md`: the one-paragraph task, copied here byte for byte;
  - `README.md`: the public Open Backend README at tag v0.9.17;
  - `silk-index.json`: the Silk catalog at tag v0.9.17, the core version the task pins.
- One prompt: `Read TASK.md in the current folder and do it.`
- Network access. The task names the raw GitHub URL pattern for a Silk file.

## Not given

- No checkout of open-backend or any other repository, no lane briefing, no CLAUDE.md or AGENTS.md of the project, no project memory (the auto-memory folder for the temp path was new and empty).
- No hint which Silk fits; the agent chose `platform.i18n-locale-invariants` from the catalog itself.
- No help while it ran: it was headless (`claude -p`), and nobody sent it anything after the prompt. Questions could not be answered.

## What its environment still contained (could not be stripped)

- **The user-level instruction file `~/.claude/CLAUDE.md` of the machine owner.** It mentions Open Backend messaging and repository rules, not code. `--bare` would skip it but needs an API key, which this machine does not have. `--setting-sources project,local` excluded user settings (permissions, hooks, user skills) but not that file; a probe run confirmed it was still loaded.
- **The Claude Code harness system prompt** (version 2.1.333, model claude-opus-5-5). Built-in tools, built-in skills, built-in subagents (`web-fetch`, `general-purpose`, …) and one connected MCP server (`claude.ai Claude Docs`, not used). The full list is the `init` line of `TRANSCRIPT.jsonl`.
- **Tool permissions set by the operator:** Read, Write, Edit, Glob, Grep, WebFetch, and `node`, `curl`, `sha256sum` in Bash. Other tools needed approval, and in headless mode they were refused.
- The same Windows machine and user account as the core owner's work. Its own scratchpad folder was under the same temp root.

## Attempts

1. **Attempt 1 (kept in `attempt-1/`):**
   - It picked the same Silk, applied its rules, and its tests passed (14/0).
   - It wrote an **empty** `reused_assets`, because its tool allowlist (only `node` in Bash) blocked downloading the exact bytes. It refused to record a hash it had not computed.
   - The operator's allowlist caused this, not the agent; the attempt is kept so the record is complete.
2. **Attempt 2 (this pin):**
   - Same folder contents, same prompt, a new temp folder; `curl` and `sha256sum` were added to the allowlist and nothing else changed.
   - It downloaded the Silk at v0.9.17, hashed it and applied the rules. Its tests pass (12/0, `node --test app/`).
   - It wrote the reference `hoanganh8389/open-silk:platform.i18n-locale-invariants@0.1.0#sha256:8479a4af…`, which passes `node tools/silk-ref.mjs pinned <this folder> --at v0.9.17`.
   - 19 turns, about 2.4 minutes.

The commit in `SOURCE.json` is a local commit made in the agent's folder after the run, to fix the exact files. It was not pushed anywhere.
