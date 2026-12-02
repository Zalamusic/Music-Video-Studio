import sys, json
from faster_whisper import WhisperModel
model = WhisperModel(sys.argv[2], device='cpu', compute_type='int8', local_files_only=True)
segments, _ = model.transcribe(sys.argv[1], beam_size=3, condition_on_previous_text=False)
print(json.dumps({'text': ' '.join(s.text.strip() for s in segments)[:12000]}))
