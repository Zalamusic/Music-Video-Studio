import json, sys, os
import torch
import librosa
from transformers import AutoFeatureExtractor, AutoModelForAudioClassification
model_path = os.environ['CUTLOOPZ_GENRE_MODEL_PATH']
extractor = AutoFeatureExtractor.from_pretrained(model_path, local_files_only=True)
model = AutoModelForAudioClassification.from_pretrained(model_path, local_files_only=True).eval()
sr = extractor.sampling_rate
y, _ = librosa.load(sys.argv[1], sr=sr, mono=True, duration=360)
if len(y) < sr: raise ValueError('Audio too short')
window = sr * 10
starts = sorted(set([0, max(0,(len(y)-window)//2), max(0,len(y)-window)]))
with torch.inference_mode():
    scores = torch.stack([model(**extractor(y[s:s+window], sampling_rate=sr, return_tensors='pt')).logits[0].softmax(-1) for s in starts]).mean(0)
    values, indices = scores.topk(min(3,len(scores)))
print(json.dumps([{'label':str(model.config.id2label[int(i)]),'score':float(v)} for v,i in zip(values,indices)],allow_nan=False))
