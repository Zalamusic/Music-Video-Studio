"""
OBIN V2 — Cinematic Analysis Engine
CutLoopz Media

Analyzes authorized local reference footage.
Measures visual and audio evidence independently.
Does not control the production renderer.
"""

import os
import json
import argparse
import tempfile
import subprocess
from pathlib import Path

import cv2
import numpy as np
import librosa

from scenedetect import detect, ContentDetector


MAX_DURATION = 900
MAX_FILE_BYTES = 1024 * 1024 * 1024


def validate_video(path):
    path = Path(path).resolve()

    if not path.is_file():
        raise FileNotFoundError("Reference video not found.")

    if path.suffix.lower() not in {
        ".mp4", ".mov", ".mkv", ".webm"
    }:
        raise ValueError("Unsupported video format.")

    if path.stat().st_size > MAX_FILE_BYTES:
        raise ValueError("Reference exceeds file size limit.")

    cap = cv2.VideoCapture(str(path))

    try:
        if not cap.isOpened():
            raise ValueError("Unable to open reference video.")

        fps = float(cap.get(cv2.CAP_PROP_FPS))
        frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))

        if not np.isfinite(fps) or fps <= 0 or frames <= 0:
            raise ValueError("Invalid video metadata.")

        duration = frames / fps

        if duration > MAX_DURATION:
            raise ValueError("Reference exceeds duration limit.")

        return {
            "path": str(path),
            "fps": fps,
            "frames": frames,
            "width": width,
            "height": height,
            "duration": round(duration, 4),
        }

    finally:
        cap.release()


def detect_shots(path, metadata):
    scenes = detect(
        str(path),
        ContentDetector(
            threshold=27.0,
            min_scene_len=3,
        ),
        start_in_scene=True,
    )

    shots = []

    for index, (start, end) in enumerate(scenes):
        start_time = start.get_seconds()
        end_time = end.get_seconds()

        shots.append({
            "shot": index + 1,
            "start_frame": start.get_frames(),
            "end_frame_exclusive": end.get_frames(),
            "start_sec": round(start_time, 4),
            "end_sec": round(end_time, 4),
            "duration_sec": round(
                end_time - start_time, 4
            ),
        })

    if not shots:
        shots.append({
            "shot": 1,
            "start_frame": 0,
            "end_frame_exclusive": metadata["frames"],
            "start_sec": 0.0,
            "end_sec": metadata["duration"],
            "duration_sec": metadata["duration"],
        })

    return shots


def pacing_analysis(shots, duration):
    lengths = np.asarray([
        shot["duration_sec"] for shot in shots
    ], dtype=float)

    sections = []

    for index in range(4):
        start = duration * index / 4
        end = duration * (index + 1) / 4

        cuts = sum(
            start <= shot["start_sec"] < end
            for shot in shots[1:]
        )

        sections.append({
            "section": index + 1,
            "start_sec": round(start, 3),
            "end_sec": round(end, 3),
            "detected_cuts": cuts,
            "cuts_per_minute": round(
                cuts * 60 / max(end - start, 0.001), 2
            ),
        })

    return {
        "shot_count": len(shots),
        "cut_count": max(0, len(shots) - 1),
        "average_shot_sec": round(
            float(np.mean(lengths)), 3
        ),
        "median_shot_sec": round(
            float(np.median(lengths)), 3
        ),
        "shortest_shot_sec": round(
            float(np.min(lengths)), 3
        ),
        "longest_shot_sec": round(
            float(np.max(lengths)), 3
        ),
        "shot_duration_variation": round(
            float(np.std(lengths)), 3
        ),
        "shots_under_one_second": int(
            np.sum(lengths < 1.0)
        ),
        "sections": sections,
    }


def extract_audio(video, output):
    command = [
        "ffmpeg",
        "-nostdin",
        "-hide_banner",
        "-loglevel", "error",
        "-y",
        "-i", str(video),
        "-vn",
        "-ac", "1",
        "-ar", "22050",
        "-c:a", "pcm_s16le",
        str(output),
    ]

    subprocess.run(
        command,
        check=True,
        timeout=180,
        capture_output=True,
    )


def analyze_audio(video):
    with tempfile.TemporaryDirectory() as folder:
        wav = Path(folder) / "reference.wav"

        try:
            extract_audio(video, wav)

        except subprocess.CalledProcessError:
            return {
                "status": "AUDIO_UNAVAILABLE",
                "beat_times": [],
                "onset_times": [],
            }

        y, sr = librosa.load(
            str(wav), sr=22050, mono=True
        )

        if len(y) == 0 or np.max(np.abs(y)) < 0.00001:
            return {
                "status": "SILENT_AUDIO",
                "beat_times": [],
                "onset_times": [],
            }

        hop = 512

        onset_strength = librosa.onset.onset_strength(
            y=y,
            sr=sr,
            hop_length=hop,
        )

        tempo, beats = librosa.beat.beat_track(
            onset_envelope=onset_strength,
            sr=sr,
            hop_length=hop,
        )

        onsets = librosa.onset.onset_detect(
            onset_envelope=onset_strength,
            sr=sr,
            hop_length=hop,
            backtrack=False,
        )

        beat_times = librosa.frames_to_time(
            beats, sr=sr, hop_length=hop
        )

        onset_times = librosa.frames_to_time(
            onsets, sr=sr, hop_length=hop
        )

        return {
            "status": "ANALYZED",
            "estimated_bpm": round(
                float(np.asarray(tempo).reshape(-1)[0]),
                2,
            ),
            "duration_sec": round(len(y) / sr, 3),
            "beat_times": np.round(
                beat_times, 4
            ).tolist(),
            "onset_times": np.round(
                onset_times, 4
            ).tolist(),
            "audio_timing_resolution_sec": round(
                hop / sr, 4
            ),
        }


def nearest_event(timestamp, events):
    if not events:
        return None

    values = np.asarray(events, dtype=float)
    index = int(np.argmin(np.abs(values - timestamp)))

    event = float(values[index])

    return {
        "event_sec": round(event, 4),
        "offset_sec": round(timestamp - event, 4),
        "absolute_offset_sec": round(
            abs(timestamp - event), 4
        ),
    }


def analyze_edit_sync(shots, audio, fps):
    tolerance = max(0.08, 1.0 / fps)

    results = []

    for shot in shots[1:]:
        timestamp = shot["start_sec"]

        beat = nearest_event(
            timestamp, audio.get("beat_times", [])
        )

        onset = nearest_event(
            timestamp, audio.get("onset_times", [])
        )

        beat_aligned = (
            beat["absolute_offset_sec"] <= tolerance
            if beat else None
        )

        onset_aligned = (
            onset["absolute_offset_sec"] <= tolerance
            if onset else None
        )

        results.append({
            "cut_sec": timestamp,
            "nearest_beat": beat,
            "nearest_audio_onset": onset,
            "beat_aligned": beat_aligned,
            "onset_aligned": onset_aligned,
        })

    beat_valid = [
        item for item in results
        if item["beat_aligned"] is not None
    ]

    onset_valid = [
        item for item in results
        if item["onset_aligned"] is not None
    ]

    return {
        "alignment_tolerance_sec": tolerance,
        "beat_alignment_percent": round(
            100 * sum(
                item["beat_aligned"]
                for item in beat_valid
            ) / len(beat_valid), 2
        ) if beat_valid else None,
        "onset_alignment_percent": round(
            100 * sum(
                item["onset_aligned"]
                for item in onset_valid
            ) / len(onset_valid), 2
        ) if onset_valid else None,
        "cuts": results,
        "interpretation_limit": (
            "Temporal alignment does not prove "
            "editorial intent."
        ),
    }


def motion_analysis(path, shots, fps):
    cap = cv2.VideoCapture(str(path))
    results = []

    try:
        for shot in shots:
            start = shot["start_frame"]
            end = shot["end_frame_exclusive"]

            step = max(1, round(fps / 8))
            previous = None

            global_motion = []
            residual_motion = []
            brightness = []
            scale_changes = []
            rotations = []

            for frame_number in range(start, end, step):
                cap.set(
                    cv2.CAP_PROP_POS_FRAMES,
                    frame_number,
                )

                success, frame = cap.read()

                if not success:
                    continue

                height, width = frame.shape[:2]

                resized = cv2.resize(
                    frame,
                    (
                        480,
                        max(1, round(height * 480 / width))
                    ),
                )

                gray = cv2.cvtColor(
                    resized, cv2.COLOR_BGR2GRAY
                )

                brightness.append(float(gray.mean()))

                if previous is not None:
                    points = cv2.goodFeaturesToTrack(
                        previous,
                        maxCorners=250,
                        qualityLevel=0.01,
                        minDistance=8,
                    )

                    if points is not None and len(points) >= 8:
                        tracked, status, _ = (
                            cv2.calcOpticalFlowPyrLK(
                                previous,
                                gray,
                                points,
                                None,
                            )
                        )

                        if tracked is not None and status is not None:
                            valid = status.reshape(-1) == 1

                            old = points.reshape(-1, 2)[valid]
                            new = tracked.reshape(-1, 2)[valid]

                            if len(old) >= 8:
                                matrix, inliers = (
                                    cv2.estimateAffinePartial2D(
                                        old,
                                        new,
                                        method=cv2.RANSAC,
                                    )
                                )

                                if (
                                    matrix is not None
                                    and inliers is not None
                                    and np.mean(inliers) >= 0.5
                                ):
                                    translation = matrix[:, 2]

                                    scale = np.hypot(
                                        matrix[0, 0],
                                        matrix[1, 0],
                                    )

                                    angle = np.degrees(
                                        np.arctan2(
                                            matrix[1, 0],
                                            matrix[0, 0],
                                        )
                                    )

                                    predicted = (
                                        old @ matrix[:, :2].T
                                        + translation
                                    )

                                    residual = np.linalg.norm(
                                        new - predicted,
                                        axis=1,
                                    )

                                    global_motion.append(
                                        float(
                                            np.linalg.norm(
                                                translation
                                            )
                                        )
                                    )

                                    residual_motion.append(
                                        float(np.median(residual))
                                    )

                                    scale_changes.append(
                                        float(scale - 1)
                                    )

                                    rotations.append(float(angle))

                previous = gray

            def median(values):
                return round(
                    float(np.median(values)), 4
                ) if values else None

            results.append({
                "shot": shot["shot"],
                "motion_samples": len(global_motion),
                "global_translation_indicator": median(
                    global_motion
                ),
                "independent_motion_indicator": median(
                    residual_motion
                ),
                "scale_change_indicator": median(
                    scale_changes
                ),
                "rotation_indicator_degrees": median(
                    rotations
                ),
                "average_luminance": round(
                    float(np.mean(brightness)), 2
                ) if brightness else None,
                "measurement_width_px": 480,
                "sample_interval_sec": round(step / fps, 4),
                "status": (
                    "MEASURED"
                    if global_motion
                    else "INSUFFICIENT_MOTION_EVIDENCE"
                ),
            })

    finally:
        cap.release()

    return results


def analyze_video(path):
    metadata = validate_video(path)

    shots = detect_shots(path, metadata)

    pacing = pacing_analysis(
        shots, metadata["duration"]
    )

    audio = analyze_audio(path)

    synchronization = analyze_edit_sync(
        shots, audio, metadata["fps"]
    )

    motion = motion_analysis(
        path, shots, metadata["fps"]
    )

    metadata.pop("path", None)

    return {
        "engine": "OBIN_V2_CINEMATIC_ANALYSIS",
        "status": "MEASUREMENTS_COMPLETE",
        "reference": Path(path).name,
        "video": metadata,
        "shots": shots,
        "pacing": pacing,
        "audio": audio,
        "edit_synchronization": synchronization,
        "motion": motion,
        "limitations": [
            "Detected cuts are algorithmic estimates.",
            "Dissolves and subtle transitions may be missed.",
            "Timing uses the reported video frame rate.",
            "Variable-frame-rate footage requires timestamp normalization.",
            "Global motion may include dominant subject movement.",
            "Scale changes cannot prove optical zoom or dolly movement.",
            "Beat and onset detection are estimates.",
            "Camera angles and artistic meaning require visual interpretation.",
        ],
        "rendererControl": False,
    }


def main():
    parser = argparse.ArgumentParser(
        description="Obin Cinematic Analysis"
    )

    parser.add_argument("--video", required=True)
    parser.add_argument(
        "--output",
        default="obin_cinematic_report.json",
    )

    parser.add_argument(
        "--authorized",
        action="store_true",
        help="Confirm permission to analyze the reference.",
    )

    args = parser.parse_args()

    if not args.authorized:
        parser.error(
            "Authorized reference footage is required."
        )

    result = analyze_video(args.video)

    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)

    temporary = output.with_suffix(
        output.suffix + ".tmp"
    )

    temporary.write_text(
        json.dumps(result, indent=2),
        encoding="utf-8",
    )

    os.replace(temporary, output)

    print(json.dumps({
        "status": result["status"],
        "shots": result["pacing"]["shot_count"],
        "average_shot_sec": result["pacing"]["average_shot_sec"],
        "beat_alignment_percent": result[
            "edit_synchronization"
        ]["beat_alignment_percent"],
        "report": str(output),
    }, indent=2))


if __name__ == "__main__":
    main()
