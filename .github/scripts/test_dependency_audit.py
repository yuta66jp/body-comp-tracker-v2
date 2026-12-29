"""判定とログを合成データで検証する。ネットワークやパッケージ導入は不要。"""
import hashlib
import io
import json
import subprocess
import unittest
from contextlib import redirect_stdout, redirect_stderr
from datetime import date, timedelta
from pathlib import Path
from unittest.mock import patch

import dependency_audit as audit


def result(code, data):
    return subprocess.CompletedProcess([], code, json.dumps(data), "PRIVATE stderr")


def npm_report(count):
    return {
        "auditReportVersion": 2,
        "vulnerabilities": {"PRIVATE": {"severity": "low"}} if count else {},
        "metadata": {
            "dependencies": {"total": 3},
            "vulnerabilities": {
                "total": count, "info": 0, "low": count, "moderate": 0, "high": 0, "critical": 0,
            },
        },
    }


def package(*vulns, version="1.0"):
    return {"name": "private-package", "version": version, "vulns": list(vulns)}


FINDING = {"id": "PRIVATE-1", "fix_versions": []}
DEADLINE = date(2027, 1, 12)


class AuditTest(unittest.TestCase):
    def check(self, target, response, expected, today=DEADLINE, version="1.0"):
        output = io.StringIO()
        with (patch.object(audit, "run", return_value=response) as run,
              patch.object(audit, "resolved_versions", return_value={"private-package": version}),
              redirect_stdout(output), redirect_stderr(output)):
            code = audit.audit(target, today)
        self.assertEqual(code, expected)
        self.assertNotIn("private", output.getvalue().lower())
        return run.call_args.args, output.getvalue()

    def test_npm_scopes_use_lock(self):
        for target, flag in [("npm-production", "--omit=dev"), ("npm-all", "--include=dev")]:
            args, _ = self.check(target, result(0, npm_report(0)), 0)
            self.assertIn(flag, args)
            self.assertIn("--package-lock-only", args)
            self.check(target, result(1, npm_report(1)), 1)

    def test_invalid_npm_reports_or_exit_codes_fail_closed(self):
        for response in [
            result(1, {"error": "PRIVATE"}),
            result(1, npm_report(0)), result(0, npm_report(1)), result(2, npm_report(1)),
            result(0, {**npm_report(0), "vulnerabilities": {"PRIVATE": {}}}),
            subprocess.CompletedProcess([], 1, "PRIVATE invalid JSON"),
        ]:
            self.check("npm-production", response, 2)

    def test_python_requires_complete_results(self):
        args, _ = self.check("python-test", result(0, {"dependencies": [package()]}), 0)
        self.assertIn("--strict", args)
        self.assertIn("--disable-pip", args)
        self.check("python-test", result(1, {"dependencies": [package(FINDING)]}), 1)
        for deps in [[], [package(), package()], [package(version="2.0")],
                     [{**package(), "skip_reason": "PRIVATE"}], [package({"id": "PRIVATE"})]]:
            self.check("python-test", result(0, {"dependencies": deps}), 2)
        self.check("python-ml", result(1, {"dependencies": [package()]}), 2)
        self.check("python-ml", result(0, {"dependencies": [package(FINDING)]}), 2)

    def test_only_one_matching_unfixed_ml_finding_can_warn_until_deadline(self):
        digest = hashlib.sha256(b"private-package==1.0:PRIVATE-1").hexdigest()
        report = result(1, {"dependencies": [package(FINDING)]})
        with patch.object(audit, "ML_EXCEPTION", digest):
            _, message = self.check("python-ml", report, 0)
            self.assertIn("::warning::", message)
            self.check("python-ml", report, 1, today=DEADLINE + timedelta(days=1))
            self.check("python-test", report, 1)
            updated = package(FINDING, version="1.1")
            self.check("python-ml", result(1, {"dependencies": [updated]}), 1, version="1.1")
            other = {**FINDING, "id": "PRIVATE-2"}
            fixed = {**FINDING, "fix_versions": ["1.1"]}
            for dep in [package(fixed), package(other), package(FINDING, other)]:
                self.check("python-ml", result(1, {"dependencies": [dep]}), 1)

    def test_ml_install_order_and_linux_cpu_version(self):
        with patch.object(audit.sys, "platform", "linux"), patch.object(audit, "run") as run:
            run.return_value = result(0, [{"name": "torch", "version": "2.0+cpu"}])
            versions = audit.resolved_versions("python-ml", Path("test"))
            self.assertEqual(versions, {"torch": "2.0"})
            installs = [c.args[-1] for c in run.call_args_list if "install" in c.args]
            self.assertEqual(installs, ["ml-pipeline/requirements-torch.txt",
                                        "ml-pipeline/requirements-actions.txt"])
            run.return_value = result(0, [{"name": "torch", "version": "2.0"}])
            self.assertRaises(ValueError, audit.resolved_versions, "python-ml", Path("test"))

    def test_command_failure_is_not_a_finding_and_does_not_leak_details(self):
        error = subprocess.CalledProcessError(1, "PRIVATE", stderr="PRIVATE")
        output = io.StringIO()
        with patch.object(audit, "run", side_effect=error), redirect_stdout(output), redirect_stderr(output):
            self.assertEqual(audit.audit("python-ml", DEADLINE), 2)
        self.assertIn("audit failed", output.getvalue())
        self.assertNotIn("PRIVATE", output.getvalue())
