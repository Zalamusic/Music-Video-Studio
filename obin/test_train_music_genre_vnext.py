from copy import deepcopy
import hashlib
import json
import tempfile
from pathlib import Path
import unittest

from obin.train_music_genre_vnext import fit
from obin.music_intelligence_vnext import genre_model, musical_role_hypotheses


class GenreAndForm(unittest.TestCase):
    def corpus(self):
        tracks=[]
        for label,center in (("Fixture A",.04),("Fixture B",.4)):
            for split,n in (("train",12),("holdout",6)):
                for i in range(n):
                    token=f"{label}-{split}-{i}"
                    tracks.append({"label":label,"split":split,"group":f'{label[-1]}-{split}-{i%3}',
                                   "approved":True,"trackFingerprint":hashlib.sha256(token.encode()).hexdigest(),
                                   "features":{"rms":center+(i%3)/100}})
        return {"rightsCleared":True,"labels":["Fixture A","Fixture B"],"features":["rms"],"tracks":tracks}

    def test_synthetic_fit_produces_runtime_compatible_weights(self):
        model=fit(self.corpus(),"fixture-only")
        self.assertGreater(model["evaluation"]["heldOutMacroF1"],.9)
        with tempfile.TemporaryDirectory() as d:
            file=Path(d)/"model.json"
            file.write_text(json.dumps(model))
            result=genre_model(file,{"rms":.05})
            self.assertEqual(result["status"],"trained-model-estimate")
            self.assertEqual(result["top"][0]["label"],"Fixture A")

    def test_artist_group_and_track_overlap_refused(self):
        source=self.corpus()
        for key in ("group","trackFingerprint"):
            pair=deepcopy(source)
            pair["tracks"][12][key]=pair["tracks"][0][key]
            with self.assertRaises(ValueError):
                fit(pair,"test")

    def test_evidence_gated_form_keeps_unmeasured_sections_unknown(self):
        parts=[{"startMs":i*4000,"endMs":(i+1)*4000} for i in range(5)]
        missing=musical_role_hypotheses(deepcopy(parts),{"status":"unavailable-no-isolated-stem"})
        self.assertTrue(all("formLabel" not in x for x in missing))
        tokens="still here even after all these long days".split()
        words=[{"startMs":t+j*300,"endMs":t+j*300+175,"confidence":.9,"text":w} for t in (4500,12500) for j,w in enumerate(tokens)]
        vocal={"status":"observed-isolated-stem-activity","intervals":[{"startMs":4100,"endMs":7900},{"startMs":12100,"endMs":15900}],"transcript":words}
        labels=[x.get("formLabel") for x in musical_role_hypotheses(deepcopy(parts),vocal)]
        self.assertEqual(labels,["intro","chorus","instrumental-break","chorus","outro"])

if __name__=="__main__":
    unittest.main()
