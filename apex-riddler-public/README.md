# ship-ready-validation

**What it does**: Validates any product surface — UI screen, API endpoint, CLI tool, agent/chat flow, dashboard, or document — the way a real first-time user would, then renders an evidence-backed GO / NO-GO / BLOCKED decision instead of a "looks fine to me."

---

## The problem it solves

Shipping a feature without this: a developer or reviewer reads the code, the tests compile, and the change goes out. Three hours later a customer reports the button does nothing, the API silently returns 200 for a failed action, or the redesign quietly removed a critical field.

Shipping with this: every visible action is tested from the entry point a real user would hit. Each action is confirmed working, honestly gated, or flagged as broken before the change merges.

---

## Before / After

**Task**: ship a redesigned feature without quietly breaking it or flattening its design.

| | Without this skill | With this skill |
|---|---|---|
| Validation method | Code review — assumes correctness if it compiles | First-time-user walkthrough of the live entry point; every action proven or honestly gated |
| Quality regression | Caught after launch, if at all | Caught pre-merge via a mandatory before/after evidence gate |
| Decision artifact | A verbal opinion | A written GO / NO-GO / BLOCKED report with an evidence matrix |
| Domain coverage | Whatever the reviewer happens to know | UI, API, CLI, agent flow, dashboard, document, and process — one shared rubric |

---

## What "done" looks like

The skill produces one of three decisions:

- **GO** — user-shoes testing passed, every action confirmed, evidence collected.
- **NO-GO** — the surface is misleading, broken, or degraded; specific failures listed with evidence.
- **BLOCKED** — a named external condition (auth wall, missing env, incomplete deploy) prevented validation; the exact blocker and next unblocking action are stated.

A GO decision means: a real first-time user can tell what the surface is for, what action to take, what happened, and — if blocked — why.

---

## Domains covered

The same five questions and evidence gates apply across:

| Domain | Entry point |
|---|---|
| UI — web / mobile / desktop | The screen/route opened as a user opens it |
| API / backend endpoint | The exact request a real client sends |
| CLI / script / dev tool | The command as typed, with realistic flags |
| Agent / chat / voice flow | The user's first message, with no primed context |
| Dashboard / data surface | The view as it loads cold |
| Document / content / page | The heading and first paragraph a reader sees |
| Business process / SOP | The first step a person actually takes |

---

## Install

```bash
# Claude Code — project-scoped (recommended)
cp -r ship-ready-validation/ .claude/skills/ship-ready-validation/

# Claude Code — user-scoped (applies to all projects)
cp -r ship-ready-validation/ ~/.claude/skills/ship-ready-validation/

# claude.ai — Settings → Capabilities → Upload skill
# (zip the folder first, then upload)
```

After installing, trigger it by including any of the following in a request:
`audit`, `certify`, `harden`, `rescue`, `release-gate`, `test like a user`, `go/no-go`, `ship-ready`, `validate`.

---

## What is NOT covered

- Isolated unit-level code review with no user-facing surface.
- Performance load testing (the skill validates correctness and user experience, not throughput).
- Security penetration testing (the skill flags credential leaks and misleading auth states, but is not a dedicated security scanner).

---

## License

Commercial license. See `LICENSE.md`.
