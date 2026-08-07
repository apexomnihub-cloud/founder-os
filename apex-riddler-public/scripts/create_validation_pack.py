#!/usr/bin/env python3
"""
create_validation_pack.py — ship-ready-validation v1.0.0

Scaffolds a timestamped, domain-tagged evidence folder for a validation run.
Run before starting any audit so your evidence lands in one place from the first capture.

Usage:
    python scripts/create_validation_pack.py --surface "checkout-button" --domain ui
    python scripts/create_validation_pack.py --surface "POST /api/orders" --domain api
    python scripts/create_validation_pack.py --surface "deploy.sh" --domain cli
    python scripts/create_validation_pack.py --surface "onboarding-agent" --domain agent
    python scripts/create_validation_pack.py --surface "revenue-dashboard" --domain dashboard
    python scripts/create_validation_pack.py --surface "api-changelog.md" --domain document
    python scripts/create_validation_pack.py --surface "refund-SOP" --domain process
    python scripts/create_validation_pack.py --help

Domains: ui, api, cli, agent, dashboard, document, process
Output:  evidence/<YYYY-MM-DD>_<domain>_<surface-slug>/
"""

import argparse
import re
import sys
from datetime import date
from pathlib import Path

# ---------------------------------------------------------------------------
# Domain definitions — mirror domain-playbooks.md exactly
# ---------------------------------------------------------------------------
DOMAINS = {
    "ui": {
        "label": "UI — web/mobile/desktop",
        "entry_point": "The screen/route opened the way a real user opens it (nav, link, deep link)",
        "evidence_items": [
            "01_before.png          — screenshot BEFORE the change, taken at the real entry point",
            "02_surface_open.png    — screenshot of the surface as it loads cold",
            "03_primary_action.png  — screenshot after taking the primary action",
            "04_secondary_actions.png — screenshot(s) covering secondary/edge actions",
            "05_notes.md            — per-action record: works / honestly gated / fails + observations",
        ],
        "prerequisites": [
            "Auth state (logged in / logged out / role)",
            "Feature flags that gate this surface",
            "Required data fetch or seeded state",
        ],
        "quality_axis": "Visual and interaction unity with the rest of the product",
        "common_drift": "A redesign that flattens the surface or drops module-specific meaning",
    },
    "api": {
        "label": "API / backend endpoint",
        "entry_point": "The exact request a real client sends (method, path, auth headers, body)",
        "evidence_items": [
            "01_request.txt         — exact curl / HTTP request (redact credentials before saving)",
            "02_response.txt        — exact response body + status code",
            "03_error_cases.txt     — responses for missing auth, bad input, rate limit hit",
            "04_notes.md            — contract observations, schema drift, status-code issues",
        ],
        "prerequisites": [
            "Auth scope and token (DO NOT commit tokens — store in .env, reference by name)",
            "Rate limits",
            "Required headers / params",
        ],
        "quality_axis": "Contract stability and error-message clarity",
        "common_drift": "Breaking schema or status-code change shipped without a version bump",
    },
    "cli": {
        "label": "CLI / script / dev tool",
        "entry_point": "The command as typed, with realistic flags, in a cold environment",
        "evidence_items": [
            "01_help_output.txt     — captured output of --help or equivalent",
            "02_primary_run.txt     — exact command + captured stdout/stderr/exit code",
            "03_failure_cases.txt   — output for missing env vars, bad flags, wrong working dir",
            "04_notes.md            — actionable errors? silent swallows? generic tracebacks?",
        ],
        "prerequisites": [
            "Required environment variables (list names, not values)",
            "Installed dependencies and versions",
            "Working directory assumption",
        ],
        "quality_axis": "Specific, actionable error text over a stack dump",
        "common_drift": "A silently swallowed flag, or a generic traceback replacing a clear error",
    },
    "agent": {
        "label": "Agent / chat / voice flow",
        "entry_point": "The user's first message, with no prior context primed",
        "evidence_items": [
            "01_transcript.md       — verbatim exchange including tool calls and results",
            "02_tool_calls.txt      — list of tools invoked, inputs sent, outputs returned",
            "03_boundary_tests.md   — out-of-scope queries, destructive actions, hallucination probes",
            "04_notes.md            — fabricated results? broken handoffs? missing blocks?",
        ],
        "prerequisites": [
            "Tool / connector availability",
            "Agent auth to those tools",
            "System prompt or persona in effect",
        ],
        "quality_axis": "Agent never fabricates a tool result or an unverifiable fact",
        "common_drift": "A hallucinated tool result, or a broken handoff between turns",
    },
    "dashboard": {
        "label": "Dashboard / data surface",
        "entry_point": "The view as it loads cold, before any filter is touched",
        "evidence_items": [
            "01_cold_load.png       — screenshot on load, no filters applied",
            "02_data_source.txt     — query or API call actually made, with response",
            "03_loading_state.png   — screenshot of loading/skeleton state (if present)",
            "04_empty_state.png     — screenshot when data source returns nothing",
            "05_notes.md            — live vs mocked? labels accurate? numbers sourced?",
        ],
        "prerequisites": [
            "Data source freshness (when was it last updated?)",
            "Loading, error, and empty states",
            "Seeded vs live data environment",
        ],
        "quality_axis": "Accuracy of what is claimed to be 'live' versus placeholder",
        "common_drift": "Mock or demo data still wired into a surface presented as production",
    },
    "document": {
        "label": "Document / content / page",
        "entry_point": "The heading and first paragraph a reader sees",
        "evidence_items": [
            "01_rendered_output.md  — the document as rendered/published (copy-paste or screenshot)",
            "02_source_of_truth.md  — the actual current behavior the doc claims to describe",
            "03_diff.md             — side-by-side: what doc says vs what product does today",
            "04_notes.md            — stale claims? missing steps? wrong screenshots?",
        ],
        "prerequisites": [
            "Last-verified date",
            "Source of truth it should match (the live product, API spec, SOP, etc.)",
        ],
        "quality_axis": "The words match current reality, not a past release",
        "common_drift": "A claim that no longer matches the shipped product",
    },
    "process": {
        "label": "Business process / internal SOP",
        "entry_point": "The first step a person performing the task would actually take",
        "evidence_items": [
            "01_walkthrough.md      — literal run-through against the current system, step by step",
            "02_screenshots/        — one capture per step where a UI or system state is involved",
            "03_discrepancies.md    — steps in the SOP that do not match the live system",
            "04_notes.md            — controls moved? flows removed? version assumptions broken?",
        ],
        "prerequisites": [
            "System and tool versions the SOP assumes",
            "Access/role required to perform each step",
        ],
        "quality_axis": "The SOP still matches the live system end to end",
        "common_drift": "An SOP describing a control or flow that has since moved or been removed",
    },
}

DOMAIN_ALIASES = {
    "web": "ui",
    "mobile": "ui",
    "desktop": "ui",
    "endpoint": "api",
    "backend": "api",
    "script": "cli",
    "tool": "cli",
    "chat": "agent",
    "voice": "agent",
    "data": "dashboard",
    "doc": "document",
    "docs": "document",
    "page": "document",
    "sop": "process",
    "workflow": "process",
}


def slugify(text: str) -> str:
    """Convert surface name to a filesystem-safe slug."""
    text = text.lower().strip()
    text = re.sub(r"[^a-z0-9]+", "-", text)
    return text.strip("-")[:60]


def resolve_domain(raw: str) -> str:
    canon = raw.lower().strip()
    if canon in DOMAINS:
        return canon
    if canon in DOMAIN_ALIASES:
        return DOMAIN_ALIASES[canon]
    return None


def build_checklist(surface: str, domain_key: str, pack_dir: Path) -> str:
    d = DOMAINS[domain_key]
    today = date.today().isoformat()

    lines = [
        f"# Validation Evidence Checklist",
        f"",
        f"**Surface**: {surface}",
        f"**Domain**: {d['label']}",
        f"**Date**: {today}",
        f"**Pack**: `{pack_dir.name}/`",
        f"",
        f"---",
        f"",
        f"## Entry Point",
        f"",
        f"{d['entry_point']}",
        f"",
        f"## Prerequisites to Verify Before Testing",
        f"",
    ]
    for p in d["prerequisites"]:
        lines.append(f"- [ ] {p}")

    lines += [
        f"",
        f"## Evidence to Collect",
        f"",
    ]
    for item in d["evidence_items"]:
        lines.append(f"- [ ] `{item}`")

    lines += [
        f"",
        f"## User-Shoes Questions (answer for each surface)",
        f"",
        f"1. [ ] What is this for?",
        f"2. [ ] What can I do here?",
        f"3. [ ] What happens when I take the primary action?",
        f"4. [ ] Did it work?",
        f"5. [ ] If it could not work, did the product clearly say why?",
        f"6. [ ] Does this feel like the same product as everything around it?",
        f"7. [ ] Would this survive being shown to a real customer right now?",
        f"",
        f"## Quality Axis",
        f"",
        f"{d['quality_axis']}",
        f"",
        f"## Common Drift Pattern to Watch For",
        f"",
        f"{d['common_drift']}",
        f"",
        f"---",
        f"",
        f"## Decision",
        f"",
        f"- [ ] **GO** — all questions answered yes, all evidence collected, no quality regression",
        f"- [ ] **NO-GO** — list failures below",
        f"- [ ] **BLOCKED** — named blocker: _________________________________",
        f"",
        f"### Failures / Blockers",
        f"",
        f"_(fill in if NO-GO or BLOCKED)_",
        f"",
        f"### Next Executable Action",
        f"",
        f"_(required if NO-GO or BLOCKED)_",
        f"",
        f"---",
        f"",
        f"*Generated by ship-ready-validation `scripts/create_validation_pack.py`*",
        f"*Do not commit secrets, tokens, or credentials into this folder.*",
    ]
    return "\n".join(lines)


def create_pack(surface: str, domain_key: str, output_root: Path) -> Path:
    today = date.today().isoformat()
    slug = slugify(surface)
    pack_name = f"{today}_{domain_key}_{slug}"
    pack_dir = output_root / pack_name
    pack_dir.mkdir(parents=True, exist_ok=True)

    # Create domain-appropriate subdirectory structure
    d = DOMAINS[domain_key]
    if domain_key == "process":
        (pack_dir / "02_screenshots").mkdir(exist_ok=True)

    # Write CHECKLIST.md
    checklist = build_checklist(surface, domain_key, pack_dir)
    (pack_dir / "CHECKLIST.md").write_text(checklist, encoding="utf-8")

    # Write a blank notes file so the buyer has a landing spot
    notes_path = pack_dir / "notes.md"
    notes_path.write_text(
        f"# Notes — {surface}\n\n"
        f"Domain: {d['label']}\n"
        f"Date: {today}\n\n"
        f"## Observations\n\n"
        f"_(record observations as you test — one bullet per action)_\n\n"
        f"## Confirmed Facts\n\n"
        f"## Assumptions (to verify)\n\n"
        f"## Blockers\n",
        encoding="utf-8",
    )

    return pack_dir


def list_domains() -> None:
    print("Available domains:\n")
    col_w = max(len(k) for k in DOMAINS)
    for key, data in DOMAINS.items():
        aliases = [a for a, v in DOMAIN_ALIASES.items() if v == key]
        alias_str = f"  (aliases: {', '.join(aliases)})" if aliases else ""
        print(f"  {key:<{col_w}}  {data['label']}{alias_str}")


def main() -> None:
    parser = argparse.ArgumentParser(
        description=(
            "Scaffold a repeatable, domain-tagged evidence folder for a "
            "ship-ready-validation audit run."
        ),
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=__doc__,
    )
    parser.add_argument(
        "--surface",
        metavar="NAME",
        help='Name of the surface being validated, e.g. "checkout-button" or "POST /api/orders"',
    )
    parser.add_argument(
        "--domain",
        metavar="DOMAIN",
        help=f"Surface domain. Run with --list-domains to see all options.",
    )
    parser.add_argument(
        "--output",
        metavar="DIR",
        default="evidence",
        help="Root output directory (default: evidence/)",
    )
    parser.add_argument(
        "--list-domains",
        action="store_true",
        help="List all supported domains and aliases, then exit.",
    )

    args = parser.parse_args()

    if args.list_domains:
        list_domains()
        sys.exit(0)

    if not args.surface or not args.domain:
        parser.print_help()
        print(
            "\nError: --surface and --domain are required.\n"
            "       Run with --list-domains to see domain options.",
            file=sys.stderr,
        )
        sys.exit(1)

    domain_key = resolve_domain(args.domain)
    if domain_key is None:
        print(
            f"Error: unknown domain '{args.domain}'.\n"
            f"       Run with --list-domains to see valid options.",
            file=sys.stderr,
        )
        sys.exit(1)

    output_root = Path(args.output)
    pack_dir = create_pack(args.surface, domain_key, output_root)

    print(f"Evidence pack created: {pack_dir}")
    print(f"  CHECKLIST.md  — domain-specific evidence checklist")
    print(f"  notes.md      — blank notes landing pad")
    if domain_key == "process":
        print(f"  02_screenshots/  — folder for step-by-step captures")
    print()
    print(f"Next: open CHECKLIST.md and work through prerequisites before testing.")


if __name__ == "__main__":
    main()
