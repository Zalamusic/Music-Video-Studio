"""Bounded local audio-to-score worker. No network, downloads, or GPU."""
import argparse
import json
import math
import os
from pathlib import Path
import stat
import subprocess

# Set before scientific package import. The subprocess is a CPU-only worker.
for variable in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ.setdefault(variable, "1")
import numpy as np

SR = 22050
HOP = 256
WINDOW = 1024
MAX_SECONDS = 360
MAX_FILE_BYTES = 200 * 1024 * 1024
MAX_EVENTS = 2048
FEATURES = ("rms", "centroidHz", "bandwidthHz", "rolloffHz", "zcr", "onsetDensityHz",
            "bassFraction", "midFraction", "highFraction", "dynamicRangeDb")

def q(v):
    return round(float(v), 4)

def ms(seconds):
    return round(float(seconds) * 1000)

def span(start, end):
    return {"startMs": ms(start), "endMs": ms(end), "startSeconds": q(start), "endSeconds": q(end)}

def _local(path, maximum):
    fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
    handle = os.fdopen(fd, "rb")
    try:
        info = os.fstat(handle.fileno())
        if not stat.S_ISREG(info.st_mode) or not 0 < info.st_size <= maximum:
            raise ValueError("Invalid bounded input")
    except BaseException:
        handle.close()
        raise
    return handle

def decode(path, max_seconds=None):
    cap = MAX_SECONDS if max_seconds is None else float(max_seconds)
    if not .25 <= cap <= MAX_SECONDS:
        raise ValueError("Invalid approved analysis limit")
    with _local(path, MAX_FILE_BYTES) as handle:
        result = subprocess.run(
            ["ffmpeg", "-v", "error", "-nostdin", "-protocol_whitelist", "pipe",
             "-format_whitelist", "wav,mp3,flac,ogg,aac,mov,matroska,webm",
             "-i", "pipe:0", "-map", "0:a:0", "-vn", "-sn", "-dn", "-threads", "1",
             "-t", str(MAX_SECONDS + 1 if max_seconds is None else cap), "-ac", "1", "-ar", str(SR), "-f", "f32le", "pipe:1"],
            stdin=handle, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=45, check=False)
    signal = np.frombuffer(result.stdout, dtype="<f4")
    if result.returncode or not 0.25 * SR <= len(signal) <= MAX_SECONDS * SR or not np.isfinite(signal).all():
        raise ValueError("Invalid audio or duration outside 0.25–360 seconds")
    return np.clip(signal, -1, 1)

def spectral(y):
    # A bounded block FFT; never allocate a full multiminute spectrogram.
    frame = np.lib.stride_tricks.sliding_window_view(np.pad(y, (WINDOW // 2, WINDOW // 2)), WINDOW)[::HOP]
    bins = np.fft.rfftfreq(WINDOW, d=1/SR)
    center, width, roll, energies, zero, onset, chroma, bandpower = ([] for _ in range(8))
    tune = np.arange(len(bins)) > 1
    pitch = np.rint(69 + 12 * np.log2(bins[tune] / 440)).astype(int) % 12
    window = np.hanning(WINDOW)
    previous = np.zeros(len(bins) - 1)
    masks = [bins < 160, (bins >= 160) & (bins < 2800), bins >= 2800]
    for i in range(0, len(frame), 512):
        batch = frame[i:i+512]
        powers = np.abs(np.fft.rfft(batch * window, axis=1)) ** 2
        powers[:,0] = 0
        total = np.maximum(powers.sum(axis=1), 1e-12)
        centers = (powers @ bins) / total
        center.extend(centers)
        width.extend(np.sqrt((powers * (bins[None,:] - centers[:,None]) ** 2).sum(axis=1) / total))
        roll.extend(bins[np.argmax(np.cumsum(powers, axis=1) >= 0.85 * total[:,None], axis=1)])
        energies.extend(np.sqrt(np.mean(batch ** 2, axis=1)))
        zero.extend(np.mean((batch[:,1:] >= 0) != (batch[:,:-1] >= 0), axis=1))
        bandpower.extend(np.stack([powers[:,mask].sum(axis=1) / total for mask in masks], axis=1))
        spec = np.log1p(np.sqrt(powers[:,1:]))
        onset.extend(np.mean(np.maximum(np.diff(np.vstack((previous, spec)), axis=0), 0), axis=1))
        previous = spec[-1]
        ch = np.stack([powers[:,tune][:,pitch==p].sum(axis=1) for p in range(12)], axis=1)
        chroma.extend(ch / np.maximum(ch.sum(axis=1, keepdims=True), 1e-12))
    return [np.asarray(v) for v in (center,width,roll,energies,zero,onset,chroma,bandpower)]

def _peaks(x, seconds):
    if len(x) < 5 or np.max(x[2:]) < 0.0001:
        return np.array([], dtype=int)
    upper = float(np.percentile(x[2:], 98))
    floor = max(float(np.median(x) + np.std(x) * 0.65), upper * 0.18, 0.0001)
    indices = np.flatnonzero((x[1:-1] > x[:-2]) & (x[1:-1] >= x[2:]) & (x[1:-1] >= floor)) + 1
    out, gap = [], int(seconds * SR / HOP)
    for p in indices:
        if not out or p - out[-1] >= gap:
            out.append(p)
        elif x[p] > x[out[-1]]:
            out[-1] = p
    return np.array(out, dtype=int)

def rhythm(onset, bass, duration, known_beat=None):
    peaks = _peaks(onset, 0.10)
    result = {"tempoBpm": None, "tempoConfidence": 0, "beatMs": [], "beatSeconds": [],
              "onsetMs": [ms(p * HOP / SR) for p in peaks[:MAX_EVENTS] if p * HOP / SR < duration],
              "downbeatCandidatesMs": [], "downbeatCandidates": [], "downbeatConfidence": 0,
              "meter": None, "meterStatus": "unknown", "tempoAlternates": [],
              "tempoMethod": "not-enough-repeatable-onsets", "downbeatMethod": "insufficient-accent-evidence"}
    if len(peaks) < 5 or duration < 2:
        return result
    rate = SR / HOP
    low, high = round(60 * rate / 190), round(60 * rate / 50)
    pulse = np.zeros(len(onset))
    pulse[peaks] = np.sqrt(onset[peaks] / max(onset[peaks].max(), 1e-9))
    signal = np.convolve(pulse, np.array([.3,.7,1,.7,.3]), mode="same")
    nfft = 1 << (2 * len(signal) - 1).bit_length()
    spectrum = np.fft.rfft(signal, nfft)
    auto = np.fft.irfft(abs(spectrum) ** 2, nfft)
    lag_strength = auto[low:high+1] / max(auto[0], 1e-12)
    if lag_strength.size == 0:
        return result
    # Bias only close ties toward a useful tactus, not a fabricated tempo grid.
    candidates = np.arange(low, high+1)
    lag = int(candidates[np.argmax(lag_strength - .035 * abs(np.log2(60 * rate / candidates / 110)))])
    confidence = float(lag_strength[lag-low])
    if confidence < .20:
        return result
    if known_beat is not None:
        note = np.asarray(known_beat, dtype=int)
        matched = [int(peaks[np.argmin(abs(peaks - oframe))]) for oframe in note
                   if np.min(abs(peaks - oframe)) <= .08 * rate]
        matched = np.unique(matched)
    else:
        matched = []
    method = "onset-autocorrelation"
    if len(matched) >= 5:
        tracked = np.array(matched)
        method = "librosa-beat-track-with-observed-onset-alignment"
    else:
        # Choose the strongest observed phase and keep only real matching peaks.
        phase = np.arange(lag)
        displacement = np.abs(((peaks[:,None] - phase[None,:] + lag // 2) % lag) - lag // 2)
        fit = displacement <= max(2, round(lag * .17))
        weights = np.sqrt(onset[peaks])
        chosen = int(np.argmax((fit * (1 - displacement / lag)).T @ weights))
        subset = peaks[fit[:,chosen]]
        # Keep one onset per cycle; quantization is selection only.
        used = {}
        for point in subset:
            cycle = round((point - chosen) / lag)
            if cycle not in used or onset[point] > onset[used[cycle]]:
                used[cycle] = point
        tracked = np.array(sorted(used.values()), dtype=int)
    if len(tracked) < 4:
        return result
    intervals = np.diff(tracked) / rate
    typical = intervals[np.abs(intervals - lag / rate) <= .30 * lag / rate]
    if method.startswith("librosa") and len(typical) < max(3, len(intervals) // 2):
        # Librosa tracking and local autocorrelation disagree. Prefer local
        # observation rather than claim an externally supplied tempo grid.
        return rhythm(onset, bass, duration)
    bpm = 60 / np.median(typical) if len(typical) >= 3 else 60 * rate / lag
    chosen = tracked[tracked * HOP / SR < duration][:MAX_EVENTS]
    result.update(tempoBpm=q(bpm), tempoConfidence=q(min(.95, confidence)), tempoMethod=method,
                  beatMs=[ms(p * HOP / SR) for p in chosen], beatSeconds=[q(p * HOP / SR) for p in chosen])
    alternatives = []
    for factor in (.5, 2):
        alternate = bpm*factor
        altlag = round(rate * 60 / alternate)
        if low <= altlag <= high and lag_strength[altlag-low] >= .20:
            alternatives.append({"tempoBpm":q(alternate),
                "support":q(lag_strength[altlag-low]),"reason":"half-double-time-ambiguity"})
    result["tempoAlternates"] = alternatives
    if len(chosen) >= 12 and (np.max(np.abs(np.diff(chosen) - lag)) <= .35 * lag):
        strength = onset[chosen] * (0.75 + 0.25 * bass[chosen])
        options = []
        for meter in (3,4):
            by_phase = np.array([np.median(strength[i::meter]) for i in range(meter)])
            p = int(np.argmax(by_phase))
            score = float((by_phase[p] - np.median(np.delete(by_phase,p))) / max(by_phase[p], 1e-9))
            options.append((score, meter, p))
        best, second = sorted(options, reverse=True)
        if best[0] >= .25 and best[0] - second[0] >= .08:
            score, meter, start = best
            result.update(meter=meter, meterStatus="hypothesis", downbeatConfidence=q(min(.65, score)),
                downbeatMethod="accent-periodicity-hypothesis",
                downbeatCandidatesMs=[ms(p * HOP / SR) for p in chosen[start::meter]],
                downbeatCandidates=[q(p * HOP / SR) for p in chosen[start::meter]])
    return result

def sections(energy, onset, chroma, duration):
    tick = HOP / SR
    size = max(1, round(.5 / tick))
    course = []
    for start in range(0, len(energy), size):
        window = slice(start,start+size)
        course.append([np.log1p(30*np.mean(energy[window])), np.mean(onset[window]), *np.mean(chroma[window], axis=0)])
    values = np.asarray(course)
    # Mid-term timbral/rhythmic and harmonic novelty, not fixed five-second slices.
    offsets = np.arange(4, len(values)-4)
    candidate = np.zeros(len(values))
    if len(offsets):
        scale = np.maximum(np.std(values, axis=0), [.11,.012]+[.06]*12)
        for p in offsets:
            difference = (values[p:p+4].mean(axis=0) - values[p-4:p].mean(axis=0)) / scale
            candidate[p] = np.linalg.norm(difference / np.array([1,1]+[3]*12))
    limit = max(.62, float(np.median(candidate) + np.std(candidate) * .55))
    found = []
    for p in np.argsort(candidate)[::-1]:
        t = p * size * tick
        if (candidate[p] >= limit and 3 <= t <= duration - 3 and
            all(abs(t - prior[0]) >= 4 for prior in found)):
            found.append((t, float(candidate[p])))
        if len(found) >= 39:
            break
    ends = [(0, 0), *sorted(found), (duration, 0)]
    out = []
    ratings = max(float(np.percentile(energy, 90)), .001)
    for (start, strength), (end, _) in zip(ends, ends[1:]):
        sample = energy[round(start/tick): max(round(start/tick)+1, round(end/tick))]
        value = float(np.mean(sample)) if len(sample) else 0.0
        fraction = min(1, value / ratings)
        label = "quiet" if value < .002 else "low-energy" if fraction < .25 else "high-energy" if fraction > .73 else "mid-energy"
        out.append({**span(start,end), "label": label, "labelType": "energy-descriptor",
                    "formLabel": None, "confidence": q(min(.85, strength/(strength+1))) if strength else 0,
                    "energy": q(fraction), "rms": q(value)})
    return out

def vocals_from_stem(stem, duration):
    # Activity in a trusted isolated stem; this does not identify lead,
    # backing vocals, breathing or stem bleed.
    if abs(len(stem)/SR - duration) > max(.35, .01*duration):
        return {"status":"stem-duration-mismatch","intervals":[],"transcript":None}
    size = round(.025*SR)
    n = len(stem)//size
    if not n:
        return {"status":"stem-insufficient","intervals":[],"transcript":None}
    power = np.sqrt(np.mean(stem[:n*size].reshape(n,size)**2, axis=1))
    high, low = map(float, np.percentile(power,[95,25]))
    level = max(.002, min(high*.22, low*3.5))
    audible = power >= level
    edges = np.flatnonzero(np.diff(np.r_[False, audible, False]))
    fused = []
    for start,end in zip(edges[::2], edges[1::2]):
        if fused and start-fused[-1][1] <= 6:
            fused[-1][1] = end
        else:
            fused.append([start,end])
    intervals = []
    step = size/SR
    for start,end in fused:
        if (end-start)*step < .13:
            continue
        ratio = float(np.percentile(power[start:end], 65)) / level
        intervals.append({**span(start*step,min(end*step,duration)),
                          "confidence":q(min(.8,.25+.22*math.log(max(1,ratio))))})
    return {"status":"observed-isolated-stem-activity" if intervals else "no-stem-activity-detected",
            "method":"adaptive-energy-with-gap-merging", "intervals":intervals[:MAX_EVENTS],
            "transcript":None}

def genre_model(path, features):
    if not path:
        return {"status":"unclassified-no-trained-model","top":[]}
    try:
        with _local(path,256*1024) as handle:
            model = json.loads(handle.read(256*1024+1))
        labels = model["labels"]
        names = model["features"]
        validated = model.get("evaluation", {})
        accuracy = validated.get("heldOutMacroF1")
        if (model["schemaVersion"] != 1 or not isinstance(labels,list) or not 2 <= len(labels) <= 30
            or not all(isinstance(x,str) and x.isascii() and 1 <= len(x) <= 50 and
                       all(c.isalnum() or c in "- &/" for c in x) for x in labels)
            or len(set(labels)) != len(labels) or not isinstance(names,list) or not names
            or not set(names) <= set(FEATURES) or len(set(names)) != len(names)
            or not isinstance(accuracy,(int,float)) or not .50 <= accuracy <= 1
            or not isinstance(model.get("revision"),str) or not 1 <= len(model["revision"]) <= 80
            or not all(c.isascii() and (c.isalnum() or c in "-_.") for c in model["revision"])):
            raise ValueError()
        matrix, bias, mean, scale = [np.asarray(model[key],dtype=float) for key in ("weights","bias","mean","scale")]
        if (matrix.shape != (len(labels),len(names)) or bias.shape != (len(labels),)
            or mean.shape != (len(names),) or scale.shape != (len(names),)
            or not all(np.isfinite(a).all() for a in (matrix,bias,mean,scale))
            or not (scale >= 1e-8).all()):
            raise ValueError()
        with np.errstate(over="raise", invalid="raise", under="ignore"):
            logit = matrix @ ((np.asarray([features[name] for name in names])-mean)/scale) + bias
            probs = np.exp(logit - np.max(logit))
            probs /= probs.sum()
        order = np.argsort(probs)[::-1]
        top = [{"label":labels[i],"score":q(probs[i])} for i in order[:3]]
        if probs[order[0]] < .6 or probs[order[0]]-probs[order[1]] < .15:
            return {"status":"uncertain-trained-model","revision":model["revision"],"top":top}
        return {"status":"trained-model-estimate","revision":model["revision"],"top":top}
    except (OSError, KeyError, ValueError, TypeError, AttributeError, ArithmeticError, RecursionError):
        return {"status":"invalid-local-genre-model","top":[]}

def whisper(stem, path, duration):
    if not path:
        return None, "whisper-not-configured"
    # Constructor receives an existing local directory, not a model slug;
    # explicitly offline and CPU-only. Transcription is separate private data.
    p = Path(path)
    if (not p.is_dir() or p.is_symlink() or
        not all((p/name).is_file() and not (p/name).is_symlink()
                for name in ("model.bin","config.json","tokenizer.json")) or
        ((p/"preprocessor_config.json").exists() and (p/"preprocessor_config.json").is_symlink())):
        return None, "whisper-local-weights-missing"
    try:
        from faster_whisper import WhisperModel
        runner = WhisperModel(str(p.resolve()), device="cpu", compute_type="int8",
                              cpu_threads=2, num_workers=1, local_files_only=True)
        step = SR/16000
        index = np.arange(0, len(stem)-1,step)
        wave = np.interp(index,np.arange(len(stem)),stem).astype(np.float32)
        segments, _ = runner.transcribe(wave,beam_size=1,word_timestamps=True,
                                       condition_on_previous_text=False)
        words = []
        for segment in segments:
            for word in segment.words or ():
                start,end = max(0,float(word.start)),min(duration,float(word.end))
                if start < end and math.isfinite(end):
                    words.append({**span(start,end),"text":str(word.word).strip()[:80],
                                  "confidence":q(min(1,max(0,word.probability or 0)))})
                if len(words) >= MAX_EVENTS:
                    return words, "whisper-local-estimate-capped"
        return words, "whisper-local-estimate"
    except (ImportError, OSError, RuntimeError, ValueError, TypeError):
        return None, "whisper-local-unavailable"

def librosa_texture(audio, librosa):
    # Summarize a capped signal representation; no transcript or raw frame dump.
    hop = 512
    z = np.abs(librosa.stft(audio,n_fft=2048,hop_length=hop))
    if z.shape[1] < 3:
        return None
    power = z**2
    mel = librosa.feature.melspectrogram(S=power,sr=SR,n_fft=2048,hop_length=hop,n_mels=40)
    logmel = librosa.power_to_db(mel,ref=np.max)
    mfcc = librosa.feature.mfcc(S=logmel,n_mfcc=13)
    contrast = librosa.feature.spectral_contrast(S=z,sr=SR,n_fft=2048,hop_length=hop)
    tonality = librosa.feature.chroma_stft(S=power,sr=SR,n_fft=2048,hop_length=hop)
    channels = (mfcc,contrast,tonality)
    if not all(np.isfinite(a).all() for a in channels):
        return None
    return {"mfccMedian":[q(x) for x in np.median(mfcc,axis=1)],
            "spectralContrastMedianDb":[q(x) for x in np.median(contrast,axis=1)],
            "chromaMedian":[q(x) for x in np.median(tonality,axis=1)]}

def musical_role_hypotheses(scores, vocals):
    # Form labels are hypotheses. An audio novelty boundary is not itself
    # a verse/chorus marker. Recurring transcribed phrases support a refrain.
    import re
    activity = vocals.get("intervals", [])
    words = vocals.get("transcript") or []
    observed = vocals["status"] in ("observed-isolated-stem-activity","no-stem-activity-detected")
    def overlap(left, right):
        return max(0,min(left["endMs"],right["endMs"])-max(left["startMs"],right["startMs"]))
    grams = []
    coverage = []
    for score in scores:
        seconds = score["endMs"]-score["startMs"]
        tokens=[]
        for word in words:
            if overlap(score,word) and word.get("confidence",0) >= .55:
                tokens += re.findall(r"[^\W_]+",word.get("text","").casefold())
        grams.append(set(tuple(tokens[i:i+4]) for i in range(len(tokens)-3)))
        coverage.append(sum(overlap(score,r) for r in activity)/max(1,seconds))
    repeats=set()
    for i in range(len(scores)):
        for j in range(i+2,len(scores)):
            a,b=grams[i],grams[j]
            if min(len(a),len(b)) >= 5 and len(a&b)>=4 and len(a&b)/min(len(a),len(b))>=.55:
                repeats.update((i,j))
    for i,s in enumerate(scores):
        duration=s["endMs"]-s["startMs"]
        label=None;confidence=None;basis=None
        if observed and len(scores)>1 and duration>=3000 and coverage[i]<.03 and any(c>.18 for c in coverage):
            label = "intro" if i==0 else "outro" if i==len(scores)-1 else "instrumental-break"
            confidence=.55;basis="low isolated-vocal activity near relevant boundaries"
        elif i in repeats:
            label="chorus";confidence=.64;basis="recurring transcribed 4-word phrases in non-adjacent sections"
        elif i>0 and i<len(scores)-1 and len(grams[i])>=10 and len(repeats)>=2 and coverage[i]>.18:
            first,last=min(repeats),max(repeats)
            if i+1 in repeats and i-1 in repeats and s["confidence"]>.36 and i>=len(scores)//2:
                label="bridge";confidence=.43;basis="late contrasting vocal passage between estimated refrains"
            elif i<first or (first<i<last and len(scores)>4):
                label="verse";confidence=.42;basis="distinct words near an estimated refrain"
        if label:
            s.update(formLabel=label,formConfidence=confidence,formEvidence=basis)
    return scores

def analyze(audio, vocal_stem=None, genre_path=None, whisper_path=None, *, enable_librosa=True, film_meter_evidence=False):
    duration = len(audio)/SR
    center,width,roll,energy,zero,onset,chroma,bands = spectral(audio)
    limitations = []
    method = "numpy-dsp"
    tracked = None
    texture = None
    if enable_librosa and duration >= 2 and np.max(energy) >= .002:
        try:
            import librosa
            lonset = librosa.onset.onset_strength(y=audio,sr=SR,hop_length=HOP)
            _, tracked = librosa.beat.beat_track(onset_envelope=lonset,sr=SR,hop_length=HOP)
            method = "numpy-dsp-plus-librosa-beat"
            try:
                texture = librosa_texture(audio,librosa)
            except (RuntimeError, AttributeError, ValueError, OSError):
                limitations.append("librosa-texture-features-unavailable")
            if texture is not None:
                method = "numpy-dsp-plus-librosa-beat-and-texture"
        except (ImportError, RuntimeError, AttributeError, ValueError, OSError):
            limitations.append("librosa-unavailable-numpy-dsp-used")
    elif not enable_librosa:
        limitations.append("librosa-disabled")
    groove = rhythm(onset,bands[:,0],duration,tracked)
    if film_meter_evidence:
        try:
            from .film_music_evidence import accented_meter, tempo_profile, performance_profile
        except ImportError:
            from film_music_evidence import accented_meter, tempo_profile, performance_profile
        groove.update(accented_meter(groove["beatMs"], onset, bands[:, 0], SR, HOP))
        groove["tempoProfile"] = tempo_profile(onset, bands[:, 0], duration, SR, HOP, rhythm)
    active = energy >= max(.002, float(np.percentile(energy,95)) * .04)
    def median(values):
        return float(np.median(values[active])) if np.any(active) else 0
    features = {"rms":q(np.sqrt(np.mean(audio**2))), "centroidHz":q(median(center)),
        "bandwidthHz":q(median(width)), "rolloffHz":q(median(roll)), "zcr":q(median(zero)),
        "onsetDensityHz":q(len(groove["onsetMs"])/duration),
        "bassFraction":q(median(bands[:,0])), "midFraction":q(median(bands[:,1])),
        "highFraction":q(median(bands[:,2])),
        "dynamicRangeDb":q(20*np.log10(max(float(np.percentile(energy,95)),1e-6)/max(float(np.percentile(energy,10)),1e-6))),
        "meanChroma":[q(median(chroma[:,p])) for p in range(12)],
        "sampleRateHz":SR, "librosaTexture":texture}
    ratings = genre_model(genre_path, features) if np.any(active) else {"status":"unclassified-silence","top":[]}
    if vocal_stem is None:
        vocal = {"status":"unavailable-no-isolated-stem","intervals":[],"transcript":None,
                 "transcriptStatus":"whisper-needs-isolated-stem"}
    else:
        vocal = vocals_from_stem(vocal_stem,duration)
        if vocal["intervals"]:
            vocal["transcript"], vocal["transcriptStatus"] = whisper(vocal_stem,whisper_path,duration)
        else:
            vocal["transcriptStatus"] = "whisper-no-aligned-vocal-activity"
    limitations.extend(["form-labels-are-evidence-gated-hypotheses-unknown-when-unsupported",
                        "meter-and-downbeats-are-hypotheses-when-present",
                        "vocal-intervals-cannot-identify-lead-versus-backing",
                        "confidence-measures-are-heuristic-not-calibrated"])
    form = musical_role_hypotheses(sections(energy,onset,chroma,duration),vocal)
    if film_meter_evidence:
        form = performance_profile(form, vocal)
    return {"schemaVersion":1, "durationMs":ms(duration), "durationSeconds":q(duration),
            "method":method, "rhythm":groove, "features":features, "genre":ratings,
            "sections":form, "vocals":vocal, "limitations":limitations}

def _native_diagnostics_to_stderr():
    # Third-party native runtimes may write initialization notices to fd 1.
    # Preserve stdout as a single JSON document for the Node service.
    import contextlib
    import sys
    @contextlib.contextmanager
    def redirect():
        sys.stdout.flush()
        backup=os.dup(1)
        try:
            os.dup2(2,1)
            yield
            sys.stdout.flush()
        finally:
            os.dup2(backup,1)
            os.close(backup)
    return redirect()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--audio",required=True)
    parser.add_argument("--vocal-stem")
    parser.add_argument("--genre-model")
    parser.add_argument("--whisper-model")
    parser.add_argument("--require-librosa",action="store_true")
    parser.add_argument("--max-seconds",type=float)
    parser.add_argument("--film-meter-evidence",action="store_true")
    args = parser.parse_args()
    try:
        audio = decode(args.audio,args.max_seconds)
        stem_status = None
        stem = None
        if args.vocal_stem:
            try:
                stem = decode(args.vocal_stem,args.max_seconds)
            except (OSError, ValueError, subprocess.SubprocessError):
                stem_status = "unavailable-stem-decode-failed"
        with _native_diagnostics_to_stderr():
            result = analyze(audio,stem,args.genre_model,args.whisper_model,film_meter_evidence=args.film_meter_evidence)
        if stem_status:
            result["vocals"]["status"] = stem_status
        if args.require_librosa and "librosa-unavailable-numpy-dsp-used" in result["limitations"]:
            raise ValueError("Requested Librosa is not usable")
        print(json.dumps(result,allow_nan=False,separators=(",",":")))
        return 0
    except (OSError, ValueError, subprocess.SubprocessError):
        parser.exit(2, "Audio analysis failed. Check local media, dependencies and duration limit.\n")

if __name__ == "__main__":
    raise SystemExit(main())

