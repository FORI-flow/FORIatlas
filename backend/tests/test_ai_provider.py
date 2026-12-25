import io,json,os,unittest
from unittest.mock import patch
from urllib.error import HTTPError
import ai_provider as ai

class ProviderTest(unittest.TestCase):
    def setUp(self):
        ai.cache.clear();ai.counts.clear()
        e=patch.dict(os.environ,{"ATLAS_AI_PROVIDER":"cloudflare","ATLAS_MODEL":"@cf/meta/llama-3.1-8b-instruct","CLOUDFLARE_ACCOUNT_ID":"example","CLOUDFLARE_API_TOKEN":"test-only"},clear=True)
        e.start();self.addCleanup(e.stop)
    def test_schema_and_validation(self):
        def respond(req,timeout):
            body=json.loads(req.data)
            self.assertEqual(body["response_format"]["type"],"json_schema")
            self.assertEqual(body["response_format"]["json_schema"]["properties"]["order"]["maxItems"],2)
            return io.BytesIO(json.dumps({"success":True,"result":{"response":{"order":[1,0]}}}).encode())
        with patch.object(ai,"urlopen",side_effect=respond):
            self.assertEqual(ai.rankChannels({"channels":[{},{}]})["order"],[1,0])
    def test_new_chat_completion_schema(self):
        def respond(req,timeout):
            body=json.loads(req.data)
            self.assertEqual(body["response_format"]["json_schema"]["name"],"rankChannels")
            self.assertEqual(body["chat_template_kwargs"],{"enable_thinking":False})
            return io.BytesIO(json.dumps({"choices":[{"message":{"content":"{\"order\":[0,1]}"}}]}).encode())
        with patch.dict(os.environ,{"ATLAS_MODEL":"@cf/google/gemma-4-26b-a4b-it"}),patch.object(ai,"urlopen",side_effect=respond):
            self.assertEqual(ai.rankChannels({"channels":[{},{}]})["order"],[0,1])
    def test_safe_error(self):
        err=HTTPError("https://example.test",403,"test",{},io.BytesIO(b'{"errors":[{"code":123,"message":"secret-test"}]}'))
        with patch.object(ai,"urlopen",side_effect=err),self.assertLogs("uvicorn.error",level="WARNING") as logs:
            with self.assertRaises(ValueError):ai.rankChannels({"channels":[{},{}]})
            self.assertIn("403",logs.output[0]);self.assertNotIn("secret-test",logs.output[0])

    def test_local_fit_and_rejected_categories(self):
        def answer(data):
            return io.BytesIO(json.dumps({"message":{"content":json.dumps(data)}}).encode())
        def respond(req,timeout):
            body=json.loads(req.data)
            self.assertEqual(body["format"]["required"],["channel_0","channel_1","channel_2"])
            return answer({"channel_0":"low","channel_1":"high","channel_2":"high"})
        with patch.dict(os.environ,{"ATLAS_AI_PROVIDER":"ollama","ATLAS_MODEL":"qwen3:1.7b"}):
            with patch.object(ai,"urlopen",side_effect=respond):
                self.assertEqual(ai.rankChannels({"channels":[{},{},{}]})["order"],[1,2,0])
            with patch.object(ai,"urlopen",return_value=answer({"channel_0":"unknown"})):
                with self.assertRaises(ValueError):ai.rankChannels({"channels":[{}]})
