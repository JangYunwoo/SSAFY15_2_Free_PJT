"""No model/GPU: contract tests for startup readiness and independent seat lane."""
import unittest
from unittest.mock import patch
from test_relay import make
import relay


class SeatReadinessTest(unittest.TestCase):
    def test_cold_busy_gpu_never_loads_or_advertises_model(self):
        r=make(NPC_RELAY_SEAT_ONLY="true")
        with patch.object(relay,"gpu_busy",return_value=True), patch.object(relay,"get_json") as get, \
                patch.object(relay,"post",return_value=(204,None)) as post:
            self.assertEqual(r.kinds("seat"),[])
            get.assert_not_called()
            self.assertEqual(post.call_count,1)
            self.assertEqual(post.call_args.args[0],r.base+"/seat-readiness")
            self.assertFalse(post.call_args.args[1]["ready"])

    def test_gpu_becoming_busy_during_warmup_prevents_ready_advertisement(self):
        r=make(NPC_RELAY_SEAT_ONLY="true")
        with patch.object(relay,"gpu_busy",side_effect=[False,False,True]), \
                patch.object(relay,"get_json",side_effect=[{"models":[]},{"models":[{"name":"qwen3:8b"}]},{"models":[{"name":"qwen3:8b"}]}]), \
                patch.object(relay,"post",side_effect=[(204,None),(200,{}),(204,None)]) as post:
            self.assertEqual(r.kinds("seat"),[])
            self.assertFalse(any(c.args[1].get("ready") is True for c in post.call_args_list))

    def test_cold_installed_model_withdraws_then_warms_then_advertises(self):
        r = make(NPC_RELAY_SEAT_ONLY="true")
        with patch.object(relay, "get_json", side_effect=[
            {"models": []}, {"models": [{"name":"qwen3:8b"}]}, {"models": [{"model":"qwen3:8b"}]},
        ]), patch.object(relay, "post", side_effect=[(204,None),(200,{}),(204,None)]) as post:
            self.assertEqual(r.kinds("seat"), ["seat"])
            calls = post.call_args_list
            self.assertEqual(calls[0].args[1], {"protocolVersion":1,"model":"qwen3:8b","ready":False})
            self.assertEqual(calls[1].args[0], r.ollama + "/api/chat")
            self.assertEqual(calls[1].args[1], {"model":"qwen3:8b","messages":[],"stream":False,"think":False,"keep_alive":"5m"})
            self.assertEqual(calls[1].args[3],30)
            self.assertTrue(calls[2].args[1]["ready"])

    def test_missing_model_never_pulls_or_advertises_ready(self):
        r = make(NPC_RELAY_SEAT_ONLY="true")
        with patch.object(relay,"get_json",return_value={"models":[]}), \
                patch.object(relay,"post",return_value=(204,None)) as post:
            self.assertEqual(r.kinds("seat"),[])
            self.assertEqual(post.call_count,1)
            self.assertFalse(post.call_args.args[1]["ready"])

    def test_failed_warm_or_unconfirmed_initialization_does_not_accept(self):
        for failure in ((500,{}),(200,{"error":"failed"}),TimeoutError()):
            with self.subTest(failure=type(failure).__name__):
                r=make(NPC_RELAY_SEAT_ONLY="true")
                with patch.object(relay,"get_json",side_effect=[{"models":[]},{"models":[{"name":"qwen3:8b"}]}]), \
                        patch.object(relay,"post",side_effect=[(204,None),failure,(204,None)]) as post:
                    self.assertEqual(r.kinds("seat"),[])
                    self.assertFalse(any(c.args[1].get("ready") is True for c in post.call_args_list))

    def test_every_claim_rechecks_memory_and_backend_must_acknowledge(self):
        r=make(NPC_RELAY_SEAT_ONLY="true")
        with patch.object(relay,"get_json",return_value={"models":[{"name":"qwen3:8b"}]}) as get, \
                patch.object(relay,"post",side_effect=[(204,None),(404,None)]):
            self.assertEqual(r.kinds("seat"),["seat"])
            self.assertEqual(r.kinds("seat"),[])
            self.assertEqual(get.call_count,2)

    def test_malformed_ps_is_not_ready(self):
        r=make(NPC_RELAY_SEAT_ONLY="true")
        with patch.object(relay,"get_json",return_value={"models":None}), patch.object(relay,"post",return_value=(204,None)):
            self.assertEqual(r.kinds("seat"),[])
