import ssl
from uuid import UUID

from celery import Celery
from fastapi import HTTPException

from .config import config
from .db import Actor, admin, database, finish_run, lookup_actor
from .model import ProviderRequestError
from .schemas import Analyze
from .workflows import performance


def build_celery(settings=None) -> Celery:
    cfg = settings or config()
    broker_url = (cfg.broker or "").strip()
    backend_url = (cfg.celery_result_backend or "").strip()
    options: dict = {
        "timezone": "UTC",
        "enable_utc": True,
        "task_serializer": "json",
        "accept_content": ["json"],
        "task_ignore_result": True,
        "task_acks_late": True,
        "worker_prefetch_multiplier": 1,
        "broker_connection_retry_on_startup": True,
        "broker_transport_options": {"socket_connect_timeout": 3, "socket_timeout": 5},
    }
    if broker_url.startswith("rediss://") and "ssl_cert_reqs=" not in broker_url:
        options["broker_use_ssl"] = {"ssl_cert_reqs": ssl.CERT_REQUIRED}
    if backend_url.startswith("rediss://") and "ssl_cert_reqs=" not in backend_url:
        options["redis_backend_use_ssl"] = {"ssl_cert_reqs": ssl.CERT_REQUIRED}

    app = Celery("study-case-manager", broker=broker_url or "memory://", backend=backend_url or None)
    app.conf.update(**options)
    return app


celery = build_celery()


def has_active_worker(timeout: float = 0.6) -> bool:
    broker_url = (config().broker or "").strip()
    if not broker_url.startswith(("redis://", "rediss://")):
        return False
    try:
        return bool(celery.control.inspect(timeout=timeout).ping())
    except Exception:
        return False


def _execute_analysis_locked(actor: Actor, payload: dict, identifier: UUID, *, raise_on_error: bool) -> dict | None:
    with database() as db:
        row = db.execute(
            """
            select status from public.ai_agent_runs where id=%s and user_id=%s and institution_id=%s for update
            """,
            (identifier, actor.user, actor.institution),
        ).fetchone()
        existing = db.execute(
            "select id,result from public.ai_analysis_results where institution_id=%s and run_id=%s",
            (actor.institution, identifier),
        ).fetchone()
    if not row:
        return None
    if existing:
        if row["status"] == "running":
            finish_run(actor, identifier, "completed", {"result_id": str(existing["id"])})
        return {"id": str(existing["id"]), **(existing["result"] or {})}
    if row["status"] != "running":
        return None
    usage = [0, 0]
    try:
        result = performance(actor, Analyze.model_validate(payload), identifier, usage)
        finish_run(
            actor,
            identifier,
            "completed",
            {"result_id": result["id"]},
            tuple(usage),
            [{"tool": "verified_academic_metrics", "count": result["analyzed"]}],
        )
        return result
    except HTTPException as exc:
        finish_run(actor, identifier, "failed", {"error": exc.detail}, tuple(usage))
        if raise_on_error:
            raise
        return None
    except ProviderRequestError as exc:
        finish_run(actor, identifier, "failed", {"error": str(exc)}, tuple(usage))
        if raise_on_error:
            raise HTTPException(502, str(exc)) from exc
        return None
    except Exception as exc:
        with database() as db:
            committed = db.execute(
                "select id,result from public.ai_analysis_results where institution_id=%s and run_id=%s",
                (actor.institution, identifier),
            ).fetchone()
        if committed:
            finish_run(actor, identifier, "completed", {"result_id": str(committed["id"])}, tuple(usage))
            return {"id": str(committed["id"]), **(committed["result"] or {})}
        detail = "The academic analysis failed. Check the cohort and AI configuration."
        finish_run(actor, identifier, "failed", {"error": detail}, tuple(usage))
        if raise_on_error:
            raise HTTPException(502, detail) from exc
        return None


def run_performance_inline(actor: Actor, payload: dict, identifier: UUID) -> dict:
    with database() as lock:
        claimed = lock.execute("select pg_try_advisory_lock(hashtextextended(%s,34)) as locked", (str(identifier),)).fetchone()
        if not claimed["locked"]:
            raise HTTPException(409, "This analysis is already running.")
        result = _execute_analysis_locked(actor, payload, identifier, raise_on_error=True)
    if not result:
        raise HTTPException(409, "This analysis could not be completed. Start a new request to retry.")
    return result


@celery.task(name="scm.delivery_tick")
def delivery_tick():
    # Acknowledge delivery ticks queued by older workers during the rollout.
    return None


@celery.task(name="scm.analyze")
def analyze_task(user_id, institution_id, payload, run_id):
    actor = lookup_actor(UUID(user_id))
    admin(actor)
    if str(actor.institution) != institution_id:
        return
    identifier = UUID(run_id)
    with database() as lock:
        claimed = lock.execute("select pg_try_advisory_lock(hashtextextended(%s,34)) as locked", (str(identifier),)).fetchone()
        if claimed["locked"]:
            _analyze_claimed(actor, payload, identifier)


def _analyze_claimed(actor, payload, identifier):
    _execute_analysis_locked(actor, payload, identifier, raise_on_error=False)

