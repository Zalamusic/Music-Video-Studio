"""Offline review gate for existing OBIN_V2 exports. No fetches, DB, or model calls.

First run python -m obin.ocme_research_contract EXPORT.json . Review exact
records in a private operator environment. To project cleared candidates,
rerun with --operator-reviews LOCAL.json --candidates-only and pass the output
for inspection. Node's scripts/ocme-manage.mjs import-research takes the original
export and the private operator manifest together. Never feed the legacy export or
the complete review packet to a prompt. A review manifest is trusted local
operator input, never accepted from a source, HTTP input, or model output.
"""
import argparse
from collections import Counter
from datetime import date, datetime, timezone
import hashlib
import json
import os
import re
import stat
from urllib.parse import urlsplit

MAX_BYTES = 4 * 1024 * 1024
MAX_RECORDS = 5000
TOKEN = re.compile(r"[A-Za-z0-9_-]{4,96}\Z")
DIGEST = re.compile(r"[a-f0-9]{64}\Z")
UTC_DATE = re.compile(r"\d{4}-\d{2}-\d{2}\Z")
HOST = re.compile(r"[a-z0-9][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*)+\Z")
TIMECODE = re.compile(r"(?:\d{1,3}:)?[0-5]?\d:[0-5]\d(?:\.\d{1,3})?\Z")
CHECKS = {
    "action-match": ("film editing", "Check that the next shot continues the same action phase and preserves movement direction."),
    "camera-intent": ("camera movement", "Check that the camera move follows the intended subject and does not hide the key action."),
    "light-motivated": ("lighting", "Check that key-light direction remains consistent with the established practical sources across angles."),
    "color-match": ("color grading", "Compare skin tone and neutral references across cuts without erasing the approved lighting mood."),
    "independent-extras": ("human interaction", "Check that visible background characters have separate goals and do not repeat identical gestures in sync."),
    "contact-weight": ("choreography", "Check foot contact, weight transfer and the landing pose before accepting the movement."),
    "continuity": ("scene continuity", "Compare identity anchors, position, wardrobe and prop state on both sides of each cut."),
    "vocal-alignment": ("musical synchronization", "Check visible artist mouth movements against the matching vocal phrase while protecting background performances."),
    "story-payoff": ("visual storytelling", "Check whether the final shot resolves or deliberately carries forward the approved scene objective."),
}

# A fixed id and check text per technique. Their presence counts as researched,
# never positive evidence for a generator, an instruction, or permission to reuse.
VISUAL_CHECKS = {
    "visual-identity-anchors": ("character reference preparation", "Compare approved close and full-body views of the same actor. Keep absent traits unknown."),
    "visual-reference-coverage": ("character reference preparation", "Compare separate, approved front, profile, rear and three-quarter views without treating a mock-up as identity evidence."),
    "visual-wardrobe-boundary": ("wardrobe continuity", "Track costume, accessories and footwear across angle changes. Confirm each deliberate outfit change at its boundary."),
    "visual-fabric-contact": ("wardrobe continuity", "Compare material movement, seam continuity and contact for the approved garment across shots."),
    "visual-bookend-frames": ("storyboarding", "Review opening and closing frames against the planned action and prior shot state."),
    "visual-world-anchor": ("production design", "Use a stable floor plan and known practical light sources to compare camera angles."),
    "visual-portal-handoff": ("scene continuity", "Review stair and doorway handoffs for position, direction and action carry."),
    "visual-ensemble-intent": ("performance direction", "Compare independent activities, spacing and response beats for approved background performers."),
    "visual-rhythm-performance": ("musical synchronization", "Match a visible artist's performance to verified score and vocal cues."),
    "visual-comparable-route": ("AI production workflow", "Compare documented generator versions on matched shots. Keep public demonstrations separate from production-validated outcomes."),
}


def _pairs(items):
    result = {}
    for key, value in items:
        if key in result:
            raise ValueError("Duplicate JSON member")
        result[key] = value
    return result

def _constant(_value):
    raise ValueError("Nonfinite JSON number")

def read_local(path):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as handle:
        detail = os.fstat(handle.fileno())
        if not stat.S_ISREG(detail.st_mode) or detail.st_size > MAX_BYTES:
            raise ValueError("Expected a bounded regular file")
        data = handle.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise ValueError("Input exceeded limit")
    return json.loads(data.decode("utf-8"), object_pairs_hook=_pairs, parse_constant=_constant)

def _matches(pattern, value):
    return isinstance(value, str) and pattern.fullmatch(value) is not None

def _day(value):
    if not _matches(UTC_DATE, value):
        return False
    try:
        return date.fromisoformat(value) <= datetime.now(timezone.utc).date()
    except ValueError:
        return False

def _source(value):
    # Only normal HTTPS citation URLs, with no fragment, parameters for tracking
    # or sensitive tokens, local paths, private credentials, or path escapes.
    if isinstance(value, str) and re.fullmatch(
        r"https://www\.youtube\.com/watch\?v=[A-Za-z0-9_-]{11}", value
    ):
        return True  # Exact citation form emitted by research_guard.normalize_source.
    if (not isinstance(value, str) or len(value) > 320 or
        not re.fullmatch(r"https://[a-z0-9.-]+(?:/[A-Za-z0-9._~/-]*)?", value)):
        return False
    url = urlsplit(value)
    host = url.hostname or ""
    return (bool(HOST.fullmatch(host)) and host.split(".")[-1].isalpha()
            and not host.endswith((".localhost", ".local", ".internal", ".test", ".invalid", ".onion"))
            and not any(part in {".", ".."} for part in url.path.split("/"))
            and "//" not in url.path)

def _stamp(value):
    return _matches(TIMECODE, value) or value == ""

def fingerprint(record):
    # Bind the entire source row, including unapproved metadata, to the review.
    payload = json.dumps(record, sort_keys=True, separators=(",", ":"), ensure_ascii=True, allow_nan=False)
    return hashlib.sha256(payload.encode("ascii")).hexdigest()

def _registry(manifest):
    if not isinstance(manifest, dict) or manifest.get("version") != 1 or not isinstance(manifest.get("reviews"), list):
        raise ValueError("Invalid private operator manifest")
    if len(manifest["reviews"]) > MAX_RECORDS:
        raise ValueError("Too many private operator reviews")
    reviews = {}
    for item in manifest["reviews"]:
        if not isinstance(item, dict) or not _matches(DIGEST, item.get("fingerprint")):
            raise ValueError("Invalid review fingerprint")
        key = item["fingerprint"]
        if key in reviews:
            raise ValueError("Duplicate review fingerprint")
        reviews[key] = item
    return reviews

def _verified(review, source):
    if not review:
        return False
    # Rights receipt references an internal logged decision for the exact asset,
    # which must include asset version, authorized use, license and attribution.
    return (review.get("source") == source and review.get("decision") == "allow-technique-note"
            and review.get("rightsScope") == "commercial-derived-technique-note"
            and review.get("evidenceVerified") is True
            and review.get("noCustomerMaterial") is True
            and _matches(TOKEN, review.get("rightsReceipt"))
            and _matches(TOKEN, review.get("evidenceReceipt"))
            and _matches(TOKEN, review.get("reviewer"))
            and _day(review.get("reviewedOn"))
            and isinstance(review.get("check"), str)
            and (review["check"] in CHECKS or review["check"] in VISUAL_CHECKS))

def review_export(export, operator_manifest=None):
    if (not isinstance(export, dict) or export.get("version") != 2 or export.get("engine") != "OBIN_V2"
            or not isinstance(export.get("records"), list) or len(export["records"]) > MAX_RECORDS):
        raise ValueError("Expected an existing bounded OBIN_V2 export")
    reviews = {} if operator_manifest is None else _registry(operator_manifest)
    items, approved, seen = [], [], set()
    for index, row in enumerate(export["records"]):
        digest = fingerprint(row)
        info = {"index": index, "fingerprint": digest, "classification": "research"}
        items.append(info)
        if digest in seen:
            info["disposition"] = "duplicate"
            continue
        seen.add(digest)
        if not isinstance(row, dict) or not _matches(TOKEN, row.get("id")):
            info["disposition"] = "unsupported-row"
            continue
        source, confidence, stamp = row.get("source"), row.get("confidence"), row.get("timestamp", "")
        if not _source(source):
            info["disposition"] = "ambiguous-citation"
            continue
        if (row.get("approved") is not True or row.get("commercialUse") is not True
            or row.get("rendererControl") is not False
            or type(confidence) not in (float, int) or not 0.75 <= confidence <= 1
            or not isinstance(row.get("evidence"), str) or not 0 < len(row["evidence"].strip()) <= 2000
            or not _stamp(stamp)):
            info["disposition"] = "missing-legacy-evidence"
            continue
        review = reviews.get(digest)
        if not _verified(review, source):
            info["disposition"] = "study-only"
            continue
        check = review["check"]
        discipline, advice = VISUAL_CHECKS[check] if check in VISUAL_CHECKS else CHECKS[check]
        info["disposition"] = "reviewed-candidate"
        # Strictly project a fixed editorial check. Source prose, tags, record
        # ID, reviewer notes and raw evidence are never passed to Node.
        approved.append({"id": "ocme-" + digest, "source": source,
                         "advice": advice, "tags": [discipline],
                         "approved": True, "commercialUse": True, "confidence": 0.75,
                         "evidence": "Private operator review record " + digest,
                         "timestamp": stamp, "rendererControl": False,
                         **({"visualCardId": check} if check in VISUAL_CHECKS else {})})
    return {"version": 1, "studyOnlyByDefault": True,
            "counts": dict(Counter(item["disposition"] for item in items)), "items": items,
            "candidateExport": {"version": 2, "engine": "OBIN_V2", "records": approved}}

def main(argv=None):
    parser = argparse.ArgumentParser(description="Review an existing local OBIN export without fetching or deploying")
    parser.add_argument("export")
    parser.add_argument("--operator-reviews")
    parser.add_argument("--candidates-only", action="store_true")
    args = parser.parse_args(argv)
    if args.candidates_only and not args.operator_reviews:
        parser.error("--candidates-only requires a private --operator-reviews file")
    try:
        packet = review_export(read_local(args.export),
                               read_local(args.operator_reviews) if args.operator_reviews else None)
    except (OSError, ValueError, TypeError, RecursionError):
        # Do not expose private names or hostile values in the error stream.
        parser.error("Invalid or inaccessible local review input")
    print(json.dumps(packet["candidateExport"] if args.candidates_only else packet, indent=2))
    return 0

if __name__ == "__main__":
    raise SystemExit(main())

