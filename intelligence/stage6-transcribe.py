"""Local-only Faster Whisper inference for the established vocal-analysis tools."""
import argparse
import json
import math
import os
import subprocess
from pathlib import Path

os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"
os.environ["CUDA_VISIBLE_DEVICES"] = ""
os.environ["UCX_VFS_ENABLE"] = "n"

import numpy as np
from faster_whisper import WhisperModel


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("audio")
    parser.add_argument("model_dir")
    parser.add_argument("--word-timestamps", action="store_true")
    parser.add_argument("--duration-seconds", type=int)
    args = parser.parse_args()
    file = Path(args.audio)
    model_path = Path(args.model_dir)
    if not file.is_absolute() or not file.is_file() or file.is_symlink() or not model_path.is_absolute() or not model_path.is_dir():
        parser.error("A local audio file and local model directory are required")
    model = WhisperModel(str(model_path), device="cpu", compute_type="int8", cpu_threads=2, num_workers=1, local_files_only=True)
    # Feed the established FFmpeg PCM timeline directly. Some newer PyAV wheels
    # removed an argument this Faster Whisper release used in its file loader.
    # Passing one in-memory mono waveform sidesteps that loader and never asks
    # the model to discover an external file.
    max_seconds = 60 if args.word_timestamps else 360
    expected = args.duration_seconds
    if args.word_timestamps and (expected is None or not 10 <= expected <= max_seconds):
        parser.error("Verified word timing requires the exact approved duration")
    fd = os.open(file, os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(fd,"rb") as media:
        decoded = subprocess.run(["ffmpeg","-nostdin","-v","error","-xerror","-protocol_whitelist","pipe",
                                  "-f","wav","-i","pipe:0","-map","0:a:0","-ac","1","-ar","16000",
                                  "-t",str(max_seconds+1),"-f","f32le","pipe:1"],
                                 stdin=media,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
                                 timeout=45,check=True)
    audio = np.frombuffer(decoded.stdout,dtype="<f4")
    if not 1 <= len(audio) <= max_seconds*16000 or not np.isfinite(audio).all() or expected is not None and len(audio)!=expected*16000:
        parser.error("Decoded vocal does not match the approved sample clock")
    segments, _ = model.transcribe(audio, beam_size=3, condition_on_previous_text=False,
                                   word_timestamps=args.word_timestamps, vad_filter=False)
    if not args.word_timestamps:
        print(json.dumps({"text": " ".join(s.text.strip() for s in segments)[:12000]}))
        return
    words = []
    for segment in segments:
        # Guard against apparent repeated text hallucination or near-silence.
        if segment.no_speech_prob > .62 or segment.compression_ratio > 2.4:
            continue
        for word in segment.words or []:
            values = (word.start, word.end, word.probability)
            if all(isinstance(v,(int,float)) and math.isfinite(v) for v in values) and 0 <= word.start < word.end:
                words.append({"start":word.start, "end":word.end,
                              "confidence":round(word.probability, 5), "text":word.word.strip()[:70]})
            if len(words) >= 512:
                print(json.dumps({"schemaVersion":1, "words":words, "capped":True}, allow_nan=False))
                return
    print(json.dumps({"schemaVersion":1, "words":words, "capped":False}, allow_nan=False))


if __name__ == "__main__":
    main()
