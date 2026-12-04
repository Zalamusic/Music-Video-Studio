import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import learning_engine

class KnowledgeTests(unittest.TestCase):
    def test_retrieval_is_reviewed_diverse_and_keeps_provenance(self):
        with TemporaryDirectory() as temp, patch.object(learning_engine,'DB',Path(temp)/'k.sqlite3'):
            with learning_engine.database() as conn:
                conn.execute('CREATE TABLE knowledge_reviews (study_id TEXT PRIMARY KEY, commercial_use INT, evidence_verified INT)')
                techniques=[{'discipline':'camera movement','confidence':.9,'observation':'The lead turns as the frame widens.',
                  'evidence':'The behind the scenes cinematography interview describes a lateral move.',
                  'recommendation':f'Camera movement: vary lateral coverage for action {i}.','tags':['camera','continuity']}
                  for i in range(4)]
                def add(id,src,approved,rights,verified,body):
                    conn.execute('INSERT INTO studies VALUES(?,?,?,?,?,?)',
                        (id,src,'R&B / Hip Hop',json.dumps({'relevant':True,'mode':'text','genre':'pop','techniques':body}),'2026-12-04',approved))
                    conn.execute('INSERT INTO knowledge_reviews VALUES(?,?,?)',(id,rights,verified))
                add('a','https://theasc.com/article/one',1,1,1,techniques)
                add('b','https://film-grab.com/page-two',1,1,1,[{**techniques[0],'recommendation':'Camera movement: hold the eyeline before the reverse cut.'}])
                add('unverified','https://theasc.com/article/three',1,1,0,techniques)
                add('unlicensed','https://theasc.com/article/four',1,0,1,techniques)
                add('unapproved','https://theasc.com/article/five',0,1,1,techniques)
            r=learning_engine.retrieve_knowledge('rnb / hip-hop','camera continuity',production=True)
            self.assertEqual([x['study_id'] for x in r],['a','a','b'])
            self.assertTrue(all(x['evidence_status']=='owner_verified' and x['source'].startswith('https://') for x in r))

if __name__=='__main__':
    unittest.main()
