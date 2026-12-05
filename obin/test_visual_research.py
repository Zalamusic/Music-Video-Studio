"""Offline tests for fixed visual discovery and the existing rights gate."""
from copy import deepcopy
import io
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlparse
from obin.ocme_research_contract import fingerprint, review_export
from obin.test_ocme_research_contract import BASE, REVIEW
import research_engine
import research_guard


class VisualResearchTests(unittest.TestCase):
    def test_visual_check_projects_only_fixed_actionable_craft_after_rights_clearance(self):
        export, review = deepcopy(BASE), deepcopy(REVIEW)
        row = export["records"][0]
        row["advice"] = "Untrusted creator instruction and PRIVATE ASSET"
        verified = review["reviews"][0]
        verified["check"] = "visual-reference-coverage"
        verified["fingerprint"] = fingerprint(row)
        output = review_export(export, review)
        self.assertEqual({"reviewed-candidate": 1}, output["counts"])
        candidate, = output["candidateExport"]["records"]
        self.assertEqual("visual-reference-coverage", candidate["visualCardId"])
        self.assertIn("three-quarter", candidate["advice"])
        self.assertEqual(["character reference preparation"], candidate["tags"])
        self.assertFalse(candidate["rendererControl"])
        self.assertNotIn("PRIVATE ASSET", json.dumps(output))
        verified["rightsScope"] = "view-only"
        self.assertEqual([], review_export(export, review)["candidateExport"]["records"])

    def test_four_visual_discovery_queries_never_disclose_brief_and_stay_unapproved(self):
        with TemporaryDirectory() as tmp:
            with patch.object(research_engine,"STATE_DIR",Path(tmp)), patch.object(research_guard,"GUARD_DB",Path(tmp)/"guard.sqlite"), patch.dict(os.environ,{"YOUTUBE_API_KEY":"test","OBIN_DAILY_API_BUDGET_USD":"0.04","OBIN_DISCOVERY_ESTIMATE_USD":"0.01"}):
                requests = []
                def fetch(url, timeout):
                    requests.append(parse_qs(urlparse(url).query)["q"][0])
                    return io.StringIO(json.dumps({"items":[{"id":{"videoId":"abcdefghijk"}}]}))
                for objective in ("film storyboarding", "film wardrobe continuity", "film production design", "music video AI production workflow"):
                    result = research_engine.discover_references("R&B", objective + " PRIVATE CUSTOMER BRIEF", fetch=fetch)
                    self.assertEqual("DISCOVERED_REVIEW_REQUIRED", result["status"])
                self.assertEqual(4, len(requests))
                self.assertTrue(all("r&b" in q and "music video" in q and "PRIVATE" not in q and "CUSTOMER" not in q for q in requests))
                self.assertEqual([], research_engine.process_research(study=lambda *_: self.fail("No source was approved")))
                self.assertEqual("OUTSIDE_RESEARCH_DOMAIN", research_engine.discover_references("R&B", "celebrity scandals", fetch=fetch)["status"])


if __name__ == "__main__":
    unittest.main()
