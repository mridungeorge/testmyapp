"""Regression tests for the coverage checker using synthetic records only."""
from copy import deepcopy
import importlib.util
import json
from pathlib import Path
import signal
import subprocess
import tempfile
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("ledger", ROOT / "scripts/qa.py")
qa = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(qa)
MAP = json.loads((ROOT / "docs/examples/product.json").read_text(encoding="utf-8"))


class Initialisation(unittest.TestCase):
    @unittest.skipUnless(hasattr(signal, "SIGXFSZ"), "Needs POSIX file size limits")
    def test_interrupted_creation_and_retry(self):
        import resource

        for cap in (0, 32):
            def interrupt():
                signal.signal(signal.SIGXFSZ, signal.SIG_IGN)
                resource.setrlimit(resource.RLIMIT_FSIZE, (cap, cap))

            with self.subTest(limit=cap), tempfile.TemporaryDirectory() as folder:
                dest = Path(folder) / "out.json"
                cmd = [sys.executable, qa.__file__, "init", str(dest)]
                error = subprocess.run(cmd, capture_output=True, preexec_fn=interrupt)
                self.assertEqual(error.returncode, 2)
                self.assertEqual(list(Path(folder).iterdir()), [])
                subprocess.run(cmd, check=True)
                self.assertEqual(json.loads(dest.read_bytes()), qa.TEMPLATE)
                dest.write_bytes(b"existing data")
                self.assertEqual(subprocess.run(cmd, capture_output=True).returncode, 2)
                self.assertEqual(dest.read_bytes(), b"existing data")


class Coverage(unittest.TestCase):
    def setUp(self):
        # The records exercise validation logic. They never represent executed app tests.
        self.doc = qa.full_plan(deepcopy(MAP))
        self.index = {c["id"]: c for c in self.doc["cases"]}
        for c in self.index.values():
            c["expected"] = "synthetic expected result"
            c["runs"] = [dict(build=self.doc["build"], run_id="test-double", state="pass",
                              observed="stub observation", evidence="stub reference", method="unit fixture",
                              driver="fixture", surface_evidence="fixture screen", visual_review="fixture layout",
                              independent_check="fixture control", provider="live", model="fixture identifier",
                              steps="fixture steps", interaction="automated")]

    def verdict(self):
        return qa.read_ledger(self.doc)[0]

    def test_complete_records(self):
        self.assertEqual(self.verdict(), "PASS FOR PLANNED SCOPE")

    def test_unexecuted_plan(self):
        doc = qa.full_plan(MAP)
        self.assertEqual(qa.read_ledger(doc)[0], "INCOMPLETE")

    def test_missing_screen_proof(self):
        del self.index["phone.screen"]["runs"][0]["surface_evidence"]
        self.assertEqual(self.verdict(), "INCOMPLETE")

    def test_unexercised_control(self):
        self.index["desk.actions2"]["runs"] = []
        self.assertEqual(self.verdict(), "INCOMPLETE")

    def test_static_review_cannot_replace_automation(self):
        self.index["desk.actions1"]["runs"][0]["interaction"] = "review"
        self.assertEqual(self.verdict(), "INCOMPLETE")

    def test_new_control(self):
        self.doc["surfaces"][0]["actions"].append("Export")
        self.assertEqual(self.verdict(), "INCOMPLETE")

    def test_missing_role_journey(self):
        self.doc["surfaces"][1]["journeys"] = []
        with self.assertRaises(ValueError):
            self.verdict()

    def test_replayed_chat(self):
        self.index["desk.chat.live"]["runs"][0]["provider"] = "replay"
        self.assertEqual(self.verdict(), "INCOMPLETE")

    def test_no_ai_without_basis(self):
        for surface in self.doc["surfaces"]:
            surface["features"] = []
        with self.assertRaises(ValueError):
            self.verdict()

    def test_missing_followup(self):
        self.index["desk.chat.followup"]["runs"] = []
        self.assertEqual(self.verdict(), "INCOMPLETE")

    def test_claimed_effect_without_readback(self):
        del self.index["desk.tools.execute"]["runs"][0]["independent_check"]
        self.assertEqual(self.verdict(), "INCOMPLETE")

    def test_security_omitted(self):
        self.doc["cases"].remove(self.index["app.security.policy"])
        self.doc["inventory"]["Cross-cutting checks"].remove("app.security.policy")
        self.assertEqual(self.verdict(), "INCOMPLETE")

    def test_missing_security_evidence(self):
        del self.index["desk.accounts.scope"]["runs"][0]["independent_check"]
        self.assertEqual(self.verdict(), "INCOMPLETE")

    def test_security_failure_and_retests(self):
        case = self.index["app.security.privacy"]
        first = case["runs"][0]
        case["runs"] = [dict(first, state="fail", priority="P1", next="repair", run_id="baseline")]
        self.assertEqual(self.verdict(), "HOLD")
        case["runs"].append(first)
        self.assertEqual(self.verdict(), "HOLD")
        case["runs"].append(dict(first, run_id="second", resolution="unit fixture"))
        self.assertEqual(self.verdict(), "HOLD")
        case["runs"][-1]["evidence"] = "separate stub"
        self.assertEqual(self.verdict(), "PASS FOR PLANNED SCOPE")

    def test_import_runner_records_and_reject_replay(self):
        key = "desk.chat.live"
        self.index[key]["runs"] = []
        row = dict(id=key, state="pass", observed="Fixture text", driver="web",
                   attachments=[], providerDeclared="live")
        data = dict(build=self.doc["build"], run="local-01", results=[row])
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / (key + ".result.json")).write_text(json.dumps(row))
            qa.reconcile(self.doc, data, root)
            self.assertEqual(self.verdict(), "INCOMPLETE")
            with self.assertRaises(ValueError):
                qa.reconcile(deepcopy(self.doc), data, root)
            with self.assertRaises(ValueError):
                qa.reconcile(self.doc, dict(data, build="wrong"), root)

    def test_api_cannot_replace_screen_case(self):
        key = "desk.screen"
        row = dict(id=key, state="pass", observed="Fixture", driver="api", attachments=[])
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / (key + ".result.json")).write_text(json.dumps(row))
            with self.assertRaises(ValueError):
                qa.reconcile(self.doc, dict(build=self.doc["build"], run="api-01", results=[row]), root)

    def test_stale_build(self):
        self.doc["build"] = "next"
        self.assertEqual(self.verdict(), "INCOMPLETE")

    def test_package_report_is_not_app_coverage(self):
        cmd = [sys.executable, str(ROOT / "scripts/qa.py"), "check", str(ROOT / "docs/run/cases.json"), "--full"]
        self.assertEqual(subprocess.run(cmd, capture_output=True).returncode, 2)


if __name__ == "__main__":
    unittest.main()
