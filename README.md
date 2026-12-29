# GraphRAG Knowledge Retrieval and Evaluation

A CPU-based Python project for answering cross-document questions. The six fictional engineering passages make it possible to inspect each retrieval decision. The API returns ranked passage IDs, source titles, text, and available graph evidence. Neo4j is used for graph evidence; vector search falls back to an in-memory implementation when Milvus is not available.

## Start with Docker Desktop

Use Linux containers and Docker Compose v2. Allow internet access on the first build and startup for the Neo4j image, Python packages, and two Hugging Face models. Budget several GB of disk and start with about 8 GB of Docker memory. No GPU is required.

1. Extract the archive and open a terminal in the folder containing compose.yaml.
2. On Windows PowerShell run `Copy-Item .env.example .env`. On macOS/Linux run `cp .env.example .env`.
3. Set a local Neo4j password of at least eight characters in .env before the first launch. The example works for a local demonstration.
4. Run `docker compose up --build -d`. Open http://localhost:8000 for the interactive graph explorer. Indexing starts in the background. Follow indexing with `docker compose logs -f api`. Once the explorer shows Index ready, open http://localhost:8000/docs.
5. In POST /ask choose **Try it out**, enter the example below and select **Execute**. GET /health reports the indexed corpus version and passage count.

~~~json
{
  "question": "Which signed form does the contractor repairing North Quay's vibrating joint need before mobilizing?",
  "k": 3,
  "mode": "full"
}
~~~

The reference answer is **signed form RP-8**. Follow the evidence from North Quay to J-17 in the inspection report, from J-17 to Cedar Structures in the roster, and from Cedar Structures to RP-8 in the procedure. Compare the returned passage IDs with inspection, assignment and approval. The reference is an expected result; top-three retrieval can miss evidence.

With the key blank, the API returns cited excerpts verbatim. To generate a synthesized answer, set `OPENAI_API_KEY` in `.env`, optionally set `OPENAI_MODEL`, and set `OPENAI_BASE_URL` when using an OpenAI-compatible provider such as `https://api.groq.com/openai/v1`. Then run `docker compose up -d --force-recreate api`. Questions and selected passages are sent to the configured provider in this mode. Evaluation also sends references to the judge and uses OpenAI-compatible embeddings for answer relevancy. Provider charges may apply.

## Explore the evidence

Open the indexing trace during startup or after it completes. Expand stages for passage text, BM25 tokens, normalized embedding vectors, vector write counts, annotated triples, and Neo4j merge counters. Repeated merges can create zero new nodes when the facts already exist. The graph shows stored facts read back from Neo4j.

Select a node to view its relationships and the passage supporting each one. Submit a question and open Retrieval trace for stage times, query embeddings, cosine and lexical scores, matched or fallback anchors, selected paths, reciprocal-rank contributions, cross-encoder outputs and selected contexts. Green links touch the selected node. Amber links mark paths associated with the retrieved contexts. Select Answer & sources to read the result alongside the supporting passages. Evaluation displays previously exported CSV reports after you run the evaluator.

The corpus supplies curated subject–predicate–object annotations. A trace records the actual inputs, operations and outputs of each executed stage. The API retains the latest indexing trace and up to 25 query traces in memory until restart. The browser displays its current query. Use this setup on a trusted local machine because the explorer exposes source documents and vectors.

## Retrieval

| Mode | Candidate selection | Final ordering |
| --- | --- | --- |
| dense | MiniLM embeddings and cosine similarity | Dense ranking |
| hybrid | Dense candidates, BM25 lexical matches and Neo4j evidence | Reciprocal rank fusion |
| full | Same hybrid candidate pool | MS MARCO MiniLM cross-encoder |

The graph stores named entities and directed FACT edges annotated with predicate and supporting passage ID. Query entities anchor a bidirectional traversal up to three edges. If none match, the top two fused text hits supply anchors. The API exposes the shortest discovered path for each graph candidate. Path evidence IDs can include passages beyond the final top k. Only the returned context texts go to answer generation. Use Neo4j Browser at http://localhost:7474 with user neo4j and your .env password; run `MATCH p=(:Entity)-[:FACT]->(:Entity) RETURN p LIMIT 40`.

## Evaluation

Start the API first. The five labeled questions include single-hop and multi-hop cases. Use this small benchmark for a demo or regression check.

~~~shell
docker compose --profile eval build evaluation
docker compose --profile eval run --rm evaluation python evaluate_run.py --retrieval-only --mode dense
docker compose --profile eval run --rm evaluation python evaluate_run.py --retrieval-only --mode hybrid
docker compose --profile eval run --rm evaluation python evaluate_run.py --retrieval-only --mode full
~~~

The reports folder receives one CSV per mode. Evidence recall@3 measures the fraction of required passages returned. All-evidence@3 is 1 only when every required passage appears. Compare means across modes. If a key is configured, /ask also generates answers during these retrieval runs.

With the key configured and the API recreated, run:

~~~shell
docker compose --profile eval run --rm evaluation
~~~

This produces reports/full-ragas.csv with per-question faithfulness, answer relevancy, context precision, context recall, answers, references and retrieved text. Aggregate numeric means print to the terminal. The first metric judges whether the answer is supported by retrieved text. The next judges responsiveness to the question. The last two judge the ranking of relevant context and coverage of the reference answer. A provider or judge error fails the run. No benchmark scores are pre-filled.

## Use your documents

Edit data/corpus.json. Each object represents one short passage. Supply a unique id, source title, text and optional curated triples in [subject, predicate, object] order. Use the same entity spelling across documents and split long text into focused paragraphs. Empty triples enable text retrieval for that passage. The importer accepts passage JSON; convert your own PDFs or text to this format first. Update benchmarks/questions.json with questions, reference answers and gold passage IDs for your dataset.

Run `docker compose restart api` after editing the corpus. A changed corpus gets a new graph namespace and vector collection. Indexing completes before requests are served. Restarting on the same corpus upserts identical IDs. This configuration is for a local single API container. BM25 and the candidate corpus are held in memory.

## Check and stop

Run `docker compose ps` and inspect `docker compose logs neo4j api` for startup errors. The API waits for Neo4j, then downloads the models into a persistent volume. On a slow connection, check logs before retrying. An existing Neo4j data volume keeps its original password. Use `docker compose down` to stop while preserving data and models.

From the project directory, the dependency-free checks run with `python -m unittest discover -s tests`. They cover graph fixture provenance, benchmark IDs, lexical tokenization, rank fusion and duplicate input IDs. For an integration check, execute the sample request in Swagger and run the evaluator against the live stack.
