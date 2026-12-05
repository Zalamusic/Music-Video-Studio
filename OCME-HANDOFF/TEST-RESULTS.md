# Advanced Music Intelligence validation

**99 Node tests (Node v22.23.5) and 20 Python tests passed.** Premiere: 20/20. Existing cinematic/OCME: 63/63. New music-directing integration: 16/16. Node dependencies installed from the existing lockfile offline. The separate V33 actual-audio test passed seven assertions.

| Check | Verified result |
|---|---|
| Owned 60-second “I'm A Baddie” audio + approved reference | Full original-runtime preview path ran with no network using V33 and Librosa 0.11.0. The score had 66 observed beat markers and eight acoustic sections; it didn't assign lyric or vocal data without a stem. The preview proposed ten contiguous shots measuring 4–8 seconds, including different lengths. |
| Local CPU Whisper | Faster Whisper 1.2.1 and [Systran Whisper Tiny CT2](https://huggingface.co/Systran/faster-whisper-tiny/tree/d90ca5fe260221311c53c58e660288d3deb8d356) generated 18 words with in-bounds start and stop timestamps from a synthetic spoken isolated stem; this is not a singing benchmark. Weight SHA-256: `dcb76c6586fc06cbdac6dd21f14cfd129cc4cdd9dce19bf4ffa62e59cbe6e6d1`. No weights or media are in this ZIP. |
| Genre model | Group-separated CPU trainer and local inference tested on clearly labeled synthetic feature fixtures, including holdout overlap rejection. No real-world genre accuracy or trained production weights claimed. |
| OCME | Real SQLite fixtures verified reviewed technique retrieval by exact model scope across reopen, with mismatch rejection and no raw tenant/evidence disclosure. Prior research and persistence checks ran unchanged. |
| Director and routing | Mock OpenAI Responses and Claude Messages, strict JSON and variable-cut validation, locked state/route/voice and timeline checks, faithful original prompt prefix, private CLI validation, no paid/network generation. No live LLM or video-provider responses verified. |

The advanced route is a staging preview and cannot dispatch video. Existing paid pipeline and V33 workflow remain unchanged. No deployment, GPU, billable calls, or changes to the separate MuseTalk qualification. Release gates and detailed rates are in MUSIC-DIRECTOR-STAGING.md.
