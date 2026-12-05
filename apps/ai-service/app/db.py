import base64
import hashlib
import hmac
import json
import time
from contextlib import contextmanager
from dataclasses import dataclass
from hmac import compare_digest
from uuid import UUID

import psycopg
from fastapi import Header, HTTPException
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from .config import config


@dataclass(frozen=True)
class Actor:
    user: UUID
    institution: UUID
    role: str
    staff_id: UUID | None
    token: str = ""


@contextmanager
def database():
    if not config().database_url:
        raise HTTPException(503, "Database access is awaiting configuration.")
    with psycopg.connect(config().database_url, row_factory=dict_row, connect_timeout=5) as connection:
        yield connection


def _b64url_decode(segment: str) -> bytes:
    padding = "=" * ((4 - len(segment) % 4) % 4)
    return base64.urlsafe_b64decode(segment + padding)


def _verify_hs256_jwt(token: str, secret: str) -> dict:
    parts = token.split(".")
    if len(parts) != 3:
        raise HTTPException(401, "Invalid authentication token.")
    header_part, payload_part, sig_part = parts
    try:
        header = json.loads(_b64url_decode(header_part).decode("utf-8"))
        if header.get("alg") != "HS256":
            raise HTTPException(401, "Unsupported token algorithm.")
        signing_input = f"{header_part}.{payload_part}".encode("utf-8")
        expected_sig = hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
        actual_sig = _b64url_decode(sig_part)
        if not compare_digest(expected_sig, actual_sig):
            raise HTTPException(401, "Invalid session signature.")
        claims = json.loads(_b64url_decode(payload_part).decode("utf-8"))
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(401, "The institutional session token is invalid.") from exc

    exp = claims.get("exp")
    if not isinstance(exp, (int, float)) or exp <= time.time():
        raise HTTPException(401, "The institutional session has expired.")
    return claims


async def authorize(authorization: str = Header(default=""), x_internal_secret: str = Header(default="")):
    settings = config()
    if not settings.internal_api_secret or not settings.auth_secret:
        raise HTTPException(503, "Service authentication is awaiting configuration.")
    if not compare_digest(settings.internal_api_secret, x_internal_secret):
        raise HTTPException(403, "Service authentication failed.")
    prefix, _, token = authorization.partition(" ")
    if prefix.lower() != "bearer" or not token:
        raise HTTPException(401, "A valid session access token is required.")
    claims = _verify_hs256_jwt(token, settings.auth_secret)
    try:
        user_id = UUID(str(claims["sub"]))
    except (KeyError, ValueError) as exc:
        raise HTTPException(401, "Invalid session subject.") from exc
    return lookup_actor(user_id, token)


def lookup_actor(user: UUID, token: str = "") -> Actor:
    with database() as db:
        row = db.execute("""
            SELECT p.institution_id, p.staff_id, r.role
            FROM public.profiles p JOIN public.user_roles r ON r.profile_id=p.id
            LEFT JOIN public.staff s ON s.id=p.staff_id
            WHERE p.user_id=%s AND p.active AND (r.role='admin' OR s.active)
        """, (user,)).fetchone()
    if not row:
        raise HTTPException(403, "Institutional membership is unavailable.")
    if row["role"] == "psychologist":
        raise HTTPException(403, "AI agents do not access psychologist accounts or confidential counselling workflows.")
    return Actor(user, row["institution_id"], row["role"], row["staff_id"], token)


def admin(actor: Actor):
    if actor.role != "admin":
        raise HTTPException(403, "Administrator access is required.")


def begin_run(actor: Actor, agent: str, request_id: UUID) -> tuple[dict, bool]:
    settings = config()
    if not settings.model_ready:
        detail = settings.base_url_error or "Configured AI model is awaiting configuration."
        raise HTTPException(503, detail)
    with database() as db:
        db.execute("select pg_advisory_xact_lock(hashtextextended(%s,21))", (str(actor.user),))
        previous = db.execute("""
            select id,status,details from public.ai_agent_runs where institution_id=%s and user_id=%s and agent=%s and request_id=%s
        """, (actor.institution, actor.user, agent, request_id)).fetchone()
        if previous:
            return previous, False
        rule = db.execute("select ai_enabled,ai_daily_limit from public.institution_settings where institution_id=%s", (actor.institution,)).fetchone()
        if not rule or not rule["ai_enabled"]:
            raise HTTPException(403, "AI agents are disabled for this institution.")
        if actor.role == "staff" and agent == "assistant":
            permission = db.execute("select enabled from public.role_permissions where institution_id=%s and role='staff' and permission='academic_assistant'",
                                    (actor.institution,)).fetchone()
            if permission and not permission["enabled"]:
                raise HTTPException(403, "The institution has disabled the staff academic assistant.")
        count = db.execute("""
            select count(*) n from public.ai_agent_runs where institution_id=%s and user_id=%s
            and created_at>=now()-interval '1 day'
        """, (actor.institution, actor.user)).fetchone()["n"]
        if count >= rule["ai_daily_limit"]:
            raise HTTPException(429, "The institution’s daily AI request limit has been reached.")
        row = db.execute("""
            insert into public.ai_agent_runs(institution_id,user_id,agent,status,request_id)
            values(%s,%s,%s,'running',%s) returning id,status,details
        """, (actor.institution, actor.user, agent, request_id)).fetchone()
        return row, True


def finish_run(actor: Actor, run_id: UUID, state: str, details: dict, usage: tuple[int, int] = (0, 0), tools: list[dict] | None = None):
    with database() as db:
        db.execute("""
            update public.ai_agent_runs set status=%s,details=%s where institution_id=%s and user_id=%s and id=%s
        """, (state, Jsonb(details), actor.institution, actor.user, run_id))
        if any(usage):
            ins, outs = usage
            settings = config()
            cost = (ins * settings.ai_input_usd_per_million + outs * settings.ai_output_usd_per_million) / 1_000_000
            db.execute("""
                insert into public.ai_usage_logs(institution_id,run_id,user_id,model,input_tokens,output_tokens,estimated_usd)
                values(%s,%s,%s,%s,%s,%s,%s)
            """, (actor.institution, run_id, actor.user, settings.configured_model, ins, outs, cost))
        for tool in tools or []:
            db.execute("""
                insert into public.ai_tool_execution_logs(institution_id,run_id,tool,result_count,status)
                values(%s,%s,%s,%s,'completed')
            """, (actor.institution, run_id, tool["tool"], tool["count"]))

