# unproven

Your app says it worked. Prove it.

```text
unproven v0.1.0  ·  Your app says it worked. Prove it.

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

## What this is

In modern web applications, the interface often claims an action succeeded when no network request, database write, or state persistence ever occurred. `unproven` scans React, Next.js, TypeScript, and Supabase codebases to identify surfaces that report success without evidence that the change reached a system of record. It is not a linter, not a type checker, not a test runner, and not a security scanner—it finds claims made by your application that have no receipt behind them.

Runs entirely offline. No telemetry, no network calls, no account.

---

## Rules

| Rule ID | What it catches | Example defect |
|---|---|---|
| `R01-no-op-handler` | Event handler changes local state and nothing else | `onClick={() => setCount(count + 1)}` with no backend call |
| `R02-unearned-success` | Success message with no awaited operation behind it | `toast.success('Saved')` called before or without `await` |
| `R03-floating-mutation` | Write operation whose result is discarded | `supabase.from('orders').insert(...)` un-awaited and unhandled |
| `R04-ui-only-authorization` | Permission check appears only in the interface | `isAdmin` gating a UI component but absent server-side |
| `R05-unprotected-table` | Table reachable from client with no row-level security | `supabase.from('users')` with no RLS policy in migrations |
| `R06-client-exposed-secret` | Secret reachable from browser bundle | `process.env.NEXT_PUBLIC_STRIPE_SECRET_KEY` in source |

---

## Rule Examples

### R01 — R01-no-op-handler

**Before (Defect):**
```tsx
export function CartButton() {
  const [items, setItems] = useState([]);
  return <button onClick={() => setItems([...items, newItem])}>Add to Cart</button>;
}
```

**After (Fixed):**
```tsx
export function CartButton() {
  const [items, setItems] = useState([]);
  const handleAdd = async () => {
    await saveCartItem(newItem);
    setItems([...items, newItem]);
  };
  return <button onClick={handleAdd}>Add to Cart</button>;
}
```

---

### R02 — R02-unearned-success

**Before (Defect):**
```tsx
const handleSave = async () => {
  toast.success('Order saved');
  await api.saveOrder(order);
};
```

**After (Fixed):**
```tsx
const handleSave = async () => {
  await api.saveOrder(order);
  toast.success('Order saved');
};
```

---

### R03 — R03-floating-mutation

**Before (Defect):**
```ts
function updateProfile(data) {
  supabase.from('profiles').update(data);
}
```

**After (Fixed):**
```ts
async function updateProfile(data) {
  const { error } = await supabase.from('profiles').update(data);
  if (error) throw error;
}
```

---

### R04 — R04-ui-only-authorization

**Before (Defect):**
```tsx
// Client component only
function Settings({ user }) {
  if (!user.canManageBilling) return null;
  return <BillingPortal />;
}
```

**After (Fixed):**
```ts
// Enforced in app/api/billing/route.ts or database RLS
if (!session.user.canManageBilling) {
  return new Response('Unauthorized', { status: 403 });
}
```

---

### R05 — R05-unprotected-table

**Before (Defect):**
```sql
CREATE TABLE user_notes (id uuid, content text);
-- Queried via supabase.from('user_notes') with no RLS
```

**After (Fixed):**
```sql
CREATE TABLE user_notes (id uuid, content text);
ALTER TABLE user_notes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users access own notes" ON user_notes FOR ALL USING (auth.uid() = user_id);
```

---

### R06 — R06-client-exposed-secret

**Before (Defect):**
```ts
const key = process.env.NEXT_PUBLIC_STRIPE_SECRET_KEY;
```

**After (Fixed):**
```ts
// In a server route or server action
const key = process.env.STRIPE_SECRET_KEY;
```

---

## Installation & Usage

```bash
npx unproven            # zero-install
npm install -g unproven # global
```

```bash
unproven [path] [options]
```

### Options

```text
  path                    Directory to scan. Default: cwd
  --json                  Emit JSON to stdout instead of the text report
  --output <file>         Write the report to a file instead of stdout
  --config <file>         Config path. Default: <path>/unproven.config.json
  --rules <ids>           Comma-separated rule IDs to run. Default: all
  --min-severity <level>  error | warning | info. Default: info
  --fail-on <level>       Exit 1 if any finding at or above this level. Default: error
  --no-color              Disable ANSI colour. Also honours NO_COLOR env var
  --version               Show version number
  --help                  Show help text
```

---

## Configuration

`unproven.config.json` is optional. Unknown keys cause an error (exit code 2).

```json
{
  "include": ["**/*.ts", "**/*.tsx", "**/*.js", "**/*.jsx"],
  "exclude": ["node_modules", "dist", "build", ".next", "out", "coverage", ".git"],
  "serverPatterns": [
    "**/api/**",
    "**/*.server.*",
    "**/route.ts",
    "**/actions.ts",
    "**/supabase/functions/**",
    "**/server/**"
  ],
  "migrationPatterns": ["**/supabase/migrations/*.sql", "**/migrations/*.sql"],
  "publicEnvAllowlist": ["NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_URL"],
  "rules": {
    "R04-ui-only-authorization": "warning"
  },
  "ignore": [
    {
      "rule": "R02-unearned-success",
      "file": "src/demo/Playground.tsx",
      "reason": "intentional demo component, no backend"
    }
  ]
}
```

### Supported Glob Subset

Patterns in `include`, `exclude`, `serverPatterns`, and `migrationPatterns` support a minimal glob subset:
- `**`: Matches zero or more directory segments.
- `*`: Matches zero or more characters within a single segment.
- Literal segment names (e.g. `node_modules`): Matches any matching directory or path segment.

### Inline Suppression

To suppress a finding inline, add a comment on the line immediately preceding the defect with a mandatory `-- reason`:

```tsx
// unproven-disable-next-line R02-unearned-success -- intentional demo notification
toast.success('Demo action complete');
```

---

## Known Limitations

1. **R01**: Resolves local function references up to one level. Nested local helper functions beyond one level are not analyzed.
2. **R02**: Performs sequential statement analysis up to the success call position inside ancestor blocks. Full control-flow graph analysis is not performed.
3. **R04**: Requires server files or migration files to be present in the repository. In repositories with zero server or migration files, R04 emits an info finding rather than false positives.
4. **R05**: Reads SQL migration files using plain-text pattern analysis. Policies created dynamically or outside migration files are not tracked.

---

## DECISIONS

Judgement calls made under §0 of the build contract, with their current state. Entries
marked *revised* were recorded before verification and are corrected here.

**1. Package name — `unproven`** *(revised)*

Built initially as `receipts`. The §0 availability check was run against the npm registry
after the build:

| Candidate | Status |
|---|---|
| `receipts` | Taken. Published 2015, last release 1.6.0 in 2017. Abandoned but occupied |
| `ghostcheck` | Taken. Published 2026-03-19, an active adjacent tool. See Prior Art below |
| `hollowcheck` | Available |
| `unproven` | Available. **Selected** |

`unproven` was chosen over the §0 fallback order because `hollowcheck` shares a suffix
family with the adjacent tool below and would read as a sibling product rather than a
different category.

**2. Executable — `bin/unproven.js` invokes the exported `runCli`** *(revised)*

Originally recorded as "routes to compiled `dist/src/cli.js`" via `require()`. That was
the mechanism and it did not work. `cli.js` self-executes only under
`require.main === module`, which is false when the module is loaded through a wrapper, so
the binary loaded the module, ran nothing, printed nothing, and exited 0.

The wrapper now imports `runCli` explicitly and exits with its return value, and exits 2
if the export is absent rather than exiting 0. `test/bin.test.ts` executes the real
binary through `execFileSync` and asserts non-empty output and correct exit codes. Every
prior CLI test called `runCli()` in-process, which is why a full green suite coexisted
with a dead entry point.

**3. Dependencies — `typescript` only** *(unchanged, verified)*

`npm ls --omit=dev` resolves to a single entry. AST parsing uses the TypeScript Compiler
API. Directory walking, argument parsing, terminal colour, and the test suite all use Node
built-ins. Notably, the closest adjacent tool ships nine runtime dependencies including a
native module; a single-dependency tree is a meaningful property for software that reads
your source and locates your credentials.

**4. Offline and read-only** *(unchanged, verified)*

No network calls, no telemetry, no update check, no licence check. No file in a scanned
project is created, modified, or deleted. Output is sorted `file` → `line` → `ruleId` and
carries no timestamps, durations, or absolute paths, so two runs over the same input
produce byte-identical JSON.

**5. Fixture hygiene** *(added)*

`R02/negative.tsx` legitimately awaits an insert into `orders`, which caused R05 to fire on
it because `orders` had no policy in the fixture migration. A negative fixture must be clean
across every rule, not only the one it was written for. `orders` is now protected in
`0001_init.sql`.

---

## Prior Art

`ghostcheck` (npm, published 2026-03-19) is the closest adjacent tool: *"AI code
vulnerability scanner — catches hallucinated packages, phantom APIs, and insecure
patterns."* Its three rules are `hallucinated-import`, `phantom-api`, and `unsafe-pattern`.

The two tools check different things and are complementary rather than competing.
`ghostcheck` asks whether the code refers to things that exist. `unproven` asks whether the
code does what the interface claims it did. The only overlap is hardcoded credentials,
covered here by R06 and there by `unsafe-pattern`. Authorization enforced only in the
interface, success reported without an awaited operation, discarded mutations, and missing
row-level security have no counterpart in it.
