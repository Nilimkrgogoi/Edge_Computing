"""FastAPI application: dashboard pages and the REST API."""
import csv
import io
import json
import secrets
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Literal, Optional

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from pydantic import BaseModel, Field, model_validator

from database import database as db
from simulation import config as cfg
from simulation.engine import run_simulation
from simulation.experiment import run_sweep, summarise
from simulation.metrics import compute_metrics
from simulation.task import generate_workload

BASE_DIR = Path(__file__).resolve().parent


@asynccontextmanager
async def lifespan(_app):
    db.init_db()
    yield


app = FastAPI(title="Edge Server Simulator", lifespan=lifespan)
app.mount("/static", StaticFiles(directory=BASE_DIR / "static"), name="static")
templates = Jinja2Templates(directory=BASE_DIR / "templates")
templates.env.filters["tojson_compact"] = lambda v: json.dumps(v, separators=(",", ":"))


# ---- request models --------------------------------------------------------
Arrival = Literal["simultaneous", "uniform", "poisson"]
ServerCount = Annotated[int, Field(ge=1, le=cfg.MAX_SERVERS)]
TaskCount = Annotated[int, Field(ge=1, le=cfg.MAX_TASKS)]


class WorkloadParams(BaseModel):
    mips: float = Field(cfg.DEFAULTS["mips"], gt=0, le=cfg.MAX_MIPS)
    size_min: float = Field(cfg.DEFAULTS["size_min"], ge=1, le=cfg.MAX_TASK_SIZE_MI)
    size_max: float = Field(cfg.DEFAULTS["size_max"], ge=1, le=cfg.MAX_TASK_SIZE_MI)
    arrival: Arrival = cfg.DEFAULTS["arrival"]
    interval: float = Field(cfg.DEFAULTS["interval"], gt=0, le=cfg.MAX_INTERVAL_S)

    @model_validator(mode="after")
    def check_sizes(self):
        if self.size_max < self.size_min:
            raise ValueError("size_max: Maximum task size must be at least the minimum.")
        return self


class SimulationRequest(WorkloadParams):
    servers: ServerCount
    tasks: TaskCount
    seed: Optional[int] = Field(None, ge=0, le=2**31 - 1)


class CompareRequest(WorkloadParams):
    server_counts: list[ServerCount] = Field(min_length=1, max_length=cfg.MAX_COMPARE_SERVER_VALUES)
    task_counts: list[TaskCount] = Field(min_length=1, max_length=cfg.MAX_COMPARE_TASK_VALUES)
    seeds: int = Field(ge=1, le=cfg.MAX_SEEDS)
    base_seed: int = Field(1, ge=0, le=2**31 - 1)

    @model_validator(mode="after")
    def check_work(self):
        if len(set(self.server_counts)) != len(self.server_counts):
            raise ValueError("server_counts: Server counts must be unique.")
        if len(set(self.task_counts)) != len(self.task_counts):
            raise ValueError("task_counts: Task counts must be unique.")
        work = sum(self.task_counts) * self.seeds * len(self.server_counts)
        if work > cfg.MAX_COMPARE_WORK:
            raise ValueError(
                f"seeds: This comparison needs {work:,} task executions; the limit is "
                f"{cfg.MAX_COMPARE_WORK:,}. Reduce tasks, seeds or server counts.")
        return self


@app.exception_handler(RequestValidationError)
async def validation_error(_request, exc):
    fields, messages = {}, []
    for err in exc.errors():
        loc = [str(p) for p in err["loc"] if p != "body"]
        msg = err["msg"].removeprefix("Value error, ")
        if ": " in msg and err["type"] == "value_error":      # "field: message" from validators
            name, msg = msg.split(": ", 1)
            loc = [name]
        field = loc[0] if loc else "request"
        fields.setdefault(field, msg)
        messages.append(f"{field}: {msg}")
    return JSONResponse({"error": "; ".join(messages), "fields": fields}, status_code=422)


@app.exception_handler(HTTPException)
async def http_error(_request, exc):
    return JSONResponse({"error": exc.detail}, status_code=exc.status_code)


# ---- pages -----------------------------------------------------------------
def page(request, name, title, **ctx):
    return templates.TemplateResponse(request, name, {"title": title, "limits": cfg.LIMITS,
                                                       "defaults": cfg.DEFAULTS, **ctx})


@app.get("/")
def index(request: Request):
    return page(request, "index.html", "Overview", stats=db.counts(),
                recent=db.list_runs(limit=5), active="index")


@app.get("/simulation")
def simulation_page(request: Request):
    return page(request, "simulation.html", "Simulation", active="simulation")


@app.get("/results")
def results_page(request: Request):
    return page(request, "results.html", "Results", active="results")


@app.get("/comparison")
def comparison_page(request: Request):
    return page(request, "comparison.html", "Comparison", active="comparison")


# ---- API: simulations ------------------------------------------------------
@app.post("/api/simulate")
def simulate(req: SimulationRequest):
    seed = req.seed if req.seed is not None else secrets.randbelow(2**31)
    workload = generate_workload(req.tasks, req.size_min, req.size_max,
                                 req.arrival, req.interval, seed)
    result = run_simulation(workload, req.servers, req.mips)
    metrics = compute_metrics(result)
    params = {**req.model_dump(), "seed": seed}
    run_id = db.save_run(params, metrics["summary"], metrics["per_server"], result.records)
    return {"id": run_id, "params": params, **metrics, "tasks": _task_rows(result.records)}


def _task_rows(records):
    return [[r.task_id, r.server, r.size_mi, r.arrival, r.start, r.finish] for r in records]


@app.get("/api/results")
def list_results():
    return db.list_runs()


@app.get("/api/results/{run_id}")
def get_result(run_id: int, include_tasks: bool = False):
    run = db.get_run(run_id)
    if run is None:
        raise HTTPException(404, f"Run {run_id} was not found.")
    if include_tasks:
        run["tasks"] = [list(t) for t in db.get_tasks(run_id)]
    return run


@app.get("/api/results/{run_id}/tasks")
def get_result_tasks(run_id: int, offset: int = 0, limit: int = 50):
    if db.get_run(run_id) is None:
        raise HTTPException(404, f"Run {run_id} was not found.")
    limit = max(1, min(limit, 500))
    return {"tasks": [list(t) for t in db.get_tasks(run_id, max(0, offset), limit)]}


@app.get("/api/results/{run_id}/csv")
def download_result_csv(run_id: int):
    if db.get_run(run_id) is None:
        raise HTTPException(404, f"Run {run_id} was not found.")
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["task_id", "server", "size_mi", "arrival_s", "start_s", "waiting_s",
                "processing_s", "completion_s", "turnaround_s"])
    for tid, srv, size, a, s, c in db.get_tasks(run_id):
        w.writerow([tid, srv, size, a, s, round(s - a, 6), round(c - s, 6), c, round(c - a, 6)])
    return Response(out.getvalue(), media_type="text/csv", headers={
        "Content-Disposition": f'attachment; filename="Edge Server Simulator_run_{run_id}.csv"'})


@app.delete("/api/results/{run_id}")
def delete_result(run_id: int):
    if not db.delete_run(run_id):
        raise HTTPException(404, f"Run {run_id} was not found.")
    return {"deleted": run_id}


# ---- API: comparisons ------------------------------------------------------
@app.post("/api/compare")
def compare(req: CompareRequest):
    server_counts = sorted(req.server_counts)
    task_counts = sorted(req.task_counts)
    rows = run_sweep(server_counts, task_counts, req.seeds, req.base_seed, req.mips,
                     req.size_min, req.size_max, req.arrival, req.interval)
    summary = summarise(rows)
    params = {**req.model_dump(), "server_counts": server_counts, "task_counts": task_counts}
    comp_id = db.save_comparison(params, len(rows), summary)
    return {"id": comp_id, "params": params, "run_count": len(rows), "summary": summary}


@app.get("/api/comparisons")
def list_comparisons():
    return db.list_comparisons()


@app.get("/api/comparisons/{comp_id}")
def get_comparison(comp_id: int):
    comp = db.get_comparison(comp_id)
    if comp is None:
        raise HTTPException(404, f"Comparison {comp_id} was not found.")
    return comp


@app.get("/api/comparisons/{comp_id}/csv")
def download_comparison_csv(comp_id: int):
    comp = db.get_comparison(comp_id)
    if comp is None:
        raise HTTPException(404, f"Comparison {comp_id} was not found.")
    rows = comp["summary"]
    out = io.StringIO()
    w = csv.DictWriter(out, fieldnames=list(rows[0].keys()))
    w.writeheader()
    w.writerows(rows)
    return Response(out.getvalue(), media_type="text/csv", headers={
        "Content-Disposition": f'attachment; filename="Edge Server Simulator_comparison_{comp_id}.csv"'})


@app.delete("/api/comparisons/{comp_id}")
def delete_comparison(comp_id: int):
    if not db.delete_comparison(comp_id):
        raise HTTPException(404, f"Comparison {comp_id} was not found.")
    return {"deleted": comp_id}
