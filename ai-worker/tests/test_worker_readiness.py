"""Protocol/state tests with explicit doubles; no GPU or real generation."""
import unittest
from unittest.mock import Mock
import conftest  # noqa
from seoulisland_worker.backend import BackendClient
from seoulisland_worker.config import WorkerConfig
from seoulisland_worker.loop import WorkerLoop

class WorkerReadinessTest(unittest.TestCase):
    def make(self,provider):
        backend=Mock(spec=BackendClient)
        loop=WorkerLoop(WorkerConfig(photo_analysis_enabled=False),backend=backend,provider=provider)
        return backend,loop
    def test_initialization_failure_never_claims_or_reports_ready(self):
        provider=Mock(name='provider');provider.name='hunyuan';provider.load.side_effect=RuntimeError('missing local weights')
        backend,loop=self.make(provider)
        with self.assertRaises(RuntimeError):loop.run(max_polls=0)
        self.assertEqual([c.args[0]['readyModes'] for c in backend.readiness.call_args_list],[[],[]])
        backend.claim.assert_not_called()
    def test_only_initialized_modes_are_reported_and_stop_withdraws_readiness(self):
        provider=Mock();provider.name='hunyuan';provider.vehicle_capabilities={'LEGACY':True,'GAME_DESIGN':True,'REALISTIC_PHOTO':False}
        backend,loop=self.make(provider);self.assertEqual(loop.run(max_polls=0),0)
        states=[c.args[0] for c in backend.readiness.call_args_list]
        self.assertEqual(states[0]['readyModes'],[])
        self.assertEqual(set(states[1]['readyModes']),{'LEGACY','GAME_DESIGN'})
        self.assertEqual(states[1]['protocolVersion'],3);self.assertEqual(states[1]['provider'],'hunyuan')
        self.assertEqual(states[2]['readyModes'],[]);backend.claim.assert_not_called()

if __name__=='__main__':unittest.main()
