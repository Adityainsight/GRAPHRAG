import hashlib
import json
import re
from collections import Counter
from pathlib import Path


def tokens(text):
    return re.findall(r"[\w]+(?:-[\w]+)*", text.casefold())


def load_corpus(path):
    raw = Path(path).read_bytes()
    rows = json.loads(raw)
    if not isinstance(rows, list) or not rows:
        raise ValueError("Provide a nonempty JSON array of passages.")
    docs = {}
    for row in rows:
        key = row["id"]
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", key) or key in docs:
            raise ValueError(f"Invalid or duplicate passage ID: {key}")
        for field in ("source", "text"):
            if not isinstance(row[field], str) or not row[field].strip():
                raise ValueError(f"Empty {field} in {key}")
        triples = row.setdefault("triples", [])
        if not isinstance(triples, list) or any(
            not isinstance(t, list) or len(t) != 3 or
            not all(isinstance(v, str) and v.strip() for v in t)
            for t in triples
        ):
            raise ValueError(f"Invalid triples in {key}")
        docs[key] = row
    return docs, hashlib.sha256(raw).hexdigest()[:20]


def fuse(*rankings):
    scores = Counter()
    for ranking in rankings:
        for position, key in enumerate(dict.fromkeys(ranking), 1):
            scores[key] += 1 / (60 + position)
    return sorted(scores, key=lambda key: (-scores[key], key))
