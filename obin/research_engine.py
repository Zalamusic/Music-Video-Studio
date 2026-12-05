"""Bounded, genre-aware public video discovery via YouTube Data API v3."""
import argparse
import json
import os
import re
import sqlite3
from datetime import datetime, timezone
from research_guard import STATE_DIR, normalize_source, validate_domain, reserve_api_cost
from urllib.parse import urlencode
from urllib.request import urlopen

TOPICS = {
    'editing': 'music video editing rhythm cinematography breakdown',
    'camera': 'music video camera movement cinematography breakdown',
    'performance': 'music video performance direction behind the scenes',
    'lighting': 'music video lighting cinematography breakdown',
    'characters': 'music video character reference preparation identity wardrobe continuity breakdown',
    'storyboard': 'music video film storyboarding contact sheets opening and closing composition breakdown',
    'production-design': 'music video film production design set continuity actor blocking screen direction breakdown',
    'choreography': 'music video film choreography ensemble staging purposeful background blocking breakdown',
    'ai-workflow': 'music video AI production workflow storyboard reference images model continuity breakdown',
}
GENRES = ('r&b', 'rnb', 'hip hop', 'rap', 'pop', 'rock', 'jazz', 'soul', 'gospel', 'country', 'afrobeats', 'dancehall', 'reggae', 'electronic', 'latin', 'classical', 'blues', 'trap', 'drill', 'indie', 'metal', 'folk', 'house', 'techno', 'funk', 'disco', 'amapiano')

def discover(genre, topic, limit=3, fetch=urlopen):
    if topic not in TOPICS:
        raise ValueError('Unsupported cinematic research topic')
    # Only recognized genre labels enter external search queries.
    genre = genre.lower().strip()
    labels = [g for g in GENRES if re.search(r'(?<!\w)'+re.escape(g)+r'(?!\w)', genre)]
    query = ' '.join(labels[:3] + [TOPICS[topic]])
    key = os.environ.get('YOUTUBE_API_KEY')
    if not key:
        raise RuntimeError('YOUTUBE_API_KEY is missing')
    limit = max(1, min(int(limit), 5))
    url = 'https://www.googleapis.com/youtube/v3/search?' + urlencode({'key':key,'part':'snippet','type':'video','maxResults':limit,'q':query,'safeSearch':'strict'})
    with fetch(url, timeout=20) as response:
        data = json.load(response)
    results = []
    for item in data.get('items', [])[:limit]:
        vid = item.get('id', {}).get('videoId', '')
        if re.fullmatch(r'[A-Za-z0-9_-]{11}', vid):
            results.append({'source':'https://www.youtube.com/watch?v='+vid,'title':item.get('snippet',{}).get('title',''),'status':'DISCOVERED_NOT_STUDIED'})
    return results

MAX_DAILY_STUDIES = 5


def research_database():
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(STATE_DIR / 'research_queue.sqlite3', timeout=30)
    conn.execute('PRAGMA journal_mode=WAL')
    conn.execute("""CREATE TABLE IF NOT EXISTS research_queue (
        url TEXT PRIMARY KEY, genre TEXT NOT NULL, title TEXT NOT NULL,
        kind TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL)""")
    conn.commit()
    return conn


def reserve_budget(operation, limit, source):
    variable = {'study':'OBIN_STUDY_ESTIMATE_USD','discovery':'OBIN_DISCOVERY_ESTIMATE_USD'}.get(operation)
    if not variable:
        return False
    # Reserve conservatively even if the response is lost; never auto-resubmit.
    try:
        result = reserve_api_cost(operation, os.getenv(variable, '0'), source, max_operations=max(1,min(int(limit),12)))
    except (TypeError, ValueError, ArithmeticError):
        return False
    return result['accepted']


def discover_references(genre, objective, energy='', mood='', fetch=urlopen):
    if not validate_domain(objective):
        return {'status':'OUTSIDE_RESEARCH_DOMAIN','references':[]}
    if not os.getenv('YOUTUBE_API_KEY'):
        return {'status':'DISCOVERY_NOT_CONFIGURED','references':[]}
    # Free-form objectives never leave the process. External queries contain
    # only recognized genre labels and one fixed cinematography topic.
    # Match specialized intent first; external query still consists of one
    # published template plus recognized genres, never raw customer text.
    preferred = objective.casefold()
    topic = next((name for name, terms in [
        ('ai-workflow', ('ai production workflow', 'multi-model')),
        ('characters', ('character reference', 'wardrobe continuity')),
        ('storyboard', ('storyboard', 'contact sheet')),
        ('production-design', ('production design', 'set continuity', 'screen direction')),
        ('choreography', ('choreography', 'ensemble staging')),
        ('lighting', ('light',)), ('editing', ('edit',)),
        ('performance', ('performance',))
    ] if any(term in preferred for term in terms)), 'camera')
    stamp = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H')
    if not reserve_budget('discovery', 8, '|'.join((stamp,genre.lower(),topic))):
        return {'status':'DISCOVERY_BUDGET_BLOCKED','references':[]}
    entries = discover(genre, topic, limit=3, fetch=fetch)
    with research_database() as conn:
        for entry in entries:
            conn.execute("INSERT OR IGNORE INTO research_queue VALUES(?,?,?,?,?,?)",
                         (entry['source'], ' '.join(g for g in GENRES if re.search(r'(?<!\w)'+re.escape(g)+r'(?!\w)', genre.lower()))[:120],
                          str(entry['title'])[:300], 'video', 'REVIEW_REQUIRED', datetime.now(timezone.utc).isoformat()))
    return {'status':'DISCOVERED_REVIEW_REQUIRED','references':entries}


def approve_source(source):
    source = normalize_source(source)
    with research_database() as conn:
        confirmed = conn.execute("UPDATE research_queue SET status='APPROVED' WHERE url=? AND status='REVIEW_REQUIRED'", (source,)).rowcount
    if not confirmed:
        raise ValueError('Source has not been discovered or is already reviewed.')
    return {'status':'APPROVED','source':source}


def process_research(limit=3, study=None):
    if study is None:
        from learning_engine import study_source as study
    results = []
    for _ in range(max(1, min(int(limit), 5))):
        with research_database() as conn:
            conn.execute('BEGIN IMMEDIATE')
            row = conn.execute("SELECT url,genre FROM research_queue WHERE status='APPROVED' AND kind='video' ORDER BY created_at LIMIT 1").fetchone()
            if row:
                conn.execute("UPDATE research_queue SET status='PROCESSING' WHERE url=?", (row[0],))
        if not row:
            break
        url, genre = row
        try:
            item = study(url, genre, 'video')
            result = {'source':url,'status':'STUDY_REVIEW_REQUIRED','study_id':item['study_id']}
        except Exception as error:
            blocked = 'Daily study limit' in str(error)
            result = {'source':url,'status':'APPROVED' if blocked else 'FAILED','error':type(error).__name__}
        with research_database() as conn:
            conn.execute('UPDATE research_queue SET status=? WHERE url=?', (result['status'],url))
        results.append(result)
        if result['status'] == 'APPROVED':
            break
    return results


def research_status():
    with research_database() as conn:
        statuses = dict(conn.execute('SELECT status,COUNT(*) FROM research_queue GROUP BY status'))
    return {'domain':'CINEMATIC_PRODUCTION_ONLY','queue':statuses,'rendererControl':False}


def research(genre, topic, limit=3):
    return {'discovery':discover_references(genre, TOPICS[topic]),
            'approvedStudies':process_research(limit=limit)}


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--genre', default='')
    p.add_argument('--topic', choices=TOPICS, default='camera')
    p.add_argument('--limit', type=int, default=3)
    p.add_argument('--discover', action='store_true')
    p.add_argument('--study', action='store_true')
    p.add_argument('--approve-source', default='')
    a = p.parse_args()
    result = (approve_source(a.approve_source) if a.approve_source else
              research(a.genre,a.topic,a.limit) if a.study else
              discover_references(a.genre,TOPICS[a.topic]) if a.discover else research_status())
    print(json.dumps(result,indent=2))
