"""Verify the shipped skill locally and feed the observed results into its own CLI."""
import argparse
import ast
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = ROOT / "dist/test-my-app.zip"
SINGLE = ROOT / "dist/standalone/SKILL.md"
CLI = ROOT / "scripts/qa.py"
JS = ROOT / "scripts/journeys.spec.cjs"
JS_FILES = [JS, *(ROOT / "scripts" / n for n in ("run.cjs", "web.cjs", "device.cjs", "app.cjs", "checks.cjs", "security.cjs", "report.cjs"))]
PREFIX = "test-my-app/"


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def require(condition, why):
    if not condition:
        raise ValueError(why)


def archive():
    with ZipFile(PACKAGE) as z:
        bad = z.testzip()
        require(bad is None, "Damaged ZIP member")
        names = z.namelist()
        require(len(names) == len(set(names)), "Duplicate paths")
        require(len(names) > 0 and PREFIX + "SKILL.md" in names, "Missing skill root")
        require(all(n.startswith(PREFIX) and ".." not in n.split("/") and
                    "\\" not in n and "//" not in n for n in names), "Unexpected member path")
        return f"{len(names)} unique files, CRCs valid"


def parity():
    paths = [ROOT / "SKILL.md", *sorted((ROOT / "references").glob("*.md")), CLI, *JS_FILES]
    expected = {PREFIX + p.relative_to(ROOT).as_posix(): p for p in paths}
    with ZipFile(PACKAGE) as z:
        require(set(z.namelist()) == set(expected), "ZIP member list differs")
        same = sum(z.read(name) == path.read_bytes() for name, path in expected.items())
        require(same == len(paths), f"Only {same} files match")
        return f"{same}/{len(paths)} byte-identical"


def guides():
    links = set(re.findall(r'\]\((references/[\w.-]+\.md)\)', (ROOT / "SKILL.md").read_text(encoding="utf-8")))
    files = {p.relative_to(ROOT).as_posix() for p in (ROOT / "references").glob("*.md")}
    require(links and links == files, "Broken or missing guide links")
    return f"{len(links)}/{len(files)} guides linked"


def embedded(language):
    blocks = re.findall(r'```' + language + r'\n(.*?)\n```', SINGLE.read_text(encoding="utf-8"), re.S)
    require(len(blocks) == 1, "Expected one embedded block")
    return blocks[0]


def python_copy():
    source = CLI.read_text(encoding="utf-8")
    require(ast.dump(ast.parse(source)) == ast.dump(ast.parse(embedded("python"))),
            "Python code differs")
    return "Syntax trees match"


def javascript_copy():
    source = SINGLE.read_text(encoding="utf-8")
    blocks = re.findall(r'```javascript\n(.*?)\n```', source, re.S)
    require(len(blocks) == len(JS_FILES), "Unexpected script count")
    for script, block in zip(JS_FILES, blocks):
        require(block.strip() == script.read_text(encoding="utf-8").strip(), "Embedded script mismatch")
    return f"{len(JS_FILES)} sources match"


def javascript_syntax():
    node = shutil.which("node")
    if not node:
        raise FileNotFoundError("Node.js unavailable")
    for script in JS_FILES:
        result = subprocess.run([node, "--check", str(script)], capture_output=True, timeout=15)
        require(result.returncode == 0, "JavaScript syntax error")
    return f"{len(JS_FILES)} syntax checks passed"


def initialise():
    with TemporaryDirectory() as directory:
        target = Path(directory) / "cases.json"
        cmd = [sys.executable, str(CLI), "init", str(target)]
        result = subprocess.run(cmd, capture_output=True, timeout=15)
        require(result.returncode == 0 and target.is_file(), "Init failed")
        doc = json.loads(target.read_bytes())
        require(doc["cases"] == [] and doc["inventory"] == {}, "Unexpected starting data")
        return f"New ledger, exit {result.returncode}"


def protect():
    with TemporaryDirectory() as directory:
        path = Path(directory) / "cases.json"
        path.write_bytes(PACKAGE.name.encode())
        before = digest(path)
        result = subprocess.run([sys.executable, str(CLI), "init", str(path)],
                                capture_output=True, timeout=15)
        require(result.returncode == 2 and before == digest(path), "Existing file not protected")
        return f"File unchanged, exit {result.returncode}"


TESTS = [
    ("ZIP integrity", "security", "Safe paths, no duplicates or CRC errors", archive),
    ("Release vs source", "release", "Every member matches the source tree", parity),
    ("Reference links", "ux", "All local guides are linked from SKILL.md", guides),
    ("Standalone Python", "data", "Embedded Python parses to the same tree", python_copy),
    ("Standalone JS", "data", "Embedded JavaScript matches the runner", javascript_copy),
    ("Playwright syntax", "release", "Node accepts the browser script", javascript_syntax),
    ("First run", "workflow", "Init creates an empty ledger", initialise),
    ("Overwrite guard", "resilience", "Init refuses to replace existing data with exit 2", protect),
]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, help="New directory for cases, report and transcript")
    args = parser.parse_args()
    with TemporaryDirectory() as tmp:
        out = args.out or Path(tmp)
        if args.out:
            out.mkdir(parents=True, exist_ok=False)
        build = hashlib.sha256((digest(PACKAGE) + digest(SINGLE) + digest(Path(__file__))).encode()).hexdigest()
        run = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        data = dict(scope="Local release files and ledger CLI", build=build[:16], targets=["cli"],
                    inventory={}, cases=[], exclusions={
                        "accessibility": "Package verification only. No UI or assistive technology exercised.",
                        "performance": "No runtime performance budget in this check.",
                        "ai": "No model calls in this local package check."})
        lines = []

        def emit(line):
            lines.append(line)
            print(line, flush=True)

        emit(f"dist/{PACKAGE.name}   {PACKAGE.stat().st_size:,} bytes")
        emit(f"SHA-256   {digest(PACKAGE)}")
        for number, (label, area, expectation, test) in enumerate(TESTS, 1):
            key = f"Q{number:02}"
            result = dict(build=data["build"], run_id=f"{run}-{key}")
            try:
                result.update(observed=test(), state="pass")
            except FileNotFoundError:
                result.update(observed="Missing required tool or file", state="blocked",
                              next="Check the source tree, package and Node.js installation")
            except Exception as problem:
                result.update(observed=str(problem) if isinstance(problem, ValueError) else type(problem).__name__,
                              state="fail", priority="P1", next=f"Inspect {label} and rerun")
            emit(f"{result['state'].upper():7} {key}  {label:20} {result['observed']}")
            result["evidence"] = f"output.txt line {len(lines)}"
            data["cases"].append(dict(id=key, task=label, mode="cli", critical=True,
                                      area=area, setup="Local checkout, disposable CLI paths",
                                      expected=expectation, runs=[result]))
            data["inventory"].setdefault(area, []).append(key)
        ledger = out / "cases.json"
        ledger.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
        checked = subprocess.run([sys.executable, str(CLI), "check", str(ledger)],
                                 capture_output=True, timeout=15)
        if checked.returncode not in (0, 1):
            sys.stderr.buffer.write(checked.stderr)
            return checked.returncode
        (out / "report.md").write_bytes(checked.stdout)
        report = checked.stdout.decode("utf-8").splitlines()
        emit(next(line for line in report if line.startswith("Executed ")).replace(" · ", "  ").split("  ", 1)[0])
        emit(report[0].split(" · ", 1)[-1])
        (out / "output.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
        return checked.returncode


if __name__ == "__main__":
    sys.exit(main())
