# Build Contract — `receipts` v0.1.0

**Paste this whole document into Google Antigravity as the task. It is scoped to be
executable without clarifying questions. If a decision is genuinely not covered here, choose
the option that adds no dependency and reduces scope, then record it under DECISIONS in the
README.**

---

## 0. Naming — resolve before publishing, not before building

Build under the package name `receipts`. Before any `npm publish`, verify availability on npm
and GitHub. If taken, rename to the first available of: `ghostcheck`, `hollowcheck`,
`no-receipts`. Renaming is a find-and-replace across `package.json`, `bin`, README, and the
CLI banner. Do not block the build on this.

---

## 1. What this is

A CLI that scans a React / Next.js / TypeScript / Supabase codebase and reports every place
the interface claims something happened without evidence that it did.

Positioning line, use verbatim in README and CLI banner:

> Your app says it worked. Prove it.

The tool detects one specific failure class: **surfaces that report success for an action
that never reached a system of record.** This is the dominant defect in AI-assisted
codebases. It is not a linter, not a type checker, not a test runner, and not a penetration
testing tool. It finds claims with no receipt behind them.

---

## 2. Hard constraints

These are not preferences. A submission violating any of them is rejected.

1. **Exactly one runtime dependency: `typescript`.** Use the TypeScript Compiler API for all
   parsing, including `.tsx` and `.jsx`. Do not add a parser, a glob library, a CLI framework,
   a colour library, or a test framework. Directory walking uses `node:fs`. Argument parsing
   is hand-rolled. Terminal colour uses raw ANSI escape codes behind a `NO_COLOR` and
   `process.stdout.isTTY` check. Tests use `node:test` and `node:assert`, both built in.
2. **Node 20 LTS or newer.** Declare `"engines": { "node": ">=20" }`.
3. **No network calls, ever.** No telemetry, no update check, no analytics, no license check.
   The tool runs offline. State this in the README as a feature.
4. **Read-only.** The tool never writes to, modifies, or deletes any file in the scanned
   project. It writes only to stdout, stderr, and an explicitly requested `--output` path.
5. **Deterministic.** The same input produces byte-identical output. Sort all findings by
   `file` then `line` then `ruleId`. Never emit timestamps, durations, absolute paths, or
   random IDs into `--json` output.
6. **No auto-fix in v0.1.** Reporting only.
7. **No `TODO`, no `FIXME`, no stubbed function, no deferred logic.** Every code path
   implemented or explicitly removed from scope.
8. **No invented sample data outside `fixtures/` and `test/`.**

---

## 3. Project structure

```
receipts/
├── package.json
├── tsconfig.json
├── README.md
├── LICENSE                       MIT
├── .gitignore
├── .npmignore
├── bin/
│   └── receipts.js               #!/usr/bin/env node -> dist/cli.js
├── src/
│   ├── cli.ts                    argument parsing, exit codes, output selection
│   ├── config.ts                 load + validate receipts.config.json
│   ├── walker.ts                 file discovery, ignore handling
│   ├── project.ts                TS program creation, source file cache
│   ├── classify.ts               client vs server vs migration file classification
│   ├── report/
│   │   ├── text.ts               human-readable terminal report
│   │   └── json.ts               machine-readable report
│   ├── rules/
│   │   ├── index.ts              rule registry
│   │   ├── R01-no-op-handler.ts
│   │   ├── R02-unearned-success.ts
│   │   ├── R03-floating-mutation.ts
│   │   ├── R04-ui-only-authorization.ts
│   │   ├── R05-unprotected-table.ts
│   │   └── R06-client-exposed-secret.ts
│   └── types.ts                  Finding, Rule, ScanContext, Config
├── fixtures/
│   └── sample-app/               deliberately defective app, one dir per rule
└── test/
    ├── rules.test.ts             per-rule positive and negative cases
    ├── cli.test.ts               exit codes, output shapes, config handling
    └── determinism.test.ts       same input twice, byte-identical JSON
```

---

## 4. CLI contract

```
receipts [path] [options]

Arguments
  path                    Directory to scan. Default: cwd

Options
  --json                  Emit JSON to stdout instead of the text report
  --output <file>         Write the report to a file instead of stdout
  --config <file>         Config path. Default: <path>/receipts.config.json
  --rules <ids>           Comma-separated rule IDs to run. Default: all
  --min-severity <level>  error | warning | info. Default: info
  --fail-on <level>       Exit 1 if any finding at or above this level.
                          Default: error
  --no-color              Disable ANSI colour. Also honours NO_COLOR env var
  --version
  --help
```

**Exit codes.** `0` scan completed, nothing at or above `--fail-on`. `1` scan completed,
findings at or above `--fail-on`. `2` usage error, unreadable path, or malformed config.
Nothing else. Never throw an unhandled exception to the user: catch at the top of `cli.ts`,
print `receipts: <message>` to stderr, exit 2.

**A parse failure in one file is never fatal.** Record it as an `info` finding with ruleId
`R00-parse-error` and continue. Report the count in the summary.

---

## 5. Configuration

`receipts.config.json`, optional. Absent means all defaults. Unknown keys are an error, exit
2, naming the key. This prevents silent typo-driven misconfiguration.

```jsonc
{
  "include": ["**/*.ts", "**/*.tsx", "**/*.js", "**/*.jsx"],
  "exclude": ["node_modules", "dist", "build", ".next", "out", "coverage", ".git"],
  "serverPatterns": ["**/api/**", "**/*.server.*", "**/route.ts", "**/actions.ts",
                     "**/supabase/functions/**", "**/server/**"],
  "migrationPatterns": ["**/supabase/migrations/*.sql", "**/migrations/*.sql"],
  "publicEnvAllowlist": ["NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_URL"],
  "rules": { "R04-ui-only-authorization": "warning" },
  "ignore": [
    { "rule": "R02-unearned-success", "file": "src/demo/Playground.tsx",
      "reason": "intentional demo, no backend" }
  ]
}
```

`exclude` and pattern fields use a minimal glob subset you implement yourself: `**`, `*`, and
literal segments. No other glob syntax. Document the subset in the README.

Every `ignore` entry **requires** a non-empty `reason`. Reject config with a reasonless
ignore, exit 2. Suppressed findings are counted and reported in the summary as
`N suppressed`, never silently dropped.

Inline suppression: a `// receipts-disable-next-line R02-unearned-success -- reason` comment
on the line immediately above. The `-- reason` is required.

---

## 6. Finding schema

```ts
interface Finding {
  ruleId: string;          // "R02-unearned-success"
  severity: "error" | "warning" | "info";
  file: string;            // POSIX-normalised, relative to scan root
  line: number;            // 1-based
  column: number;          // 1-based
  message: string;         // what was found, one sentence, no trailing period
  evidence: string;        // the source line, trimmed, max 120 chars
  why: string;             // consequence in plain language, one sentence
  confidence: "high" | "medium";
}
```

`--json` output:

```jsonc
{
  "version": "0.1.0",
  "root": "<relative or '.'>",
  "summary": {
    "filesScanned": 0, "findings": 0, "suppressed": 0, "parseErrors": 0,
    "bySeverity": { "error": 0, "warning": 0, "info": 0 }
  },
  "findings": []
}
```

No absolute paths, no timestamps, no durations anywhere in JSON output. The text report may
show a duration; JSON may not, because JSON output is diffed in CI.

---

## 7. File classification — `classify.ts`

Every scanned file is classified once and cached. Several rules depend on this.

| Class | Condition |
|---|---|
| `server` | Path matches any `serverPatterns` glob, **or** the file's first non-comment statement is the directive `"use server"` |
| `client` | Not `server`, and the file contains JSX, **or** its first non-comment statement is `"use client"` |
| `shared` | Neither |
| `migration` | Path matches any `migrationPatterns` glob. SQL files are only read by R05 and are never passed to the TypeScript parser |

A Next.js App Router file that is neither marked `"use client"` nor matched by
`serverPatterns` but contains JSX is classified `client`. This is deliberately conservative:
under-classifying as client produces false negatives, which is the safer error for a tool
whose credibility depends on not crying wolf.

---

## 8. The six rules

Each rule exports:

```ts
interface Rule {
  id: string;
  defaultSeverity: "error" | "warning" | "info";
  title: string;
  check(ctx: ScanContext): Finding[];
}
```

Shared helper sets, defined once in `src/rules/index.ts` and used by several rules:

```ts
const SIDE_EFFECT_CALLEES = ["fetch", "axios", "$fetch", "ky", "got"];
const SUPABASE_WRITES = ["insert", "update", "upsert", "delete", "rpc"];
const SUPABASE_READS  = ["select"];
const SUCCESS_SIGNALS = [
  "toast.success", "toast", "notify.success", "notification.success",
  "enqueueSnackbar", "message.success", "alert", "Swal.fire", "sonner.success"
];
const CLIENT_ENV_PREFIXES = ["NEXT_PUBLIC_", "VITE_", "REACT_APP_", "EXPO_PUBLIC_", "PUBLIC_"];
```

---

### R01 — `R01-no-op-handler` · severity `error` · confidence `high`

**Title:** Event handler changes local state and nothing else

**Detects.** A JSX attribute whose name matches `/^on[A-Z]/` and whose value is an arrow
function or function expression, where the function body:

- contains **at least one** call to an identifier matching
  `/^set[A-Z]/`, or a call to `dispatch`, or an assignment to a `useRef` `.current`; **and**
- contains **no** `AwaitExpression`; **and**
- contains **no** `CallExpression` whose callee resolves to any of: a `SIDE_EFFECT_CALLEES`
  member, a property access ending in a `SUPABASE_WRITES` or `SUPABASE_READS` member, an
  identifier imported into the file from any module, `window.location` assignment, a
  `router.push`/`router.replace` call, `form.submit`, or `navigator.*`; **and**
- contains **no** call to an identifier that is a parameter or prop of the enclosing
  component (a callback passed in from a parent).

**Message.** `on{Event} handler updates local state but never reaches a server`

**Why.** `The interface changes but nothing is persisted, so the change disappears on reload`

**False-positive guards — all mandatory.**
- Skip if the handler body is empty or contains only a `preventDefault`/`stopPropagation`
  call. An intentionally empty handler is not this defect.
- Skip if the enclosing file path matches `/(\.stories\.|\.test\.|\.spec\.|__mocks__|\/demo\/|\/examples?\/)/`.
- Skip if the handler is on a purely presentational prop: `onFocus`, `onBlur`,
  `onMouseEnter`, `onMouseLeave`, `onMouseOver`, `onMouseOut`, `onKeyDown`, `onKeyUp`,
  `onScroll`, `onPointerEnter`, `onPointerLeave`, `onAnimationEnd`, `onTransitionEnd`.
  These legitimately only touch local state. **Only** report on: `onClick`, `onSubmit`,
  `onChange`, `onDoubleClick`, `onDrop`, `onPaste`.
- Skip if the component file is classified `server`.
- Skip if the handler calls a function declared in the same file that itself satisfies the
  side-effect test. Resolve one level of local function reference, not more. Document the
  one-level limit in the README under Known Limitations.

---

### R02 — `R02-unearned-success` · severity `error` · confidence `high`

**Title:** Success message with no awaited operation behind it

**Detects.** A call expression matching any `SUCCESS_SIGNALS` entry, or a call to an
identifier matching `/^set[A-Z]\w*(Success|Saved|Complete|Done)$/`, or a call
`setX(true)` where the identifier matches `/^set(Is)?(Success|Saved|Submitted|Complete)/`,
where **no** `AwaitExpression` and **no** `.then(` call appears earlier in the same enclosing
function, on any control-flow path reaching the call.

Implement path awareness at this level of precision and no further: walk statements of the
enclosing function in source order up to the success call; if the success call is inside an
`if`/`else`/`try`/`catch` block, also walk the statements of every ancestor block preceding
that block. Do not attempt full control-flow-graph analysis. Document this in Known
Limitations.

**Message.** `Success shown without awaiting any operation`

**Why.** `The user is told it worked before anything was written, so a failure looks like a success`

**False-positive guards.**
- Skip if the success call is inside a `.then()` callback, a `catch` block that reports
  recovery, or a `useEffect` whose dependency array references a value produced by an awaited
  call elsewhere in the file.
- Skip if the enclosing function is `async` **and** contains an `await` anywhere before the
  call, including inside a `try` whose `catch` re-throws.
- Skip if the enclosing function name matches `/^(mock|fake|stub|demo|example)/i`.
- Skip test, story, mock, and demo files as in R01.
- Skip if the call is `toast(` with a first argument that is not a string literal and not a
  template literal — ambiguous, too noisy to report.

---

### R03 — `R03-floating-mutation` · severity `error` · confidence `high`

**Title:** Write operation whose result is discarded

**Detects.** An `ExpressionStatement` whose expression is a `CallExpression` that is:

- a member call ending in a `SUPABASE_WRITES` member, **or**
- a call to a `SIDE_EFFECT_CALLEES` entry, **or**
- a member call ending in `.mutateAsync` or `.mutate` where the result is unused

and which is **not** awaited, **not** followed by `.then(`, **not** followed by `.catch(`,
**not** assigned to anything, **not** returned, and **not** passed as an argument.

**Message.** `{callee} result is discarded, so failures are invisible`

**Why.** `If this operation fails, nothing catches it and the interface continues as though it succeeded`

**False-positive guards.**
- Skip if the statement is preceded on the immediately previous line by a comment containing
  `fire-and-forget`, `fire and forget`, or `intentionally not awaited`.
- Skip `void`-prefixed expressions: `void supabase.from(...).insert(...)` is an explicit
  signal of intent.
- Skip if the enclosing function is not `async` and the call is inside a `useEffect` cleanup
  return function.
- Skip if the callee chain includes `.subscribe(` or `.on(` — these are stream registrations,
  not one-shot mutations.

---

### R04 — `R04-ui-only-authorization` · severity `error` · confidence `medium`

**Title:** Permission check appears only in the interface

**Detects.** Two-pass, whole-project.

*Pass 1.* Across all `client` files, collect every identifier or property access used in a
**gating position** whose name matches
`/^(is|can|has|may|should)[A-Z]/` or `/(Admin|Owner|Permission|Role|Access|Allowed|Authorized)$/i`,
or a binary comparison where either side is a property access ending in `.role`, `.roles`,
`.permissions`, or `.plan`.

A gating position is: the condition of a JSX conditional (`{cond && <X/>}`,
`cond ? <A/> : <B/>`), the value of a `disabled`, `hidden`, or `readOnly` JSX attribute, or
an early `return null` guard inside a component.

*Pass 2.* For each collected name, search all `server` files and all `migration` files for
the same identifier text or, for `.role`-style comparisons, the same compared string literal.
Report the name if it appears **zero** times outside `client` files.

**Message.** `'{name}' gates the interface but appears nowhere server-side`

**Why.** `Anyone calling the API directly bypasses this check entirely`

**False-positive guards.**
- Report at most **one** finding per distinct name per project, located at its first
  occurrence. Do not report the same name in twenty components.
- Skip names matching purely cosmetic patterns:
  `/^(isOpen|isLoading|isVisible|isMobile|isDark|isActive|isExpanded|isHovered|isFocused|isDisabled|isCollapsed|isDragging|isSelected|hasError|hasFocus|canScroll|shouldAnimate|shouldRender)$/`.
- If the project contains **no** file classified `server` and **no** migration files, skip
  this rule entirely and emit one `info` finding with ruleId `R04-ui-only-authorization`
  and message `no server-side or migration files found, authorization coverage not checked`.
  A frontend-only repository must not be flooded with false positives.
- Default severity is `error`, but because confidence is `medium`, the README must state that
  R04 is the rule most likely to need a config override.

---

### R05 — `R05-unprotected-table` · severity `error` · confidence `high`

**Title:** Table reachable from the client with no row-level security

**Detects.** Two-pass.

*Pass 1.* Across `client` and `shared` files, collect the string literal argument of every
`.from('X')` call where the receiver chain contains an identifier matching `/supabase|sb|db/i`.
Also collect from `.rpc('X')` into a separate function set.

*Pass 2.* Read every `migration` file as **plain text**, never through the TypeScript parser.
Case-insensitively, build:

- `rlsEnabled`: table names from `/alter\s+table\s+(?:only\s+)?(?:"?public"?\.)?"?([a-z0-9_]+)"?\s+enable\s+row\s+level\s+security/gi`
- `policied`: table names from `/create\s+policy\s+[^\n]*?\son\s+(?:"?public"?\.)?"?([a-z0-9_]+)"?/gi`

Report a collected table if it is **absent from `rlsEnabled`** — message A — or **present in
`rlsEnabled` but absent from `policied`** — message B.

**Message A.** `Table '{name}' is queried from the client but row level security is never enabled`
**Message B.** `Table '{name}' has row level security enabled but no policy, so every query returns nothing`

**Why A.** `Any user with the public key can read or write this table directly`
**Why B.** `Enabled without a policy denies all access, so this table is either unused or silently broken`

**False-positive guards.**
- If **no** migration files exist, skip the rule and emit one `info` finding:
  `no migration files found, row level security not verified`. Do not report every table.
- Report each table name once, at its first client-side occurrence.
- Ignore `.from()` calls whose argument is not a string literal.
- Message B is `warning`, not `error`. It is frequently intentional during development.

---

### R06 — `R06-client-exposed-secret` · severity `error` · confidence `high`

**Title:** Secret reachable from the browser bundle

**Detects.** Two independent checks.

*Check A — environment variables.* Any `process.env.X` or `import.meta.env.X` access where
`X` starts with a `CLIENT_ENV_PREFIXES` entry **and** the remainder matches
`/(SECRET|SERVICE_ROLE|PRIVATE|PASSWORD|CREDENTIAL|_SK$|WEBHOOK_SECRET|SIGNING)/i`, and `X`
is not in `publicEnvAllowlist`.

Also report any `process.env.X` access **in a `client`-classified file** where `X` does
**not** start with a client prefix and matches the same secret pattern. In a bundled client
file this either leaks or is silently `undefined` at runtime, and both are defects.

*Check B — literal key shapes.* String literals matching any of, with these exact prefixes:

| Pattern | Provider |
|---|---|
| `/\bsk_live_[A-Za-z0-9]{20,}/` | Stripe secret |
| `/\brk_live_[A-Za-z0-9]{20,}/` | Stripe restricted |
| `/\bghp_[A-Za-z0-9]{36}/` | GitHub personal token |
| `/\bgithub_pat_[A-Za-z0-9_]{60,}/` | GitHub fine-grained |
| `/\bAKIA[0-9A-Z]{16}/` | AWS access key |
| `/\bAIza[0-9A-Za-z_\-]{35}/` | Google API key |
| `/\bxox[baprs]-[0-9A-Za-z-]{10,}/` | Slack token |
| `/\bsk-[A-Za-z0-9]{32,}/` | OpenAI-style |
| A three-segment JWT whose decoded payload contains `"role":"service_role"` | Supabase service key |

For the JWT case, base64url-decode the middle segment with `Buffer.from(seg, 'base64url')`,
wrap in `try`/`catch`, and treat any decode failure as no match.

**Message A.** `'{name}' is exposed to the browser and its name indicates a secret`
**Message B.** `{provider} key appears as a literal in source`

**Why.** `Anything in a client bundle is readable by any visitor. Treat this key as compromised and rotate it`

**False-positive guards.**
- Skip literals inside files matching `/(\.test\.|\.spec\.|__mocks__|fixtures?\/|\.example$|\.sample$)/`.
- Skip literals where the surrounding line contains `example`, `placeholder`, `your-key-here`,
  `xxx`, or `dummy`, case-insensitively.
- Redact the matched value in `evidence`: show the first 7 characters then `...redacted`.
  **Never print a full credential to stdout or into a JSON report.** This is mandatory.

---

## 9. Text report format

```
receipts v0.1.0  ·  Your app says it worked. Prove it.

  src/components/CheckoutButton.tsx
    24:7   error    R02  Success shown without awaiting any operation
                         toast.success('Order placed')
                         The user is told it worked before anything was written, so a
                         failure looks like a success

    31:5   error    R03  supabase.from('orders').insert result is discarded, so failures
                         are invisible

  src/lib/admin.ts
    12:11  error    R04  'isAdmin' gates the interface but appears nowhere server-side

  ─────────────────────────────────────────────────────────────────────
  47 files scanned  ·  3 findings  ·  3 error  0 warning  0 info
  1 suppressed  ·  0 parse errors

  No receipts for 3 claims.
```

Colour: severity keyword only. Red `error`, yellow `warning`, dim `info`. Nothing else
coloured. Suppress all colour when `--no-color`, when `NO_COLOR` is set, or when
`process.stdout.isTTY` is false.

Closing line is `No receipts for N claims.` when N > 0, and `Every claim has a receipt.`
when N is 0.

---

## 10. Fixtures

`fixtures/sample-app/` — a deliberately defective miniature application. One subdirectory per
rule, each containing **one file that must trigger the rule** and **one file that must not**,
where the negative case is the closest legitimate pattern to the positive case. The negative
cases are the more valuable half of this fixture set: they are what stops the tool crying
wolf.

Required negative cases, at minimum:

| Rule | Negative case that must NOT fire |
|---|---|
| R01 | `onMouseEnter` that sets hover state; `onClick` that calls an imported `saveOrder()` |
| R02 | `toast.success` after `await supabase...`; `toast.success` inside `.then()` |
| R03 | `await supabase.from('x').insert(...)`; `void fetch(...)` with a fire-and-forget comment |
| R04 | `isOpen` controlling a modal; `isAdmin` that also appears in `app/api/admin/route.ts` |
| R05 | A table with both `enable row level security` and a `create policy` statement |
| R06 | `NEXT_PUBLIC_SUPABASE_ANON_KEY`; a Stripe key inside `keys.example.ts` |

Add a `fixtures/sample-app/supabase/migrations/0001_init.sql` covering both R05 branches.

---

## 11. Tests — `node:test`, no framework

`test/rules.test.ts`
- For each rule: at least one positive assertion (fires, correct line, correct severity) and
  at least two negative assertions drawn from the table above.
- Assert exact `ruleId`, `line`, and `severity`. Not just "some finding was produced."

`test/cli.test.ts`
- Exit `0` on a clean directory
- Exit `1` on `fixtures/sample-app` with default `--fail-on error`
- Exit `0` on `fixtures/sample-app` with `--fail-on` set above the highest finding severity
- Exit `2` on a nonexistent path
- Exit `2` on malformed JSON config
- Exit `2` on an unknown config key, with the key name in stderr
- Exit `2` on an `ignore` entry with no `reason`
- `--json` output parses and matches the schema in §6
- `--rules R02-unearned-success` runs only that rule
- Inline `receipts-disable-next-line` suppresses and increments `summary.suppressed`
- R06 output never contains a full credential from the fixtures

`test/determinism.test.ts`
- Two consecutive `--json` runs over `fixtures/sample-app` produce byte-identical output
- Findings are sorted by file, then line, then ruleId

---

## 12. Acceptance criteria

Do not report the task complete until every line is true, verified by running the command.

- [ ] `npm ci && npm run build && npm test` passes from a clean clone, zero failures
- [ ] `npm ls --omit=dev` lists exactly one dependency: `typescript`
- [ ] `node bin/receipts.js fixtures/sample-app` exits `1` and reports at least one finding
      for each of R01 through R06
- [ ] `node bin/receipts.js fixtures/sample-app --json | node -e "JSON.parse(require('fs').readFileSync(0))"` succeeds
- [ ] Every negative fixture in §10 produces zero findings for its rule
- [ ] `node bin/receipts.js .` run against the `receipts` repo itself completes without a
      crash. Any finding it reports about itself is either fixed or suppressed with a reason
- [ ] `grep -rniE "TODO|FIXME|TBD|XXX" src/ bin/` returns nothing
- [ ] No file in the scanned project is created, modified, or deleted by any test run
- [ ] Running with `--json` twice produces identical bytes
- [ ] No credential appears in full anywhere in stdout or JSON output
- [ ] README documents: install, usage, all six rules with one before/after example each,
      the config schema, the glob subset supported, Known Limitations, and a DECISIONS
      section recording any judgement call made under this contract's §0 instruction

---

## 13. README requirements

The README is a distribution asset, not documentation. It is the first thing a prospective
user reads on npm and GitHub. Requirements:

- Opens with the positioning line, then a single terminal screenshot block showing real
  output against `fixtures/sample-app`
- One paragraph on the failure class, written for someone who has experienced it and cannot
  name it
- A six-row rule table: ID, what it catches, one-line example of the defect
- "Runs entirely offline. No telemetry, no network calls, no account." as a stated feature
- Known Limitations, stated plainly: one-level local function resolution in R01, no full
  control-flow analysis in R02, R04 requires server or migration files to be meaningful,
  R05 reads migrations as text and will miss policies created outside migration files
- No hype adjectives. No performance multipliers. No comparison claims against named tools

---

## 14. Explicitly out of scope for v0.1

Do not build these. Adding any of them is a contract violation, not initiative.

- Auto-fix or codemods
- SARIF output and the GitHub Action wrapper — v0.2
- VS Code extension — v0.3
- Hosted dashboard, accounts, licensing, or any paid tier
- Vue, Svelte, Angular, or React Native support
- Prisma, Drizzle, Firebase, or any ORM other than the Supabase client patterns specified
- Configurable or user-defined rules
- Watch mode, incremental scanning, or caching
- Telemetry of any kind

---

## 15. Performance budget

A 2,000-file project scans in under 20 seconds on a laptop. If the TypeScript program
creation dominates, create the program once in `project.ts` and share the `SourceFile` set
across all six rules rather than reparsing per rule. Do not add a cache to reach this budget.
If the budget cannot be met without one, report the measured number and stop rather than
adding scope.

---

## 16. Deliverable

A single commit on `main` containing the full tree from §3, with `npm test` green and every
box in §12 checked. Then print, as your final output:

1. The exact `npm test` summary line
2. The output of `npm ls --omit=dev`
3. The finding counts per rule from `node bin/receipts.js fixtures/sample-app --json`
4. Any DECISIONS recorded under §0
