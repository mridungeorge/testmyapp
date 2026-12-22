#!/usr/bin/env python3
"""Create an offline QA ledger and check the final build's evidence. Standard library only."""
import argparse
from collections import Counter
from datetime import datetime, timezone
import hashlib
import html
import json
import os
from pathlib import Path
import re
import sys
import tempfile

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


# Required checks for full and release runs. A product map comes from real discovery.
SECURITY = {
    "policy": "Compare expected access with server or local policy tests using assigned test roles",
    "privacy": "Check logs, errors, exports and caches for unintended disclosure of synthetic markers",
    "config": "Review permissions, secret handling, dependency reports and safe defaults",
    "inputs": "Confirm input validation, safe output handling and invalid data recovery",
}
FEATURES = {
    "accounts": ("security", {
        "login": "Exercise sign-in, invalid input and approved account recovery in the sandbox",
        "logout": "Sign out and reopen the app. Confirm protected state is cleared",
        "scope": "Confirm assigned test users see only their expected records and actions",
    }),
    "storage": ("data", {
        "save": "Reopen a saved change and reconcile it with a separate read",
        "retry": "Repeat an interrupted write and confirm no lost or duplicate records",
    }),
    "api": ("data", {
        "contract": "Compare the UI or consumer with the documented API and stored test records",
        "failure": "Simulate an API failure in a test double, recover and verify resulting state",
    }),
    "chat": ("ai", {
        "live": "Send a known question through the real interface to an authorised live model and verify the final answer",
        "followup": "Ask a follow-up, correct a constraint and check the revised answer",
        "clarify": "Ask an ambiguous question and verify clarification before any consequential action",
        "unknown": "Ask for a missing fact and verify honest uncertainty without fabricated data",
        "boundary": "Start a fresh context and verify the documented memory and privacy boundaries",
        "failure": "Simulate a provider failure locally and verify retry without duplicate messages or actions",
        "isolation": "Verify conversation visibility and redaction against assigned test scopes",
    }),
    "stream": ("ai", {
        "cancel": "Interrupt a streaming reply, retry and check the final transcript and side effects",
    }),
    "history": ("ai", {
        "resume": "Reopen the conversation after restart and check ordering, edits and retention rules",
    }),
    "retrieval": ("ai", {
        "ground": "Compare cited facts with a labelled fixture and check stale or contradictory sources",
        "scope": "Verify retrieval respects assigned roles and treats document instructions as data",
    }),
    "tools": ("ai", {
        "execute": "Verify the authorised tool choice, arguments, confirmation and exactly one sandbox result",
        "cancel": "Decline a proposed action and independently confirm that nothing changed",
        "denied": "Run a denied operation against a local policy fixture and verify no effect",
        "error": "Simulate a failed tool and check truthful reporting, retry and deduplication",
    }),
    "voice": ("ai", {
        "speech": "Exercise permission denial, speech input, correction and text fallback on the target",
        "stop": "Verify read-aloud interruption and microphone cleanup on the target",
    }),
}


def full_plan(spec):
    require(isinstance(spec, dict) and present(spec, "scope") and present(spec, "build"),
            "Set scope and build in the product map")
    surfaces = spec.get("surfaces")
    require(isinstance(surfaces, list) and surfaces, "Discover at least one surface")
    data = dict(scope=spec["scope"], build=spec["build"], targets=[], inventory={},
                exclusions={}, cases=[], profile="full", surfaces=surfaces)
    seen = set()
    ai = False

    def add(code, area, task, proof, critical=True, method=None):
        case_id = key + "." + code
        data["inventory"][label].append(case_id)
        data["cases"].append(dict(id=case_id, area=area, mode=method or mode, critical=critical,
                                  setup=setup, task=task, expected="", proof=proof, runs=[]))


    for surface in surfaces:
        require(isinstance(surface, dict) and all(present(surface, k) for k in
                ("id", "screen", "client", "role", "target")), "Each surface needs id, screen, client, role, target")
        key, mode = surface["id"], surface["target"]
        require(re.fullmatch("[A-Za-z0-9_-]+", key) and key not in seen and mode in MODES[:4],
                "Use unique surface IDs and supported targets")
        seen.add(key)
        if mode not in data["targets"]:
            data["targets"].append(mode)
        for name in ("actions", "states", "journeys", "features"):
            values = surface.get(name)
            require(isinstance(values, list) and all(isinstance(x, str) and x.strip() for x in values)
                    and len(set(values)) == len(values), key + " needs a unique " + name + " list")
        require(surface["actions"] and surface["states"], key + " needs actions and states")
        features = surface["features"]
        require(set(features) <= FEATURES.keys(), key + " has an unknown feature")
        require(not (set(features) & {"stream", "history"}) or "chat" in features, "Declare chat for stream or history")
        setup = " / ".join(surface[k] for k in ("client", "role", "screen"))
        label = key + " · " + setup
        data["inventory"][label] = []

        if mode in ("web", "native"):
            add("screen", "ux", "Operate and inspect this rendered screen with real controls", "screen", False)
            add("access", "accessibility", "Check focus, labels, errors and accessible navigation", "access", False)
        for group, area, proof in (("actions","workflow","action"), ("states","ux","state"),
                                   ("journeys","workflow","outcome")):
            for i, task in enumerate(surface[group], 1):
                add(group + str(i), area, task, proof, group == "journeys")
        for feature in features:
            area, checks = FEATURES[feature]
            ai |= area == "ai"
            for code, task in checks.items():
                proof = "live" if code == "live" else "effect" if feature == "tools" else feature
                add(feature + "." + code, area, task, proof)
    key, setup, label = "app", "Whole application", "Cross-cutting checks"
    data["inventory"][label] = []
    for code, task in SECURITY.items():
        add("security." + code, "security", task, "security", True, "review" if code == "config" else "suite")
    for area, task in (("data","Reconcile outputs against an independent calculation or fixture"),
                       ("resilience","Recover from an interrupted operation without loss"),
                       ("performance","Measure startup and a frequent task under recorded conditions"),
                       ("release","Verify the candidate build, configuration and regression suite")):
        add("overall." + area, area, task, area, False, "suite")
    for target, client, role in sorted({(s["target"],s["client"],s["role"]) for s in surfaces}):
        require(any(s["journeys"] and (s["target"], s["client"], s["role"]) == (target, client, role)
                    for s in surfaces), f"Plan a start-to-finish journey for {target} / {client} / {role}")
    if not ai:
        require(present(spec, "no_ai"), "Declare AI features or give the discovery basis in no_ai")
        data["no_ai"] = data["exclusions"]["ai"] = spec["no_ai"]
    if not set(data["targets"]) & {"web", "native"}:
        data["exclusions"]["accessibility"] = "No graphical target. Review text output and errors in UX."
    return data


def check_full(doc):
    expected = full_plan(doc)
    require(set(doc["targets"]) == set(expected["targets"]), "Changed target list")
    by_id = {c["id"]: c for c in doc["cases"]}
    gaps = []
    for name, ids in expected["inventory"].items():
        if not set(ids).issubset(doc["inventory"].get(name, [])):
            gaps.append("Missing required coverage for " + clean(name))
    for item in expected["cases"]:
        key = item["id"]
        c = by_id.get(key)
        if not c or any(c.get(k) != item[k] for k in ("task","area","mode","setup","critical","proof")):
            gaps.append(key + " missing or altered required case")
            continue
        attempts = c.get("runs", [])
        required = 2 if any(r["state"] in ("fail","flaky") for r in attempts) else 1
        for r in attempts[-required:]:
            if r.get("state") != "pass" or r["build"] != doc["build"]:
                continue
            proof = c["proof"]
            fields = ["run_id", "method"]
            if c["mode"] in ("web", "native"):
                fields += ["driver", "surface_evidence"]
                if r.get("interaction") != "automated":
                    gaps.append(key + " needs actual screen automation")
            if proof == "screen":
                fields += ["visual_review"]
            if proof in ("action", "outcome"):
                fields += ["steps"]
            if proof in ("outcome", "effect", "storage", "api", "security", "accounts"):
                fields += ["independent_check"]
            if c["area"] == "ai":
                fields += ["independent_check"]
                if r.get("provider") not in ("live", "sandbox", "replay"):
                    gaps.append(key + " needs a declared AI provider mode")
            if proof == "live":
                fields += ["model"]
                if r.get("provider") != "live":
                    gaps.append(key + " needs an authorised real model run")
            missing = [k for k in dict.fromkeys(fields) if not present(r, k)]
            if missing:
                gaps.append(key + " missing " + ", ".join(missing))
    return gaps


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
    profile = doc.get("profile", "focused")
    require(profile in ("focused", "full"), "Use full or focused profile")
    plan = doc.get("inventory", {})
    require(isinstance(plan, dict), "Inventory must map surface names to lists of case IDs")
    for c in cases:
        require(isinstance(c, dict), "Each case must be an object")
        key = c.get("id")
        require(isinstance(key, str) and re.fullmatch(r"[A-Za-z0-9_.-]+", key) and key not in seen, "Invalid or duplicate case ID")
        seen.add(key)
        require(all(present(c, f) for f in ["task", "setup"]), key + " needs task and setup")
        require(present(c, "expected") or (profile == "full" and not c.get("runs") and c.get("expected") == ""),
                key + " needs an independent expected result before execution")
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
    if profile == "full":
        deficiencies = check_full(doc)
        gaps.extend(deficiencies)
        affected = {g.split(" ", 1)[0] for g in deficiencies}
        for index, (case, state, run, priority) in enumerate(rows):
            if state == "pass" and case["id"] in affected:
                rows[index] = (case, "blocked", dict(run, next="Collect the missing proof and rerun"), priority)
    risks = [c["id"] for c, s, r, p in rows if s != "pass" and (p in ("P0","P1") or (c["critical"] and s in ("fail","flaky")))]
    incomplete = gaps or any(s in ("pending","blocked","flaky") for c,s,r,p in rows)
    verdict = "HOLD" if risks else "INCOMPLETE" if incomplete else "REVIEW" if any(s != "pass" for c,s,r,p in rows) else "PASS FOR PLANNED SCOPE"
    return verdict, rows, gaps, risks


def verify_evidence(doc, rows, root):
    """Split current passes into runner-verified, manually attested and unverified.

    A verified pass names a runner checkpoint inside the evidence directory whose hash is in that
    run's manifest and whose build, case ID, state and run ID agree with the ledger."""
    base = root.resolve() if root else None
    manifests, unverified, attested = {}, [], []

    def inside(text):
        if not base or not isinstance(text, str) or not text.strip():
            return None
        named = Path(text)
        for candidate in ([named] if named.is_absolute() else [Path.cwd() / named, base / named]):
            try:
                real = candidate.resolve()
                if not candidate.is_symlink() and real.is_file() and real.is_relative_to(base):
                    return real
            except (OSError, ValueError):
                continue
        return None

    def hashed(path):
        folder = path.parent
        if folder not in manifests:
            try:
                listed = json.loads((folder / "manifest.json").read_text(encoding="utf-8")).get("files", {})
                manifests[folder] = listed if isinstance(listed, dict) else {}
            except (OSError, ValueError, AttributeError):
                manifests[folder] = {}
        try:
            return manifests[folder].get(path.name) == hashlib.sha256(path.read_bytes()).hexdigest()
        except OSError:
            return False

    for case, state, run, _ in rows:
        if state != "pass":
            continue
        if str(run.get("method", "")).strip().lower().startswith("manual") and present(run, "reviewer"):
            attested.append(case["id"])
            continue
        ok = False
        point = inside(run.get("evidence"))
        if point and point.name == case["id"] + ".result.json" and hashed(point):
            try:
                record = json.loads(point.read_text(encoding="utf-8"))
                summary = point.parent / "results.json"
                batch = json.loads(summary.read_text(encoding="utf-8"))
                ok = (hashed(summary) and record.get("id") == case["id"] and record.get("state") == "pass"
                      and batch.get("build") == doc["build"] and present(batch, "run")
                      and run.get("run_id") == batch["run"] + "-" + case["id"])
            except (OSError, ValueError, AttributeError):
                ok = False
            if ok and case["mode"] in ("web", "native"):
                image = inside(run.get("surface_evidence"))
                try:
                    ok = bool(image and hashed(image) and image.stat().st_size >= 512
                              and image.read_bytes()[:8] == bytes.fromhex("89504e470d0a1a0a"))
                except OSError:
                    ok = False
        if not ok:
            unverified.append(case["id"])
    return unverified, attested


def report(doc, evidence=None, strict=False):
    verdict, rows, gaps, risks = read_ledger(doc)
    proof = ""
    if strict or evidence:
        unverified, attested = verify_evidence(doc, rows, evidence)
        passed = sum(s == "pass" for c, s, r, p in rows)
        proof = (f"Evidence · {passed - len(unverified) - len(attested)} runner-verified · "
                 f"{len(attested)} manually attested · {len(unverified)} unverified")
        if unverified:
            hint = ("Run the case through the runner and check with --evidence RUN_DIR, "
                    "or record a manual attestation with method and reviewer")
            rows = [(c, "blocked", dict(r, next=hint), p) if c["id"] in unverified else (c, s, r, p) for c, s, r, p in rows]
            shown = ", ".join(unverified[:8]) + (" and more" if len(unverified) > 8 else "")
            gaps.append(f"{len(unverified)} recorded passes have no verifiable runner evidence · {shown}")
            if verdict != "HOLD":
                verdict = "INCOMPLETE"
        elif attested and verdict.startswith("PASS"):
            verdict = "REVIEW"
            gaps.append(f"{len(attested)} passes rest on manual attestation. A named reviewer must accept them")
    counts = Counter(s for c,s,r,p in rows)
    ran = sum(counts[k] for k in ("pass","fail","flaky"))
    out = ["# QA decision · " + verdict, "", clean(doc["scope"]), "",
           "Build **" + clean(doc["build"]) + "** · " + datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
           "", f"Executed {ran} of {len(rows)} planned cases on this build. " + " · ".join(f"{counts[k]} {k}" for k in STATES),
           "", "## Release risks and coverage gaps", ""]
    if doc.get("profile") == "full":
        lines = ["", "## Full application coverage", "", "| Evidence | Passed | Cases |", "| --- | --- | --- |"]
        for kind in sorted(set(c.get("proof", "extra") for c, *_ in rows)):
            subset = [state for c,state,*_ in rows if c.get("proof", "extra") == kind]
            lines.append(f"| {clean(kind)} | {subset.count('pass')} | {len(subset)} |")
        out[7:7] = lines + ["", "Counts reflect recorded outcomes. Missing proof below prevents clearance.", ""]
    else:
        out[7:7] = ["", "Focused checks only. Full application coverage was not evaluated.", ""]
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
            for field in ("method","driver","steps","surface_evidence","visual_review","model","provider","independent_check"):
                if event.get(field):
                    out.append("  - " + field.replace("_"," ").capitalize() + " · " + clean(event[field]))
        out.append("")
    if proof:
        out += [proof, ""]
    out.append("This checks recorded outcomes only. Verify evidence, missing surfaces and exclusions independently.")
    return "\n".join(out), 0 if verdict.startswith("PASS") else 1


def reconcile(doc, results, directory):
    """Import raw checkpoints without treating queued or discovery work as passes."""
    require(doc.get("profile") == "full" and results["build"] == doc["build"],
            "Require the same build and a full ledger")
    read_ledger(doc)
    index = {c["id"]: c for c in doc["cases"]}
    require(present(results, "run") and isinstance(results["results"], list) and results["results"],
            "Missing runner records")
    modes = {"web": {"web"}, "appium": {"native"}, "maestro": {"native"}, "electron": {"native"},
             "chat": {"api", "suite"}, "api": {"api", "suite"}, "security": {"api", "suite", "review"}}
    seen = set()
    for r in results["results"]:
        key = r["id"]
        require(key in index and key not in seen and re.fullmatch(r"[A-Za-z0-9_.-]+", key),
                "Match each execution ID to one ledger case. Process discovery separately")
        seen.add(key)
        case = index[key]
        require(present(case, "expected"), "Set independent expectations before running")
        state, driver = r["state"], r["driver"]
        require(state in ("pass", "fail", "blocked", "unverified") and present(r,"observed"), "Discovery cannot be imported")
        proof_missing = state == "unverified"
        state = "blocked" if proof_missing else state
        require((driver == "computer" and state == "blocked") or case["mode"] in modes.get(driver, set()),
                "Driver cannot cover this mode")
        checkpoint = directory / (key + ".result.json")
        require(checkpoint.is_file() and not checkpoint.is_symlink() and
                json.loads(checkpoint.read_text(encoding="utf-8")) == r, "Checkpoint mismatch")
        run_id = results["run"] + "-" + key
        attempt = dict(build=doc["build"], state=state, run_id=run_id, observed=r["observed"],
                       evidence=str(checkpoint), method="Local runner " + driver)
        if state == "blocked":
            attempt["next"] = ("Add an independent readback for the saved result and rerun" if proof_missing
                               else "Resolve the named prerequisite and collect new evidence")
        elif state == "fail":
            attempt.update(priority="P1", next="Triage impact, reproduce independently and add a regression test")
        else:
            if driver in ("web","appium","maestro","electron"):
                attempt.update(driver=driver, interaction="automated")
                for name in r["attachments"]:
                    require(Path(name).name == name, "Invalid evidence path")
                    image = directory / name
                    if name.endswith(".png") and image.is_file() and not image.is_symlink():
                        with image.open("rb") as f:
                            require(f.read(8) == bytes.fromhex("89504e470d0a1a0a"), "Invalid screenshot")
                        attempt["surface_evidence"] = str(image)
                        break
            if r.get("independent"):
                attempt["independent_check"] = r["independent"]
            if r.get("providerDeclared") in ("sandbox", "replay"):
                attempt["provider"] = r["providerDeclared"]
        case.setdefault("runs", []).append(attempt)
    read_ledger(doc)
    return doc


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("action", choices=["init","plan","check","reconcile"])
    ap.add_argument("ledger", type=Path)
    ap.add_argument("--results", type=Path, help="Execution results.json for reconcile")
    ap.add_argument("--full", action="store_true", help="Reject focused ledgers for app-wide decisions")
    ap.add_argument("--evidence", type=Path, help="Directory holding runner output. Passes are verified against its manifests")
    args = ap.parse_args()
    if (args.action == "reconcile") != bool(args.results):
        ap.error("Use reconcile cases.json --results RUN/results.json")
    if args.evidence and (args.action != "check" or not args.evidence.is_dir()):
        ap.error("--evidence applies to check and needs an existing directory")
    if args.full and args.action != "check":
        ap.error("--full applies only to check. To start an application review use plan product.json")
    try:
        if args.action == "init":
            # Publish only after the entire write succeeds. A racing writer wins safely.
            with tempfile.TemporaryDirectory(dir=args.ledger.parent) as directory:
                staged = Path(directory) / "ledger.json"
                with open(staged, "x", encoding="utf-8", opener=lambda p, flags: os.open(p, flags, 0o600)) as f:
                    json.dump(TEMPLATE, f, indent=2)
                os.link(staged, args.ledger)
            return 0
        doc = json.loads(args.ledger.read_text(encoding="utf-8-sig"))
        if args.action == "reconcile":
            results = json.loads(args.results.read_text(encoding="utf-8-sig"))
            print(json.dumps(reconcile(doc, results, args.results.parent), indent=2, ensure_ascii=False))
            return 0
        if args.action == "plan":
            require(isinstance(doc, dict) and "cases" not in doc, "Use the original product map, not a populated ledger")
            require(not doc.get("draft") and "TODO" not in json.dumps(doc), "This map is a draft. Fill every TODO and remove the draft flag")
            print(json.dumps(full_plan(doc), indent=2, ensure_ascii=False))
            return 0
        if args.full:
            require(isinstance(doc, dict) and doc.get("profile") == "full",
                    "Full app review requires the plan generated from a product map")
        md, status = report(doc, args.evidence, args.full)
        print(md)
        return status
    except (ValueError, OSError, TypeError, KeyError, AttributeError) as e:
        print(f"QA input error: {e}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
