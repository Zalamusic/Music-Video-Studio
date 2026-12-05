import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import wave

import numpy as np
from obin.music_intelligence_vnext import SR, analyze, decode, genre_model


def fixture(seconds=16):
    audio = np.zeros(seconds*SR,dtype=np.float32)
    duration = int(.025 * SR)
    t = np.arange(duration) / SR
    impact = np.sin(2*np.pi*400*t) * np.exp(-200*t)
    for count, start in enumerate(np.arange(.25,seconds,.5)):
        n = round(start*SR)
        audio[n:n+duration] += impact * (.9 if count%4==0 else .34)
    # A mid-song sustained tone change, independent of beat generation.
    t = np.arange(len(audio)) / SR
    audio += np.where(t<8, .012*np.sin(2*np.pi*220*t), .10*np.sin(2*np.pi*330*t))
    stem = np.where((t>=2)&(t<4), .12*np.sin(2*np.pi*180*t), 0).astype(np.float32)
    stem += np.where((t>=10)&(t<11), .14*np.sin(2*np.pi*200*t), 0).astype(np.float32)
    return audio, stem

def wav(file, y):
    with wave.open(str(file),"wb") as w:
        w.setparams((1,2,SR,len(y),"NONE","not compressed"))
        w.writeframes((np.clip(y,-1,1)*32767).astype("<i2").tobytes())


class MusicTest(unittest.TestCase):
    def test_tempo_sections_and_stem(self):
        a, s = fixture()
        score = analyze(a,s,enable_librosa=False)
        self.assertAlmostEqual(120,score["rhythm"]["tempoBpm"],delta=5)
        beats = score["rhythm"]["beatMs"]
        self.assertGreaterEqual(len(beats),28)
        self.assertTrue(all(min(abs(b-x) for x in range(250,16000,500))<50 for b in beats))
        self.assertTrue(any(6500<x["startMs"]<9500 for x in score["sections"]))
        self.assertTrue(all(x["formLabel"] is None for x in score["sections"]))
        self.assertEqual("unclassified-no-trained-model",score["genre"]["status"])
        self.assertEqual("observed-isolated-stem-activity",score["vocals"]["status"])
        self.assertEqual(2,len(score["vocals"]["intervals"]))
        self.assertAlmostEqual(2000,score["vocals"]["intervals"][0]["startMs"],delta=40)
        self.assertAlmostEqual(11000,score["vocals"]["intervals"][1]["endMs"],delta=40)
        self.assertEqual("whisper-not-configured",score["vocals"]["transcriptStatus"])

    def test_silence_unsupported_and_stem_alignment_fail_closed(self):
        a = np.zeros(4*SR,dtype=np.float32)
        score = analyze(a,a[:SR],enable_librosa=False)
        self.assertIsNone(score["rhythm"]["tempoBpm"])
        self.assertIsNone(score["rhythm"]["meter"])
        self.assertFalse(score["rhythm"]["downbeatCandidatesMs"])
        self.assertEqual("unclassified-silence",score["genre"]["status"])
        self.assertEqual("stem-duration-mismatch",score["vocals"]["status"])
        self.assertEqual([],score["vocals"]["intervals"])

    def test_bounded_real_cli(self):
        with tempfile.TemporaryDirectory() as d:
            a,s = fixture()
            mix,stem = Path(d)/"real.wav",Path(d)/"stem.wav"
            wav(mix,a)
            wav(stem,s)
            result = subprocess.run([sys.executable,"-B","-m","obin.music_intelligence_vnext",
                "--audio",str(mix),"--vocal-stem",str(stem),"--whisper-model","missing-local-folder"],
                text=True,capture_output=True,check=True)
            score = json.loads(result.stdout)
            self.assertEqual(16000,score["durationMs"])
            self.assertEqual("whisper-local-weights-missing",score["vocals"]["transcriptStatus"])
            self.assertEqual("observed-isolated-stem-activity",score["vocals"]["status"])
            alias = Path(d)/"alias.wav"
            alias.symlink_to(mix)
            with self.assertRaises(OSError):
                decode(alias)
            playlist = Path(d)/"playlist.m3u"
            playlist.write_text("#EXTM3U\nhttps://example.invalid/private.wav\n")
            with self.assertRaises(ValueError):
                decode(playlist)

    def test_local_tempo_change_bracket_and_independent_stem_regional_modes(self):
        duration = 40
        t = np.arange(duration*SR) / SR
        audio = np.where(t<20, .02*np.sin(2*np.pi*220*t), .09*np.sin(2*np.pi*330*t)).astype(np.float32)
        beat_t = np.arange(round(.045*SR)) / SR
        impact = np.sin(2*np.pi*400*beat_t)*np.exp(-180*beat_t)
        for index, start in enumerate([*np.arange(.25,20,.6),*np.arange(20.1,39.99,.45)]):
            at = round(start*SR)
            audio[at:at+len(impact)] += impact*(.7 if index%3==0 else .25)
        stem = np.where((t>=2)&(t<15),.12*np.sin(2*np.pi*150*t),0).astype(np.float32)
        with tempfile.TemporaryDirectory() as d:
            mix,stem_file = Path(d)/"changed.wav",Path(d)/"isolated.wav"
            wav(mix,audio)
            wav(stem_file,stem)
            report=analyze(decode(mix),decode(stem_file),enable_librosa=False,film_meter_evidence=True)
        profile=report["rhythm"]["tempoProfile"]
        self.assertEqual("supported-tempo-change-hypotheses",profile["status"],profile)
        self.assertEqual(1,len(profile["changes"]))
        change=profile["changes"][0]
        self.assertAlmostEqual(100,change["fromBpm"],delta=3)
        self.assertAlmostEqual(133.3333,change["toBpm"],delta=3)
        self.assertLessEqual(change["earliestMs"],20000)
        self.assertGreaterEqual(change["latestMs"],20000)
        self.assertTrue(any(x["performanceMode"]=="isolated-stem-active" for x in report["sections"]))
        self.assertTrue(any(x["performanceMode"]=="instrumental-candidate" for x in report["sections"]))
        unknown=analyze(audio,enable_librosa=False,film_meter_evidence=True)
        self.assertTrue(all(x["performanceMode"]!="instrumental-candidate" for x in unknown["sections"]))
        self.assertTrue(all(x["isolatedStemCoverage"] is None for x in unknown["sections"]))

    def test_classifier_schema_and_uncertainty_without_a_claim_of_training(self):
        with tempfile.TemporaryDirectory() as d:
            model = Path(d)/"schema-test-only.json"
            sample = {"schemaVersion":1,"labels":["fixtureA","fixtureB"],"features":["rms"],
                "revision":"fixture-only","evaluation":{"heldOutMacroF1":.8},
                "weights":[[0],[0]],"bias":[2,0],"mean":[0],"scale":[1]}
            model.write_text(json.dumps(sample))
            self.assertEqual("trained-model-estimate",genre_model(model,{"rms":.1})["status"])
            sample["bias"]=[0,0]
            model.write_text(json.dumps(sample))
            self.assertEqual("uncertain-trained-model",genre_model(model,{"rms":.1})["status"])
            sample["evaluation"]["heldOutMacroF1"]=.2
            model.write_text(json.dumps(sample))
            self.assertEqual("invalid-local-genre-model",genre_model(model,{"rms":.1})["status"])

if __name__ == "__main__":
    unittest.main()

