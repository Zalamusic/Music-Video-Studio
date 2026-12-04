import io, json, os, unittest
from pathlib import Path
from tempfile import TemporaryDirectory
import research_engine, research_guard
from unittest.mock import patch
from urllib.parse import urlparse, parse_qs
from research_engine import discover
class DiscoveryTests(unittest.TestCase):
    @patch.dict(os.environ, {'YOUTUBE_API_KEY':'test'})
    def test_bounded_genre_discovery(self):
        def fetch(url, timeout):
            q=parse_qs(urlparse(url).query)
            self.assertEqual(q['maxResults'],['5'])
            self.assertIn('r&b',q['q'][0]); self.assertNotIn('politics',q['q'][0])
            return io.StringIO(json.dumps({'items':[{'id':{'videoId':'abcdefghijk'}},{'id':{'videoId':'https://bad'}}]}))
        self.assertEqual(len(discover('R&B politics','camera',99,fetch)),1)
    def test_scope(self):
        with self.assertRaises(ValueError): discover('pop','unrelated')
    @patch.dict(os.environ, {}, clear=True)
    def test_missing_key(self):
        with self.assertRaises(RuntimeError): discover('pop','camera')

    def test_research_queue_requires_scope_budget_and_approval(self):
        with TemporaryDirectory() as tmp:
            with patch.object(research_engine,'STATE_DIR',Path(tmp)), patch.object(research_guard,'GUARD_DB',Path(tmp)/'guard.sqlite'), patch.dict(os.environ,{'YOUTUBE_API_KEY':'fake','OBIN_DAILY_API_BUDGET_USD':'0.02','OBIN_DISCOVERY_ESTIMATE_USD':'0.01'}):
                fetched=[]
                def fetch(url,timeout):
                    fetched.append(url)
                    return io.StringIO(json.dumps({'items':[{'id':{'videoId':'abcdefghijk'},'snippet':{'title':'Camera movement'}}]}))
                def no_study(*_):
                    self.fail('Unapproved references must not reach a study call')
                self.assertEqual(research_engine.discover_references('R&B','politics',fetch=fetch)['status'],'OUTSIDE_RESEARCH_DOMAIN')
                self.assertEqual(research_engine.discover_references('R&B','music video camera movement',fetch=fetch)['status'],'DISCOVERED_REVIEW_REQUIRED')
                self.assertEqual(research_engine.process_research(study=no_study),[])
                research_engine.approve_source('https://youtu.be/abcdefghijk')
                self.assertEqual(research_engine.process_research(study=lambda url,genre,mode:{'study_id':'fixture'})[0]['status'],'STUDY_REVIEW_REQUIRED')
                self.assertEqual(research_engine.discover_references('R&B','music video camera movement',fetch=fetch)['status'],'DISCOVERY_BUDGET_BLOCKED')
                self.assertEqual(len(fetched),1)

if __name__=='__main__': unittest.main()
