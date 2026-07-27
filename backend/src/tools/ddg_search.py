#!/usr/bin/env python3
import json, sys
from ddgs import DDGS

query = sys.argv[1] if len(sys.argv) > 1 else ''
limit = int(sys.argv[2]) if len(sys.argv) > 2 else 10

if not query:
    print(json.dumps({'error': 'query is required'}))
    sys.exit(1)

try:
    ddgs = DDGS()
    results = list(ddgs.text(query, max_results=limit))
    out = []
    for r in results:
        out.append({
            'title': r.get('title', ''),
            'url': r.get('href', ''),
            'snippet': r.get('body', ''),
        })
    print(json.dumps(out))
except Exception as e:
    print(json.dumps({'error': str(e)}))
    sys.exit(1)
