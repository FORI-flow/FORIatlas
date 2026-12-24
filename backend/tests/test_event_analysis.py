import json,pathlib,unittest
from event_analysis import rules,validate
CASES=json.loads((pathlib.Path(__file__).parent/"dima_cases.json").read_text())
class EventAnalysisTests(unittest.TestCase):
    def test_dima_regression(self):
        for case in CASES:
            with self.subTest(case=case["case_id"]):
                result=rules(case["input"])
                self.assertEqual({k:result[k] for k in case["expected"]},case["expected"])
    def test_unknown_deadline(self):
        data=rules("Событие 18.02.2027, регистрация обязательна.")
        self.assertIsNone(data["registration_deadline"])
    def test_reject_invented_date(self):
        case=CASES[-1];out=rules(case["input"]);out["registration_deadline"]="2027-02-17"
        with self.assertRaises(ValueError):validate(out,case["input"])
    def test_conflict_guard(self):
        case=CASES[1];out=rules(case["input"]);out.update(review=False,registration_status="open",registration_deadline="2027-01-26")
        fixed=validate(out,case["input"])
        self.assertTrue(fixed["review"]);self.assertEqual(fixed["registration_status"],"conflict");self.assertIsNone(fixed["registration_deadline"])
