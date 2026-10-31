#!/usr/bin/env python3
"""Read deployment scripts without executing them or exposing argument values."""
import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import sys

SCRIPTS = (
    Path("/usr/local/bin/seoulisland-deploy.sh"),
    Path("/usr/local/bin/seoulisland-activate.sh"),
    Path("/usr/local/bin/seoulisland-db-backup.sh"),
    Path("/usr/local/bin/seoulisland-activate-role.sh"),
)
EXPECTED_ROLE_SHA256 = "86ba3db9e66716cf3ffc8cab7498d494275cc28a3b7d8fe7d4bc1d2baf1f94b9"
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


def backup_completion_facts(text):
    joined = text.replace("\\\n", " ")
    guard = re.search(r"^\s*if\s+!\s+(?P<command>[^\n]*\bpg_dump\b[^\n]*?);\s*then\s*\n(?P<body>.*?)^\s*fi\s*\n(?P<after>.*)", joined, re.M | re.S)
    if not guard:
        return False, False
    command, body, after = (guard.group(key) for key in ("command", "body", "after"))
    exits = re.findall(r"^\s*exit\s+(\d+)\s*(?:#.*)?$", body, re.M)
    simple = not re.search(r"^\s*(?:if|elif|else|case|for|while|until|return|exec)\b", body, re.M)
    simple = simple and not re.search(r"\|\||&&|(?<![>&])\|(?![|])", command)
    failure = simple and bool(exits) and all(1 <= int(code) <= 255 for code in exits)
    redirection = re.search(r"(?<![0-9>])>\s*[\"']?\$(?:\{([A-Za-z_][A-Za-z_0-9]*)\}|([A-Za-z_][A-Za-z_0-9]*))", command)
    lines = [line.strip() for line in after.splitlines() if line.strip() and not line.lstrip().startswith("#")]
    if not failure or not redirection or not lines:
        return failure, False
    variable = redirection.group(1) or redirection.group(2)
    try:
        tokens = shlex.split(lines[-1], comments=True)
    except ValueError:
        return failure, False
    printed = tokens[1] if len(tokens) == 2 and tokens[0] == "echo" else None
    if len(tokens) == 3 and tokens[0] == "printf" and tokens[1] in ("%s", "%s\\n"):
        printed = tokens[2]
    unchanged = not re.search(r"^\s*(?:export\s+)?" + re.escape(variable) + r"=", after, re.M)
    straight = not re.search(r"^\s*(?:if|elif|else|case|for|while|until|source|eval)\b", after, re.M)
    return failure, unchanged and straight and printed in ("$" + variable, "${" + variable + "}")


def structural_facts(text):
    joined = text.replace("\\\n", " ")
    dump_failure, dump_path = backup_completion_facts(text)
    runs = re.findall(r"docker\s+run[^\n]*", joined)
    return {
        "errexitAndPipefailObserved": bool(re.search(r"set\s+-[^\n]*e[^\n]*pipefail", text)),
        "tagFromFirstArgumentObserved": bool(re.search(r"TAG=[^\n]*\$\{?1", text)),
        "jarAssignmentUsesTagObserved": bool(re.search(r"JAR=[^\n]*\$(?:TAG|\{TAG\})[^\n]*\.jar", text)),
        "dockerRunMountsTagOrJarObserved": any(re.search(r"(?:-v|--volume)[^\n]*(?:\$(?:JAR|\{JAR\})|\$(?:TAG|\{TAG\})\.jar)", run) for run in runs),
        "dockerRunReferencesOldOrPrevObserved": any(re.search(r"\$(?:OLD|PREV|\{OLD|\{PREV)", run) for run in runs),
        "customPgDumpFormatObserved": bool(re.search(r"pg_dump[^\n]*(?:-Fc|--format[= ](?:custom|c)\b|-F\s+c\b)", joined)),
        "restartOrRestoreLineNumbers": [number for number, line in enumerate(text.splitlines(), 1) if not line.lstrip().startswith("#") and re.search(r"docker\s+(?:start|restart)|pg_restore|seoulisland-db-restore\.sh", line)],
        "negatedPgDumpGuardExitsNonzeroObserved": dump_failure,
        "successfulPrintedPathMatchesDumpRedirectObserved": dump_path,
        "printedVariableAfterDumpObserved": bool(re.search(r"pg_dump[\s\S]*?(?:echo|printf)[^\n]*\$[A-Za-z_{]", text)),
        "unresolved": "These are lexical observations, not a safety verdict. Review branches, omitted lines, indirect commands, and whether the printed backup path names a completed successful dump.",
    }


def restore_runner_ownership(output):
    uid, gid = os.environ.get("SUDO_UID"), os.environ.get("SUDO_GID")
    if os.name != "posix" or uid is None or gid is None:
        return
    for file in output.iterdir():
        os.chown(file, int(uid), int(gid), follow_symlinks=False)
    os.chown(output, int(uid), int(gid), follow_symlinks=False)


def capture(output):
    output.mkdir(parents=True, exist_ok=True)
    try:
        manifest = {"capturedUtc": datetime.datetime.now(datetime.timezone.utc).isoformat(), "scripts": []}
        for script in SCRIPTS:
            data = script.read_bytes()
            manifest["scripts"].append({"path": str(script), "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data), "lines": len(data.splitlines()), "structuralObservations": structural_facts(data.decode("utf-8", errors="replace"))})
            if script.name == "seoulisland-activate-role.sh":
                manifest["scripts"][-1]["matchesExpectedRepositoryRoleSha256"] = hashlib.sha256(data).hexdigest() == EXPECTED_ROLE_SHA256
            (output / (script.name + ".controlflow.txt")).write_text(sanitize(data.decode("utf-8", errors="replace")), encoding="utf-8")
        (output / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
        for file in output.iterdir():
            file.chmod(0o644)
        output.chmod(0o755)
    finally:
        restore_runner_ownership(output)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("usage: casino-deploy-preflight.py OUTPUT_DIRECTORY")
    capture(Path(sys.argv[1]))
    print("Read-only deployment control-flow projection and SHA manifest captured.")
