from threading import RLock
from time import perf_counter


class Trace:
    def __init__(self):
        self.events = []
        self.clock = perf_counter()
        self.lock = RLock()
        self.state = "running"
        self.result = None
        self.error = None

    def stage(self, title):
        with self.lock:
            self.events.append({"title":title, "status":"running", "ms":None, "data":{}})
            self.clock = perf_counter()

    def record(self, **data):
        with self.lock:
            self.events[-1].update(status="done", ms=round((perf_counter()-self.clock)*1000, 2), data=data)

    def finish(self, result=None):
        with self.lock:
            self.state = "done"
            self.result = result

    def fail(self, exc):
        with self.lock:
            self.error = type(exc).__name__ + ": operation failed; inspect the API container logs."
            self.state = "failed"
            if self.events and self.events[-1]["status"] == "running":
                self.events[-1]["status"] = "failed"

    def snapshot(self):
        with self.lock:
            return {"state":self.state, "events":[dict(e) for e in self.events],
                    "result":self.result, "error":self.error}
