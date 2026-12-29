"""依存監査の結果を検証し、公開ログには対象と判定だけを出す。"""
import argparse
import hashlib
import json
import re
import subprocess
import sys
import tempfile
from collections import Counter
from datetime import date, datetime, timezone
from pathlib import Path

NPM = {"npm-production": "--omit=dev", "npm-all": "--include=dev"}
PYTHON = {"python-test": ("ci",), "python-ml": ("torch", "actions")}

# #802 の非公開記録にある1件のみ。照合キーは正規化名==版:指摘ID。
ML_EXCEPTION = "54877530b274c7ad0b3f4488e2f8e8e02c7298642972e48644d6c3756507f7fb"
ML_DEADLINE = date(2027, 1, 12)


def run(*args: str, check: bool = True) -> subprocess.CompletedProcess:
    # ツールの出力には診断内容やインデックスの URL が含まれる。
    return subprocess.run(args, capture_output=True, text=True, check=check, timeout=600)


def npm_findings(target: str) -> int:
    result = run("npm", "audit", "--package-lock-only", NPM[target],
                 "--audit-level=info", "--json", check=False)
    report = json.loads(result.stdout)
    metadata = report["metadata"]
    totals = metadata["vulnerabilities"]
    findings = report["vulnerabilities"]
    if "error" in report or report["auditReportVersion"] != 2 or not isinstance(findings, dict):
        raise ValueError
    counts = Counter(item["severity"] for item in findings.values())
    levels = ("info", "low", "moderate", "high", "critical")
    if (metadata["dependencies"]["total"] <= 0 or totals["total"] != len(findings)
            or any(totals[k] != counts[k] for k in levels) or set(counts).difference(levels)
            or result.returncode != int(bool(findings))):
        raise ValueError
    return len(findings)


def resolved_versions(target: str, directory: Path) -> dict[str, str]:
    # pip 自体や監査ツールの依存が、テスト・ML の解決結果に混入しないようにする。
    env = directory / "target"
    run(sys.executable, "-m", "venv", "--without-pip", str(env))
    pip = (sys.executable, "-m", "pip", "--python", str(env))
    for group in PYTHON[target]:
        run(*pip, "install", "--no-cache-dir", "-r", f"ml-pipeline/requirements-{group}.txt")
    run(*pip, "check")
    packages = json.loads(run(*pip, "list", "--format=json").stdout)
    versions = {}
    for package in packages:
        name = re.sub(r"[-_.]+", "-", package["name"]).lower()
        version = package["version"]
        if name in versions or not re.fullmatch(r"[a-z0-9-]+", name) or not re.fullmatch(r"[\w.!+-]+", version):
            raise ValueError
        versions[name] = version
    if not versions:
        raise ValueError
    if target == "python-ml" and sys.platform == "linux":
        # Linux の実物は CPU 版を必須とし、PyPI 照会時のみ公開版の番号に合わせる。
        if not versions["torch"].endswith("+cpu"):
            raise ValueError
        versions["torch"] = versions["torch"].removesuffix("+cpu")
    return versions


def python_findings(target: str, directory: Path) -> list[dict]:
    versions = resolved_versions(target, directory)
    pins = directory / "resolved.txt"
    pins.write_text("".join(f"{k}=={v}\n" for k, v in versions.items()), encoding="utf-8")
    result = run(sys.executable, "-m", "pip_audit", "--strict", "--no-deps", "--disable-pip",
                 "--vulnerability-service", "pypi", "--format", "json", "--progress-spinner", "off",
                 "--desc", "off", "--aliases", "off", "-r", str(pins), check=False)
    report = json.loads(result.stdout)
    findings = []
    for package in report["dependencies"]:
        name, version = package["name"], package["version"]
        if ("skip_reason" in package or versions.pop(name) != version
                or not isinstance(package["vulns"], list)):
            raise ValueError
        for item in package["vulns"]:
            if not isinstance(item["id"], str) or not item["id"] or not isinstance(item["fix_versions"], list):
                raise ValueError
            key = f"{name}=={version}:{item['id']}"
            findings.append({"digest": hashlib.sha256(key.encode()).hexdigest(),
                             "fixes": item["fix_versions"]})
    # 終了コード 1 だけでは、指摘と検査失敗を区別できない。
    if "error" in report or versions or result.returncode != int(bool(findings)):
        raise ValueError
    return findings


def audit(target: str, today: date | None = None) -> int:
    try:
        if target in NPM:
            count = npm_findings(target)
        else:
            with tempfile.TemporaryDirectory() as tmp:
                findings = python_findings(target, Path(tmp))
            count = len(findings)
            today = today or datetime.now(timezone.utc).date()
            if (target == "python-ml" and today <= ML_DEADLINE
                    and findings == [{"digest": ML_EXCEPTION, "fixes": []}]):
                print(f"::warning::{target} - one finding under review through {ML_DEADLINE} UTC")
                return 0
    except (OSError, subprocess.SubprocessError, ValueError, TypeError, KeyError):
        print(f"::error::{target} - audit failed")
        return 2

    if count:
        print(f"::error::{target} - action required")
        return 1
    print(f"{target} - OK")
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("target", choices=[*NPM, *PYTHON])
    args = parser.parse_args()
    sys.exit(audit(args.target))
