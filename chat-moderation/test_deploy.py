"""Exercise deployment rollback using a fake Docker CLI, without touching services."""
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

BASH = os.environ.get('BASH_BIN') or shutil.which('bash')
FAKE = r'''#!/usr/bin/env bash
set -eu
state="$FAKE_DOCKER_STATE"
printf '%s\n' "$*" >> "$state/log"
case "$1" in
  info)
    if [ "$FAKE_SCENARIO" = denied ]; then exit 1; fi
    if [ "$FAKE_SCENARIO" = sudo_required ] && [ "${FAKE_SUDO:-0}" != 1 ]; then exit 1; fi;;
  build) exit 0;;
  container)
    name="${@: -1}"
    test -f "$state/$name";;
  network)
    if [ "$2" = connect ]; then
      if [ "$FAKE_SCENARIO" = network_failure ]; then exit 1; fi
      touch "$state/model-network"
    fi;;
  inspect)
    if [[ "$*" == *'.NetworkSettings.Networks'* ]]; then
      if [ -f "$state/model-network" ]; then echo connected; fi
      exit 0
    fi
    if [ "$FAKE_SCENARIO" = already_current ]; then echo "$FAKE_FINGERPRINT"; exit 0; fi
    if [[ "$*" == *'.State.Running'* ]]; then echo false; else echo old-fingerprint; fi;;
  run)
    name=''
    while [ "$#" -gt 0 ]; do
      if [ "$1" = --name ]; then name="$2"; break; fi
      shift
    done
    touch "$state/$name"
    if [ "$FAKE_SCENARIO" = final_failure ] && [ "$name" = seoulisland-laya-prod ]; then exit 1; fi;;
  exec)
    if [ "$2" = -i ]; then cat >/dev/null; exit 0; fi
    if [ "$FAKE_SCENARIO" = candidate_failure ] && [ "$2" = seoulisland-laya-candidate ]; then exit 1; fi;;
  stop) test -f "$state/$2";;
  rm)
    name="${@: -1}"
    rm -f "$state/$name";;
  rename) mv "$state/$2" "$state/$3";;
  start) test -f "$state/$2";;
  logs) exit 0;;
  *) echo "Unexpected Docker command" >&2; exit 2;;
esac
'''


class DeploymentTest(unittest.TestCase):
    def run_scenario(self, scenario):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / 'docker').write_text(FAKE, encoding='utf-8', newline='\n')
            (root / 'docker').chmod(0o755)
            (root / 'sudo').write_text('#!/usr/bin/env bash\nexport FAKE_SUDO=1\nshift\nexec \"$@\"\n', encoding='utf-8', newline='\n')
            (root / 'sudo').chmod(0o755)
            (root / 'seoulisland-laya-prod').touch()
            env = dict(os.environ, FAKE_DOCKER_STATE=str(root).replace('\\','/'), FAKE_SCENARIO=scenario)
            # Bash PATH uses colon separators, including on Windows.
            fake_bin = str(root).replace('\\', '/')
            if os.name == 'nt':
                fake_bin = '/' + fake_bin[0].lower() + fake_bin[2:]
            import hashlib
            source = Path(__file__).parent
            env['FAKE_FINGERPRINT'] = hashlib.sha256(b''.join((source / f).read_bytes() for f in ['Dockerfile','serve.py','adapter/manifest.json','adapter/rl_agent_config.json'])).hexdigest()
            env['PATH'] = fake_bin + ':' + subprocess.check_output([BASH, '-c', 'printf %s "$PATH"'], text=True)
            script = str(Path(__file__).with_name('deploy.sh')).replace('\\','/')
            result = subprocess.run([BASH, script], env=env, capture_output=True, text=True, timeout=60)
            log = (root / 'log').read_text()
            self.assertTrue((root / 'seoulisland-laya-prod').exists(), result.stderr)
            self.assertFalse((root / 'seoulisland-laya-candidate').exists())
            return result.returncode, log

    def test_existing_sudo_access_is_used_when_socket_access_is_denied(self):
        code, log = self.run_scenario('sudo_required')
        self.assertEqual(code, 0)
        self.assertIn('run -d', log)
        self.assertIn('network connect --alias laya backend_default seoulisland-laya-prod', log)

    def test_missing_docker_access_fails_without_touching_service(self):
        code, log = self.run_scenario('denied')
        self.assertNotEqual(code, 0)
        self.assertNotIn('stop ', log)
        self.assertNotIn('run -d', log)

    def test_network_attachment_failure_rolls_back_service(self):
        code, log = self.run_scenario('network_failure')
        self.assertNotEqual(code, 0)
        self.assertIn('rename seoulisland-laya-prod-previous seoulisland-laya-prod', log)

    def test_current_healthy_model_is_not_rebuilt_or_restarted(self):
        code, log = self.run_scenario('already_current')
        self.assertEqual(code, 0)
        self.assertNotIn('build --tag', log)
        self.assertNotIn('stop ', log)

    def test_success_replaces_container_and_keeps_previous(self):
        code, log = self.run_scenario('success')
        self.assertEqual(code, 0)
        self.assertIn('rename seoulisland-laya-prod seoulisland-laya-prod-previous', log)

    def test_failed_candidate_preserves_running_service(self):
        code, log = self.run_scenario('candidate_failure')
        self.assertNotEqual(code, 0)
        self.assertNotIn('stop seoulisland-laya-prod', log)

    def test_failed_final_start_restores_previous_service(self):
        code, log = self.run_scenario('final_failure')
        self.assertNotEqual(code, 0)
        self.assertIn('rename seoulisland-laya-prod-previous seoulisland-laya-prod', log)
        self.assertIn('start seoulisland-laya-prod', log)


if __name__ == '__main__':
    unittest.main()
