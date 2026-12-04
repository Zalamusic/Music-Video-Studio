"""Bounded, genre-aware public video discovery via YouTube Data API v3."""
import argparse
import json
import os
import re
from urllib.parse import urlencode
from urllib.request import urlopen

TOPICS = {
    'editing': 'music video editing rhythm cinematography breakdown',
    'camera': 'music video camera movement cinematography breakdown',
    'performance': 'music video performance direction behind the scenes',
    'lighting': 'music video lighting cinematography breakdown',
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

def research(genre, topic, limit=3):
    from learning_engine import study_source
    results = []
    for reference in discover(genre, topic, limit):
        try:
            study = study_source(reference['source'], genre, 'video')
            results.append({**reference,'status':'REVIEW_REQUIRED','study':study})
        except Exception as exc:
            results.append({**reference,'status':'STUDY_FAILED','errorType':type(exc).__name__})
    return results

if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--genre', default='')
    p.add_argument('--topic', choices=TOPICS, default='camera')
    p.add_argument('--limit', type=int, default=3)
    p.add_argument('--study', action='store_true')
    a = p.parse_args()
    print(json.dumps((research if a.study else discover)(a.genre,a.topic,a.limit),indent=2))
