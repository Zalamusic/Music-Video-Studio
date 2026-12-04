import io, json, os, unittest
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
if __name__=='__main__': unittest.main()
