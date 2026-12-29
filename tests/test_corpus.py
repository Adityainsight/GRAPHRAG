import json
import tempfile
import unittest
from pathlib import Path

from corpus import fuse, load_corpus, tokens


class CorpusTests(unittest.TestCase):
    def test_benchmark_and_graph_provenance(self):
        docs, _ = load_corpus("data/corpus.json")
        for case in json.loads(Path("benchmarks/questions.json").read_text()):
            self.assertTrue(set(case["gold"]) <= docs.keys())
        entity_names = {
            name
            for row in docs.values()
            for a, _, b in row["triples"]
            for name in (a, b)
        }
        self.assertIn("PostgreSQL", entity_names)

    def test_fusion_rewards_agreement(self):
        self.assertEqual(fuse(["a","b"],["b","c"])[0], "b")
        self.assertEqual(fuse(["a","b","b"]),fuse(["a","b"]))

    def test_entity_tokens(self):
        self.assertEqual(tokens("Gate J-17?"),["gate","j-17"])

    def test_duplicate_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "rows.json"
            row = {"id":"abc","text":"one passage","source":"one report"}
            path.write_text(json.dumps([row,row]))
            with self.assertRaisesRegex(ValueError,"duplicate"):
                load_corpus(path)
