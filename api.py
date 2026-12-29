import csv
import logging
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from pathlib import Path
from threading import Lock
from typing import Literal
from uuid import uuid4

from fastapi import FastAPI, HTTPException, Query
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, StringConstraints
from typing_extensions import Annotated

from audit import Trace
from pipeline import Pipeline


def build(app):
    trace = app.state.index
    try:
        pipeline = Pipeline(trace)
        pipeline.index(trace)
        app.state.pipeline = pipeline
        trace.finish()
    except Exception as exc:
        trace.fail(exc)
        logging.exception("Indexing failed")


@asynccontextmanager
async def lifespan(app):
    app.state.index = Trace()
    app.state.jobs = {}
    app.state.lock = Lock()
    app.state.pipeline = None
    with ThreadPoolExecutor(max_workers=2) as pool:
        app.state.pool = pool
        pool.submit(build, app)
        yield
    if app.state.pipeline:
        app.state.pipeline.graph.close()
        app.state.pipeline.vector.close()


app = FastAPI(title="GraphRAG · Evidence Atlas", lifespan=lifespan)


class Question(BaseModel):
    question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1500)]
    k: int = Field(3, ge=1, le=10)
    mode: Literal["dense","hybrid","full"] = "full"


def ready():
    if app.state.pipeline is None:
        raise HTTPException(503, "Check the indexing trace for progress.")
    return app.state.pipeline


@app.get("/health")
def health():
    p = ready()
    return {"status":"ready","passages":len(p.docs),"corpus_version":p.version}


@app.get("/api/index")
def index_trace():
    return app.state.index.snapshot()


@app.get("/api/graph")
def graph(limit: int = Query(120, ge=1, le=2000), offset: int = Query(0, ge=0)):
    p = ready()
    selected_edges = p.edges[offset:offset + limit]
    passage_ids = {edge["passage"] for edge in selected_edges}
    passages = {key: value for key, value in p.docs.items() if key in passage_ids}
    return {
        "edges": selected_edges,
        "passages": passages,
        "version": p.version,
        "total_edges": len(p.edges),
        "offset": offset,
        "limit": limit,
    }


@app.get("/api/entity/{name}")
def entity(name: str):
    p = ready()
    with p.graph.session() as session:
        rows = session.run("""
            MATCH (a:Entity {version:$v})-[r:FACT]->(b:Entity {version:$v})
            WHERE a.name=$name OR b.name=$name
            RETURN a.name AS a, b.name AS b, r.predicate AS predicate,
                   r.passage AS passage
            ORDER BY passage, a, b
        """, v=p.version, name=name)
        facts = list(rows)
    passage_ids = {fact["passage"] for fact in facts}
    passages = {
        passage_id: p.docs[passage_id]
        for passage_id in passage_ids
        if passage_id in p.docs
    }
    neighbors = sorted({
        fact[side]
        for fact in facts
        for side in ("a", "b")
        if fact[side] != name
    })
    return {
        "name": name,
        "facts": facts,
        "neighbors": neighbors,
        "incoming": sum(fact["b"] == name for fact in facts),
        "outgoing": sum(fact["a"] == name for fact in facts),
        "passages": passages,
        "version": p.version,
    }


@app.post("/ask")
def ask(q: Question):
    return ready().ask(q.question,q.k,q.mode)


@app.post("/api/runs", status_code=202)
def start(q: Question):
    p = ready()
    key, trace = uuid4().hex, Trace()
    def work():
        try:
            trace.finish(p.ask(q.question,q.k,q.mode,trace))
        except Exception as exc:
            trace.fail(exc)
            logging.exception("Retrieval failed")
    with app.state.lock:
        jobs = app.state.jobs
        if sum(j.state == "running" for j in jobs.values()) >= 4:
            raise HTTPException(429, "Four runs are active. Retry shortly.")
        if len(jobs) >= 25:
            del jobs[next(k for k,v in jobs.items() if v.state != "running")]
        jobs[key] = trace
        app.state.pool.submit(work)
    return {"id":key}


@app.get("/api/runs/{key}")
def run(key:str):
    with app.state.lock:
        trace = app.state.jobs.get(key)
    if trace is None:
        raise HTTPException(404, "Run expired.")
    return trace.snapshot()


@app.get("/api/reports")
def reports():
    result = {}
    for path in sorted(Path("reports").glob("*.csv")):
        with path.open(newline="",encoding="utf-8") as f:
            result[path.stem] = list(csv.DictReader(f))
    return result

app.mount("/",StaticFiles(directory="web",html=True),name="workspace")
