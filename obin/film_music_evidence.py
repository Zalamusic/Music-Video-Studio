"""Independent split-window accent checks for Film School, never a downbeat grid."""
import numpy as np


def accented_meter(beat_ms, onset, bass, sample_rate, hop):
    """Return competing metrical hypotheses and abstain on unstable accent evidence."""
    result = {"meter": None, "meterStatus": "unknown", "downbeatConfidence": 0,
              "downbeatMethod": "insufficient-accent-evidence", "downbeatCandidatesMs": [],
              "downbeatCandidates": [], "meterAlternatives": []}
    beats = np.asarray(beat_ms, dtype=int)
    if len(beats) < 12:
        return result
    interval = np.diff(beats)
    median = np.median(interval)
    if median <= 0 or np.max(np.abs(interval / median - 1)) > .325:
        result["downbeatMethod"] = "irregular-beat-grid-abstention"
        return result

    frames = np.clip(np.rint(beats * sample_rate / (1000 * hop)).astype(int), 0, len(onset) - 1)

    def accent(frame):
        window = slice(max(0, frame - 1), min(len(onset), frame + 2))
        return float(np.max(onset[window] * (.85 + .15 * bass[window])))

    strength = np.array([accent(frame) for frame in frames])
    if np.max(strength) < 1e-6:
        return result
    hypotheses = []
    for meter in (2, 3, 4, 5, 6, 7):
        n = len(beats) // meter
        if n < 4:
            continue
        # Four complete bars at minimum; each chronological half must independently
        # recover the same strong phase. Remove local gain so a loud chorus cannot
        # determine metrical interpretation for the rest of the track.
        bars = strength[:n * meter].reshape(n, meter)
        bars = bars / np.maximum(np.max(bars, axis=1, keepdims=True), 1e-6)
        overall = np.median(bars, axis=0)
        left = np.median(bars[:n // 2], axis=0)
        right = np.median(bars[n // 2:], axis=0)
        phase = int(np.argmax(overall))
        contrasts = [float(v[phase] - np.max(np.delete(v, phase))) for v in (overall, left, right)]
        consistency = float((np.argmax(bars, axis=1) == phase).mean())
        support = max(0., min(contrasts)) * consistency
        # Require positive separation of the strongest phase, not just a periodic
        # alternating pattern. This suppresses multiplying a shorter true cycle.
        if support >= .075:
            hypotheses.append((support, meter, phase, n, consistency))
    hypotheses.sort(reverse=True)
    result["meterAlternatives"] = [
        {"beatsPerAccentCycle": meter, "phase": phase, "barsCompared": n,
         "support": round(support, 4), "phaseConsistency": round(consistency, 4)}
        for support, meter, phase, n, consistency in hypotheses[:3]]
    if not hypotheses:
        return result
    score, meter, phase, _, consistency = hypotheses[0]
    rival = hypotheses[1][0] if len(hypotheses) > 1 else 0
    if score < .18 or score - rival < .08 or consistency < .70:
        result["downbeatMethod"] = "ambiguous-accent-cycle-abstention"
        return result
    candidates = beats[phase::meter].tolist()
    return {**result, "meter": meter, "meterStatus": "hypothesis",
            "downbeatConfidence": round(min(.75, score), 4),
            "downbeatMethod": "split-window-accent-hypothesis",
            "downbeatCandidatesMs": candidates,
            "downbeatCandidates": [round(t / 1000, 4) for t in candidates]}


def tempo_profile(onset, bass, duration, sample_rate, hop, rhythm_detector):
    """Bounded local tactus evidence when one global BPM may hide a tempo change."""
    result = {"status": "insufficient-repeatable-local-beats", "windows": [], "changes": []}
    rate = sample_rate / hop
    size = round(9 * rate)
    stride = round(3 * rate)
    if duration < 12 or len(onset) < size:
        return result
    usable = []
    for start in range(0, len(onset) - size + 1, stride):
        start_ms, end_ms = round(1000 * start / rate), min(round(duration*1000), round(1000 * (start + size) / rate))
        evidence = rhythm_detector(onset[start:start+size], bass[start:start+size], (end_ms-start_ms)/1000)
        bpm = evidence["tempoBpm"]
        beats = np.asarray(evidence["beatMs"], dtype=float)
        expected = 60000 / bpm if bpm else 0
        intervals = np.diff(beats)
        consistency = float(np.mean(np.abs(intervals-expected) <= expected*.16)) if intervals.size else 0
        confidence = min(.88, evidence["tempoConfidence"]*consistency)
        if not bpm or len(beats) < 7 or consistency < .78 or confidence < .34 or beats[-1]-beats[0]<4100:
            usable.append(None)
            continue
        usable.append({"startMs": start_ms, "endMs": end_ms, "tempoBpm": bpm,
                       "confidence": round(confidence, 4), "observedBeats": len(beats),
                       "beatMs": [int(b)+start_ms for b in beats]})
    if not any(usable):
        return result
    result["status"] = "local-tempo-estimates"
    result["windows"] = [x for x in usable if x]
    groups = []
    for i, row in enumerate(usable):
        if row is None:
            continue
        if not groups or i != groups[-1][-1][0] + 1 or abs(row["tempoBpm"]/groups[-1][-1][1]["tempoBpm"] - 1) > .065:
            groups.append([])
        groups[-1].append((i, row))
    groups = [g for g in groups if len(g) >= 2]
    ambiguous = False
    for left, right in zip(groups, groups[1:]):
        before = float(np.median([v["tempoBpm"] for _, v in left]))
        after = float(np.median([v["tempoBpm"] for _, v in right]))
        if abs(after/before - 1) < .12:
            continue
        ratio = max(before, after)/min(before, after)
        if abs(ratio - 2) <= .12 or abs(ratio - 1.5) <= .055:
            ambiguous = True
            continue
        if right[0][0] - left[-1][0] > 4:
            continue  # A long silent/unstable gap does not locate a change.
        prior, following = left[-1][1], right[0][1]
        low = (prior["startMs"]+prior["endMs"])//2
        high = (following["startMs"]+following["endMs"])//2
        combined = min(.78, np.median([v["confidence"] for _,v in left]), np.median([v["confidence"] for _,v in right]))
        if combined < .53 or high-low > 12001:
            continue
        result["changes"].append({"earliestMs":low,"latestMs":high,
                                  "fromBpm":round(before,4),"toBpm":round(after,4),
                                  "confidence":round(float(combined),4)})
    if result["changes"]:
        result["status"] = "supported-tempo-change-hypotheses"
    elif ambiguous:
        result["status"] = "metrical-level-ambiguity"
    return result


def performance_profile(regions, vocals):
    """Separate audible instrumental candidates from globally silent or unlabeled mixes."""
    status = vocals.get("status")
    measured = status in ("observed-isolated-stem-activity", "no-stem-activity-detected")
    activity = vocals.get("intervals", []) if measured else []
    for region in regions:
        begin, end = region["startMs"], region["endMs"]
        duration = end-begin
        observed = sum(max(0, min(end, v["endMs"])-max(begin, v["startMs"])) for v in activity)
        coverage = observed/max(1, duration)
        # No vocal model ever sees a mixed soundtrack in this path.
        if duration >= 1500 and measured and coverage >= .24:
            region.update(performanceMode="isolated-stem-active",
                          performanceConfidence=round(min(.75, .42 + coverage*.45), 4))
        elif duration >= 2500 and measured and bool(activity) and coverage <= .025 and region["rms"] >= .005:
            region.update(performanceMode="instrumental-candidate", performanceConfidence=.58)
        elif region["label"] == "quiet":
            region.update(performanceMode="quiet-mix", performanceConfidence=.65)
        else:
            region.update(performanceMode="unknown", performanceConfidence=None)
        region["isolatedStemCoverage"] = round(coverage, 4) if measured else None
    return regions
