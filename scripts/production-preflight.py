#!/usr/bin/env python3
"""Read-only managed API configuration check; no network or billing."""
import json, os, shutil
checks={b:bool(shutil.which(b)) for b in ('ffmpeg','ffprobe','python3')}
checks['fal_key_configured']=bool(os.environ.get('FAL_KEY','').strip())
print(json.dumps({'configurationPassed':all(checks.values()),'providerVerified':False,'checks':checks},indent=2))
raise SystemExit(0 if all(checks.values()) else 2)
