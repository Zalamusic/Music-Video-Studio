import json, sys
import numpy as np
import librosa

y, sr = librosa.load(sys.argv[1], sr=22050, mono=True, duration=360)
if not len(y) or not np.isfinite(y).all():
    raise ValueError('Invalid audio')
onset = librosa.onset.onset_strength(y=y, sr=sr)
tempo, beats = librosa.beat.beat_track(onset_envelope=onset, sr=sr)
rms = librosa.feature.rms(y=y)[0]
times = librosa.frames_to_time(np.arange(len(rms)), sr=sr)
segments = []
for start in range(0, int(np.ceil(len(y)/sr)), 5):
    values = rms[(times >= start) & (times < start+5)]
    if len(values):
        segments.append({'startSeconds':start,'rms':float(np.mean(values))})
print(json.dumps({'tempoBpm':float(np.asarray(tempo).reshape(-1)[0]),'beatSeconds':librosa.frames_to_time(beats,sr=sr).tolist(),'energySegments':segments,'source':'librosa'},allow_nan=False))
