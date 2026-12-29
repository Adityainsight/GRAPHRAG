FROM python:3.11-slim AS common
WORKDIR /app
ENV PYTHONUNBUFFERED=1 TOKENIZERS_PARALLELISM=false
FROM common AS evaluation
RUN pip install --no-cache-dir ragas==0.2.15 langchain-openai==0.2.14 langchain==0.3.14 langchain-community==0.3.14 datasets==3.3.2 pandas==2.2.3 httpx==0.28.1
COPY evaluate_run.py .
COPY benchmarks benchmarks
FROM common AS application
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch==2.5.1
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY *.py ./
COPY web web
CMD ["uvicorn","api:app","--host","0.0.0.0","--port","8000"]
