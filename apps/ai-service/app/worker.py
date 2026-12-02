import ssl
from uuid import UUID

from celery import Celery

from .config import config
from .db import admin, database, finish_run, lookup_actor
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
        "broker_transport_options": {"socket_connect_timeout": 5, "socket_timeout": 10},
    }
    if broker_url.startswith("rediss://") and "ssl_cert_reqs=" not in broker_url:
        options["broker_use_ssl"] = {"ssl_cert_reqs": ssl.CERT_REQUIRED}
    if backend_url.startswith("rediss://") and "ssl_cert_reqs=" not in backend_url:
        options["redis_backend_use_ssl"] = {"ssl_cert_reqs": ssl.CERT_REQUIRED}

    app = Celery("study-case-manager", broker=broker_url or "memory://", backend=backend_url or None)
    app.conf.update(**options)
    return app


celery = build_celery()


@celery.task(name="scm.delivery_tick")
def delivery_tick():
    # Acknowledge delivery ticks queued by older workers during the rollout.
    return None


@celery.task(name="scm.analyze")
def analyze_task(user_id, institution_id, payload, run_id):
    actor=lookup_actor(UUID(user_id))
    admin(actor)
    if str(actor.institution)!=institution_id:
        return
    identifier=UUID(run_id)
    with database() as lock:
        claimed=lock.execute("select pg_try_advisory_lock(hashtextextended(%s,34)) as locked",(str(identifier),)).fetchone()
        if claimed["locked"]:
            _analyze_claimed(actor,payload,identifier)


def _analyze_claimed(actor,payload,identifier):
    with database() as db:
        row=db.execute("""
            select status from public.ai_agent_runs where id=%s and user_id=%s and institution_id=%s for update
        """,(identifier,actor.user,actor.institution)).fetchone()
        existing=db.execute("select id from public.ai_analysis_results where institution_id=%s and run_id=%s",
                            (actor.institution,identifier)).fetchone()
    if not row or row["status"]!="running":
        return
    usage=[0,0]
    try:
        if existing:
            finish_run(actor,identifier,"completed",{"result_id":str(existing["id"])})
            return
        result=performance(actor,Analyze.model_validate(payload),identifier,usage)
        finish_run(actor,identifier,"completed",{"result_id":result["id"]},tuple(usage),
                   [{"tool":"verified_academic_metrics","count":result["analyzed"]}])
    except Exception:
        with database() as db:
            committed=db.execute("select id from public.ai_analysis_results where institution_id=%s and run_id=%s",
                                 (actor.institution,identifier)).fetchone()
        if committed:
            finish_run(actor,identifier,"completed",{"result_id":str(committed["id"])},tuple(usage))
        else:
            finish_run(actor,identifier,"failed",{"error":"The academic analysis failed. Check the cohort and AI configuration."},tuple(usage))

