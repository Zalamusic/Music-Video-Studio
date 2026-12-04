"""
OBIN V2 — Autonomous Cinematic Research Worker
CutLoopz Media

Scheduled learning, queue recovery, persistent state,
execution safeguards and controlled knowledge export.

No direct production renderer control.
"""

import os
import sys
import json
import time
import signal
import sqlite3
import argparse
import logging
from pathlib import Path
from datetime import datetime, timezone

from intelligence_engine import (
    learning_cycle,
    export_knowledge,
)

from research_engine import research_database


ENGINE = "OBIN_V2_AUTONOMOUS"

STATE_DIR = Path(
    os.getenv("OBIN_STATE_DIR", "obin/state")
).resolve()

STATE_DIR.mkdir(parents=True, exist_ok=True)

STATE_DB = STATE_DIR / "worker.sqlite3"

INTERVAL = max(
    900,
    int(os.getenv("OBIN_RESEARCH_INTERVAL", "3600"))
)

MAX_FAILURES = 3

STOP_REQUESTED = False

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(message)s",
)

LOG = logging.getLogger("Obin")


RESEARCH_TOPICS = [
    {
        "genre": "R&B",
        "objective": (
            "Music video performance direction, "
            "camera movement, emotional storytelling "
            "and continuous scene editing."
        ),
        "energy": "variable",
        "mood": "expressive",
    },
    {
        "genre": "Hip Hop",
        "objective": (
            "Performance cinematography, rhythmic "
            "editing, blocking and visual continuity."
        ),
        "energy": "dynamic",
        "mood": "confident",
    },
    {
        "genre": "Pop",
        "objective": (
            "Music video composition, choreography, "
            "lighting and musical synchronization."
        ),
        "energy": "variable",
        "mood": "expressive",
    },
    {
        "genre": "Afrobeats",
        "objective": (
            "Performance direction, dance coverage, "
            "ensemble blocking and rhythmic editing."
        ),
        "energy": "rhythmic",
        "mood": "variable",
    },
    {
        "genre": "Cinematic",
        "objective": (
            "Film directing, human interaction, "
            "spatial continuity, camera placement "
            "and visual storytelling."
        ),
        "energy": "variable",
        "mood": "cinematic",
    },
    {
        "genre": "Universal",
        "objective": (
            "Natural human movement, greetings, "
            "embraces, walking, turning, eyelines, "
            "physical interaction and scene continuity."
        ),
        "energy": "variable",
        "mood": "variable",
    },
    {
        "genre": "Universal",
        "objective": (
            "Music video editing, shot progression, "
            "beat synchronization, vocal performance "
            "coverage and audiovisual transitions."
        ),
        "energy": "variable",
        "mood": "variable",
    },
]


def now():
    return datetime.now(timezone.utc).isoformat()


def database():
    conn = sqlite3.connect(
        STATE_DB,
        timeout=30,
    )

    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA busy_timeout=30000")

    conn.execute("""
        CREATE TABLE IF NOT EXISTS worker_state (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        )
    """)

    conn.execute("""
        CREATE TABLE IF NOT EXISTS worker_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            started_at TEXT NOT NULL,
            finished_at TEXT,
            topic TEXT,
            status TEXT NOT NULL,
            result TEXT
        )
    """)

    conn.commit()
    return conn


def get_state(key, default=None):
    with database() as conn:
        row = conn.execute(
            "SELECT value FROM worker_state WHERE key=?",
            (key,),
        ).fetchone()

    return json.loads(row[0]) if row else default


def set_state(key, value):
    with database() as conn:
        conn.execute("""
            INSERT INTO worker_state (key, value)
            VALUES (?, ?)
            ON CONFLICT(key)
            DO UPDATE SET value=excluded.value
        """, (key, json.dumps(value)))


def request_stop(signum, frame):
    global STOP_REQUESTED

    STOP_REQUESTED = True

    LOG.info(
        "Shutdown requested. Finishing current operation."
    )


def acquire_worker_lock():
    import fcntl

    lock_path = STATE_DIR / "worker.lock"

    handle = lock_path.open("a+")

    try:
        fcntl.flock(
            handle.fileno(),
            fcntl.LOCK_EX | fcntl.LOCK_NB,
        )

    except BlockingIOError:
        handle.close()

        raise RuntimeError(
            "Another autonomous worker is running."
        )

    handle.seek(0)
    handle.truncate()
    handle.write(str(os.getpid()))
    handle.flush()

    return handle


def recover_interrupted_jobs():
    """
    Recover jobs after an interrupted worker session.

    Requires exclusive ownership of the research queue.
    Other research processors must not run concurrently.
    """

    with database() as conn:
        history = conn.execute("""
            UPDATE worker_history
            SET status='INTERRUPTED',
                finished_at=?
            WHERE status='RUNNING'
        """, (now(),)).rowcount

    with research_database() as conn:
        queue = conn.execute("""
            UPDATE research_queue
            SET status='INTERRUPTED_REVIEW_REQUIRED'
            WHERE status='PROCESSING'
        """).rowcount

    result = {
        "interrupted_cycles": history,
        "recovered_references": queue,
    }

    set_state("last_recovery", result)

    return result


def next_topic():
    index = int(get_state("topic_index", 0))

    return (
        index,
        RESEARCH_TOPICS[index % len(RESEARCH_TOPICS)]
    )


def start_history(topic):
    with database() as conn:
        cursor = conn.execute("""
            INSERT INTO worker_history
            (started_at, topic, status)
            VALUES (?, ?, 'RUNNING')
        """, (now(), json.dumps(topic)))

        return cursor.lastrowid


def finish_history(identity, status, result):
    with database() as conn:
        conn.execute("""
            UPDATE worker_history
            SET finished_at=?,
                status=?,
                result=?
            WHERE id=?
        """, (
            now(),
            status,
            json.dumps(result),
            identity,
        ))


def run_cycle():
    index, topic = next_topic()

    identity = start_history(topic)

    set_state("current_topic", topic)
    set_state("status", "LEARNING")

    LOG.info(
        "Starting cinematic research: %s",
        topic["genre"],
    )

    try:
        result = learning_cycle(
            genre=topic["genre"],
            objective=topic["objective"],
            energy=topic["energy"],
            mood=topic["mood"],
        )

        status = result.get("status", "UNKNOWN")

        if status != "LEARNING_CYCLE_COMPLETE":
            finish_history(
                identity,
                "DEFERRED",
                result,
            )

            set_state("status", "WAITING")
            set_state("last_result", status)

            return result

        finish_history(
            identity,
            "COMPLETE",
            result,
        )

        set_state("topic_index", index + 1)
        set_state("consecutive_failures", 0)
        set_state("last_success", now())
        set_state("last_result", status)
        set_state("status", "WAITING")

        LOG.info("Cinematic learning cycle complete.")

        return result

    except Exception as error:
        failures = int(
            get_state("consecutive_failures", 0)
        ) + 1

        result = {
            "status": "CYCLE_FAILED",
            "error_type": type(error).__name__,
            "consecutive_failures": failures,
        }

        finish_history(
            identity,
            "FAILED",
            result,
        )

        set_state("consecutive_failures", failures)
        set_state("last_result", result["status"])

        set_state(
            "status",
            "PAUSED"
            if failures >= MAX_FAILURES
            else "WAITING",
        )

        LOG.error(
            "Research cycle failed: %s",
            type(error).__name__,
        )

        return result


def worker_status():
    with database() as conn:
        rows = conn.execute("""
            SELECT started_at, finished_at, status
            FROM worker_history
            ORDER BY id DESC
            LIMIT 10
        """).fetchall()

    return {
        "engine": ENGINE,
        "status": get_state("status", "IDLE"),
        "enabled": (
            os.getenv("OBIN_AUTONOMOUS_ENABLED", "0")
            == "1"
        ),
        "current_topic": get_state("current_topic"),
        "last_success": get_state("last_success"),
        "last_result": get_state("last_result"),
        "last_recovery": get_state("last_recovery"),
        "consecutive_failures": get_state(
            "consecutive_failures", 0
        ),
        "research_interval_seconds": INTERVAL,
        "recent_cycles": [
            {
                "started_at": row[0],
                "finished_at": row[1],
                "status": row[2],
            }
            for row in rows
        ],
        "rendererControl": False,
    }


def interruptible_wait(seconds):
    deadline = time.monotonic() + seconds

    while not STOP_REQUESTED:
        remaining = deadline - time.monotonic()

        if remaining <= 0:
            break

        time.sleep(min(5, remaining))


def run_worker(once=False):
    if os.getenv("OBIN_AUTONOMOUS_ENABLED", "0") != "1":
        raise RuntimeError(
            "Autonomous research is disabled."
        )

    if not os.getenv("GEMINI_API_KEY"):
        raise RuntimeError(
            "GEMINI_API_KEY is not configured."
        )

    if os.getenv("OBIN_EXCLUSIVE_QUEUE", "0") != "1":
        raise RuntimeError(
            "Exclusive research queue ownership "
            "must be confirmed."
        )

    lock = acquire_worker_lock()

    try:
        if get_state("consecutive_failures", 0) >= MAX_FAILURES:
            raise RuntimeError(
                "Worker paused. Review failures before resuming."
            )

        recovery = recover_interrupted_jobs()

        LOG.info(
            "Recovery: %s",
            json.dumps(recovery),
        )

        set_state("status", "STARTING")

        while not STOP_REQUESTED:
            result = run_cycle()

            if once:
                return result

            if get_state("consecutive_failures", 0) >= MAX_FAILURES:
                LOG.error(
                    "Worker paused after repeated failures."
                )
                break

            failures = get_state(
                "consecutive_failures", 0
            )

            delay = INTERVAL

            if failures:
                delay = min(
                    INTERVAL * (2 ** failures),
                    21600,
                )

            interruptible_wait(delay)

        return worker_status()

    finally:
        if get_state("status") != "PAUSED":
            set_state("status", "STOPPED")

        lock.close()


def reset_worker():
    lock = acquire_worker_lock()

    try:
        set_state("consecutive_failures", 0)
        set_state("status", "IDLE")

        return {
            "status": "RESET",
            "knowledge_deleted": False,
        }

    finally:
        lock.close()


def main():
    signal.signal(signal.SIGTERM, request_stop)
    signal.signal(signal.SIGINT, request_stop)

    parser = argparse.ArgumentParser(
        description="Obin Autonomous Research Worker"
    )

    parser.add_argument(
        "command",
        choices=[
            "run",
            "once",
            "status",
            "reset",
            "export",
        ],
    )

    args = parser.parse_args()

    if args.command == "run":
        result = run_worker()

    elif args.command == "once":
        result = run_worker(once=True)

    elif args.command == "reset":
        result = reset_worker()

    elif args.command == "export":
        lock = acquire_worker_lock()

        try:
            result = export_knowledge()
        finally:
            lock.close()

    else:
        result = worker_status()

    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
