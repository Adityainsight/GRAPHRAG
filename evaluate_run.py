import argparse
import json
import os
import time
from pathlib import Path

import httpx
import pandas as pd


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--retrieval-only", action="store_true")
    parser.add_argument("--mode", choices=["full","dense","hybrid"], default="full")
    args = parser.parse_args()
    if not args.retrieval_only and not os.getenv("OPENAI_API_KEY"):
        parser.error("Set OPENAI_API_KEY in .env for RAGAS, or pass --retrieval-only.")
    cases = json.loads(Path("benchmarks/questions.json").read_text())
    samples, records = [], []
    with httpx.Client(base_url="http://api:8000", timeout=180) as client:
        for _ in range(300):
            try:
                if client.get("/health").is_success:
                    break
            except httpx.TransportError:
                pass
            time.sleep(2)
        else:
            raise RuntimeError("API startup timed out. Inspect docker compose logs api.")
        for case in cases:
            r = client.post("/ask",json={"question":case["question"],"mode":args.mode,"k":3})
            r.raise_for_status()
            reply = r.json()
            ids = [c["id"] for c in reply["contexts"]]
            gold = set(case["gold"])
            recall = len(gold.intersection(ids)) / len(gold)
            records.append({"question":case["question"],"retrieved_ids":"|".join(ids),
                            "gold_ids":"|".join(case["gold"]),"evidence_recall_at_3":recall,
                            "all_evidence_at_3":int(gold.issubset(ids))})
            if not args.retrieval_only and reply["answer_mode"] != "generated":
                raise RuntimeError("Recreate the API with OPENAI_API_KEY set before evaluating answers.")
            samples.append({"user_input":case["question"],"response":reply["answer"],
                            "reference":case["reference"],
                            "retrieved_contexts":[c["text"] for c in reply["contexts"]]})
    frame = pd.DataFrame(records)
    if not args.retrieval_only:
        from langchain_openai import ChatOpenAI, OpenAIEmbeddings
        from ragas import EvaluationDataset, evaluate
        from ragas.embeddings import LangchainEmbeddingsWrapper
        from ragas.llms import LangchainLLMWrapper
        from ragas.metrics import (Faithfulness, ResponseRelevancy,
                                   LLMContextPrecisionWithReference, LLMContextRecall)
        llm_kwargs = {
            "model": os.getenv("OPENAI_MODEL","gpt-4o-mini"),
            "temperature": 0,
        }
        embedding_kwargs = {"model":"text-embedding-3-small"}
        base_url = os.getenv("OPENAI_BASE_URL")
        if base_url:
            llm_kwargs["base_url"] = base_url
            embedding_kwargs["base_url"] = base_url
        result = evaluate(
            dataset=EvaluationDataset.from_list(samples),
            metrics=[Faithfulness(), ResponseRelevancy(), LLMContextPrecisionWithReference(), LLMContextRecall()],
            llm=LangchainLLMWrapper(ChatOpenAI(**llm_kwargs)),
            embeddings=LangchainEmbeddingsWrapper(OpenAIEmbeddings(**embedding_kwargs)),
            raise_exceptions=True,
        )
        frame = pd.concat([frame,result.to_pandas()],axis=1)
    else:
        frame["reference"] = [s["reference"] for s in samples]
    tag = "retrieval" if args.retrieval_only else "ragas"
    path = Path(f"reports/{args.mode}-{tag}.csv")
    path.parent.mkdir(exist_ok=True)
    frame.to_csv(path,index=False)
    print(frame.mean(numeric_only=True).to_string())
    print(f"Saved {path}")


if __name__ == "__main__":
    main()
