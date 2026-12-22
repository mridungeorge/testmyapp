#!/usr/bin/env python3
"""Create an offline QA ledger and check the final build's evidence. Standard library only."""
import argparse
from collections import Counter
from datetime import datetime, timezone
import html
import json
from pathlib import Path
import re
import sys

AREAS = "workflow ux accessibility security data resilience performance ai release".split()
MODES = "web native api cli suite review".split()
STATES = "pass fail blocked flaky pending".split()
TEMPLATE = dict(scope="", build="", targets=[], inventory={}, exclusions={}, cases=[])


def require(condition, message):
    if not condition:
        raise ValueError(message)


def present(row, key):
    s = row.get(key)
    return isinstance(s, str) and s.strip().lower() not in {"", "-", "tbd", "todo", "unknown", "n/a"}


def clean(s):
    return html.escape(" ".join(str(s).split())).replace("|", "&#124;").replace("[", "&#91;").replace("]", "&#93;").replace("`", "&#96;")


def read_ledger(doc):
    require(isinstance(doc, dict) and present(doc, "scope") and present(doc, "build"), "Set scope and build")
    targets = doc.get("targets")
    require(isinstance(targets, list) and targets and all(t in MODES[:4] for t in targets), "Specify web, native, api or cli targets")
    excluded = doc.get("exclusions", {})
    require(isinstance(excluded, dict) and all(k in AREAS and present(excluded, k) for k in excluded),
            "Use known exclusions with concrete reasons")
    require("workflow" not in excluded, "Workflow is required")
    if set(targets) & {"web", "native"}:
        require(not set(excluded) & {"ux", "accessibility"}, "Plan UI and accessibility cases for GUI targets")
    cases = doc.get("cases")
    require(isinstance(cases, list) and cases, "Add cases to the plan")
    seen, rows, areas, exercised = set(), [], set(), set()
    plan = doc.get("inventory", {})
    require(isinstance(plan, dict), "Inventory must map surface names to lists of case IDs")
    for c in cases:
        require(isinstance(c, dict), "Each case must be an object")
        key = c.get("id")
        require(isinstance(key, str) and re.fullmatch(r"[A-Za-z0-9_.-]+", key) and key not in seen, "Invalid or duplicate case ID")
        seen.add(key)
        require(all(present(c, f) for f in ["task", "expected", "setup"]), key + " needs task, setup, expected")
        require(type(c.get("critical")) is bool and c.get("mode") in MODES and c.get("area") in AREAS, key + " needs critical, mode, area")
        areas.add(c["area"])
        history = c.get("runs", [])
        require(isinstance(history, list), key + " needs a runs array")
        current = []
        runs_on_build = set()
        trouble = False
        for r in history:
            require(isinstance(r, dict) and present(r, "build") and present(r, "observed") and r.get("state") in STATES[:-1], key + " has invalid run")
            state = r["state"]
            require(present(r, "next") if state == "blocked" else present(r, "evidence"), key + " needs evidence or a blocked next step")
            if state in ("fail", "flaky"):
                require(r.get("priority") in ["P0","P1","P2","P3"] and present(r, "next"), key + " needs priority and next action")
                trouble = True
            if r["build"] == doc["build"]:
                if "run_id" in r:
                    require(present(r, "run_id") and r["run_id"].strip() not in runs_on_build, key + " needs distinct run IDs")
                    runs_on_build.add(r["run_id"].strip())
                current.append(r)
            else:
                current = []
        last = current[-1] if current else {}
        state = last.get("state", "pending")
        if state == "pass" and trouble:
            if (len(current) < 2 or current[-2]["state"] != "pass" or not present(last, "resolution")
                    or not all(present(e, "run_id") for e in current[-2:])
                    or current[-2]["evidence"].strip() == last["evidence"].strip()):
                state = "flaky"
        if c["critical"] and c["area"] == "workflow" and state == "pass":
            exercised.add(c["mode"])
        prior = [r for r in history if r["state"] in ("fail", "flaky")]
        priority = prior[-1]["priority"] if prior and state != "pass" else ""
        rows.append((c, state, last, priority))
    require(not areas.intersection(excluded), "An area cannot be both tested and excluded")
    gaps = ["No case for " + a for a in AREAS if a not in areas and a not in excluded]
    mapped = set()
    if not plan:
        gaps.append("No product inventory mapped to cases")
    for surface, ids in plan.items():
        require(isinstance(surface, str) and surface.strip() and isinstance(ids, list)
                and all(isinstance(i, str) and i in seen for i in ids), "Invalid inventory entry or missing case ID")
        if not ids:
            gaps.append("Untested surface · " + clean(surface))
        mapped.update(ids)
    if plan and seen - mapped:
        gaps.append("Cases outside inventory · " + ", ".join(sorted(seen - mapped)))
    gaps += ["No passing critical workflow on " + t for t in sorted(set(targets) - exercised)]
    for target in sorted(set(targets) & {"web", "native"}):
        for area in ("ux", "accessibility"):
            if not any(c["mode"] == target and c["area"] == area for c, *_ in rows):
                gaps.append(f"No hands-on {area} case for {target}")
    risks = [c["id"] for c, s, r, p in rows if s != "pass" and (p in ("P0","P1") or (c["critical"] and s in ("fail","flaky")))]
    incomplete = gaps or any(s in ("pending","blocked","flaky") for c,s,r,p in rows)
    verdict = "HOLD" if risks else "INCOMPLETE" if incomplete else "REVIEW" if any(s != "pass" for c,s,r,p in rows) else "PASS FOR PLANNED SCOPE"
    return verdict, rows, gaps, risks


def report(doc):
    verdict, rows, gaps, risks = read_ledger(doc)
    counts = Counter(s for c,s,r,p in rows)
    ran = sum(counts[k] for k in ("pass","fail","flaky"))
    out = ["# QA decision · " + verdict, "", clean(doc["scope"]), "",
           "Build **" + clean(doc["build"]) + "** · " + datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
           "", f"Executed {ran} of {len(rows)} planned cases on this build. " + " · ".join(f"{counts[k]} {k}" for k in STATES),
           "", "## Release risks and coverage gaps", ""]
    if risks:
        out.append("- Blocking cases " + ", ".join(risks))
    out += ["- " + g for g in gaps]
    if not risks and not gaps:
        out.append("Review the outcomes and exclusions below.")
    out += ["", "## Next actions", ""]
    for c,s,r,p in sorted(rows, key=lambda row: (row[3] or "P4", not row[0]["critical"])):
        if s == "pass":
            continue
        action = r.get("next") or ("Record two independent passes with unique run IDs, separate evidence and a resolution" if s == "flaky" else "Run on the final build")
        out.append(f"- {c['id']} {p} · {clean(c['task'])} — {clean(action)}")
    if all(s == "pass" for c,s,r,p in rows):
        out.append("Review evidence against the original product inventory.")
    out += ["", "## Coverage", "", "| ID | Area / mode | Critical | Outcome | Task | Evidence or reason |", "| --- | --- | --- | --- | --- | --- |"]
    for c,s,r,p in rows:
        out.append("| " + " | ".join(map(clean, [c["id"], c["area"]+" / "+c["mode"], "yes" if c["critical"] else "no", s, c["task"], r.get("evidence") or r.get("observed", "No current result")])) + " |")
    out += ["", "## Surface to case map", ""]
    for surface, ids in doc.get("inventory", {}).items():
        out.append("- " + clean(surface) + " — " + (", ".join(ids) or "Coverage missing"))
    out += ["", "## Exclusions", ""] + (["- " + a + " — " + clean(v) for a,v in doc.get("exclusions", {}).items()] or ["None recorded."])
    out += ["", "## Case history", ""]
    for c,s,r,p in rows:
        out += ["### " + c["id"] + " · " + clean(c["task"]), "", "**Setup** " + clean(c["setup"]), "", "**Expected** " + clean(c["expected"]), ""]
        for event in c.get("runs", []):
            out.append("- " + " · ".join(clean(event[k]) for k in ("build","run_id","state","priority","observed","evidence","next","resolution") if event.get(k)))
        out.append("")
    out.append("This checks recorded outcomes only. Verify evidence, missing surfaces and exclusions independently.")
    return "\n".join(out), 0 if verdict.startswith("PASS") else 1


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("action", choices=["init","check"])
    ap.add_argument("ledger", type=Path)
    args = ap.parse_args()
    try:
        if args.action == "init":
            with args.ledger.open("x", encoding="utf-8") as f:
                json.dump(TEMPLATE, f, indent=2)
            return 0
        md, status = report(json.loads(args.ledger.read_text(encoding="utf-8")))
        print(md)
        return status
    except (ValueError, OSError, TypeError, KeyError) as e:
        print(f"QA input error: {e}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
