#!/usr/bin/env python3
"""Read deployment scripts without executing them or exposing argument values."""
import datetime
import hashlib
import json
from pathlib import Path
import re
import sys

SCRIPTS = (
    Path("/usr/local/bin/seoulisland-deploy.sh"),
    Path("/usr/local/bin/seoulisland-activate.sh"),
    Path("/usr/local/bin/seoulisland-db-backup.sh"),
)
SENSITIVE = re.compile(r"secret|password|passwd|token|credential|authorization|api.?key|private.?key|jdbc|postgres(?:ql)?://|(?:^|[^a-z])(?:auth|cred|pass|pwd)(?:[^a-z]|$)", re.I)
OPERATIONS = re.compile(r"\bdocker\s+(?:run|start|stop|restart|rm|update|inspect|ps|exec)|\bsystemctl\s+(?:start|stop|restart|reload)|\b(?:pg_dump|pg_restore|psql|nginx|rsync|sleep|curl|cp|mv|rm|ln|flock|source|eval)\b|\bseoulisland-(?:deploy|activate|activate-role|db-backup|db-restore)\.sh\b")
CONTROL = re.compile(r"^(if|elif|else|fi|case|esac|for|while|until|do|done|then|return|exit|trap)\b")
ASSIGNMENT = re.compile(r"^(?:export\s+)?([A-Za-z_][A-Za-z_0-9]*)=")


def sanitize(text):
    output = []
    for number, raw in enumerate(text.splitlines(), 1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if SENSITIVE.search(line):
            output.append(f"{number:04d} [entire line redacted]")
            continue
        if re.match(r"^(?:echo|printf)\b", line):
            continue
        control = CONTROL.match(line)
        assignment = ASSIGNMENT.match(line)
        operations = list(dict.fromkeys(OPERATIONS.findall(line)))
        parts = []
        if control:
            parts.append(control.group(1).upper() + " [condition/arguments omitted]")
        if assignment:
            parts.append("ASSIGN " + assignment.group(1) + " [value omitted]")
        if operations:
            parts.append("OPERATIONS " + ", ".join(operations) + " [arguments omitted]")
        if parts:
            output.append(f"{number:04d} " + " | ".join(parts))
    return "\n".join(output) + "\n"


def structural_facts(text):
    joined = text.replace("\\\n", " ")
    runs = re.findall(r"docker\s+run[^\n]*", joined)
    return {
        "errexitAndPipefailObserved": bool(re.search(r"set\s+-[^\n]*e[^\n]*pipefail", text)),
        "tagFromFirstArgumentObserved": bool(re.search(r"TAG=[^\n]*\$\{?1", text)),
        "jarAssignmentUsesTagObserved": bool(re.search(r"JAR=[^\n]*\$(?:TAG|\{TAG\})[^\n]*\.jar", text)),
        "dockerRunMountsTagOrJarObserved": any(re.search(r"(?:-v|--volume)[^\n]*(?:\$(?:JAR|\{JAR\})|\$(?:TAG|\{TAG\})\.jar)", run) for run in runs),
        "dockerRunReferencesOldOrPrevObserved": any(re.search(r"\$(?:OLD|PREV|\{OLD|\{PREV)", run) for run in runs),
        "customPgDumpFormatObserved": bool(re.search(r"pg_dump[^\n]*(?:-Fc|--format[= ](?:custom|c)\b|-F\s+c\b)", joined)),
        "restartOrRestoreLineNumbers": [number for number, line in enumerate(text.splitlines(), 1) if not line.lstrip().startswith("#") and re.search(r"docker\s+(?:start|restart)|pg_restore|seoulisland-db-restore\.sh", line)],
        "printedVariableAfterDumpObserved": bool(re.search(r"pg_dump[\s\S]*?(?:echo|printf)[^\n]*\$[A-Za-z_{]", text)),
        "unresolved": "These are lexical observations, not a safety verdict. Review branches, omitted lines, indirect commands, and whether the printed backup path names a completed successful dump.",
    }


def capture(output):
    output.mkdir(parents=True, exist_ok=True)
    manifest = {"capturedUtc": datetime.datetime.now(datetime.timezone.utc).isoformat(), "scripts": []}
    for script in SCRIPTS:
        data = script.read_bytes()
        manifest["scripts"].append({"path": str(script), "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data), "lines": len(data.splitlines()), "structuralObservations": structural_facts(data.decode("utf-8", errors="replace"))})
        (output / (script.name + ".controlflow.txt")).write_text(sanitize(data.decode("utf-8", errors="replace")), encoding="utf-8")
    (output / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    for file in output.iterdir():
        file.chmod(0o644)
    output.chmod(0o755)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("usage: casino-deploy-preflight.py OUTPUT_DIRECTORY")
    capture(Path(sys.argv[1]))
    print("Read-only deployment control-flow projection and SHA manifest captured.")
