from datetime import date
from types import SimpleNamespace
from uuid import uuid4

from fastapi.testclient import TestClient
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.types import Command

from app.communication import approval_workflow, normalized_contact, snapshot_hash, thread
from app.main import app
from app.tools import calculate_performance


def test_health_and_unauthorized_webhook(monkeypatch):
    monkeypatch.setenv("META_APP_SECRET","test-only-credential")
    from app.config import config
    config.cache_clear()
    with TestClient(app) as client:
        assert client.get("/health").status_code == 200
        assert client.post("/api/v1/webhooks/whatsapp",json={"entry":[]}).status_code == 403
        assert client.get("/api/v1/ai/assistant/conversations").status_code in (401,403,503)
    config.cache_clear()


def test_communication_handoff_opens_in_app_composer(monkeypatch):
    from app import main
    from app.schemas import AssistantQuery

    monkeypatch.setattr(main, "begin_run", lambda *_: ({"id": uuid4()}, True))
    monkeypatch.setattr(main, "finish_run", lambda *_: None)

    def run_handoff(_actor, request, _usage, handoff):
        result = handoff(SimpleNamespace(handoff="communication", tools=[]), [], request.question)
        return {"message": {"sources": [], "links": result["links"]}}

    monkeypatch.setattr(main, "assistant", run_handoff)
    result = main.chat(AssistantQuery(request_id=uuid4(), question="Email the staff a reminder."), None)
    assert result["message"]["links"] == [{"path": "/ai/communication", "label": "Open in-app messaging"}]


def test_external_communication_send_routes_and_schedule_are_retired():
    from app.worker import celery, delivery_tick

    with TestClient(app) as client:
        for path in ("draft", "send", "schedule", "retry"):
            assert client.post(f"/api/v1/ai/communication/{path}", json={}).status_code == 404
        assert client.post("/api/v1/internal/delivery-tick").status_code == 404
    assert "delivery-due" not in celery.conf.beat_schedule
    assert delivery_tick.run() is None


def test_approval_interrupt_and_exact_hash():
    campaign=uuid4()
    graph=approval_workflow(InMemorySaver())
    key=thread(campaign)
    checksum=snapshot_hash([{"recipient_key":campaign,"channel":"email","body":"Approved text"}])
    assert snapshot_hash([{"recipient_key":campaign,"channel":"email","body":"Edited text"}])!=checksum
    state=graph.invoke({"campaign_id":str(campaign),"content_hash":checksum},key)
    assert state["__interrupt__"]
    final=graph.invoke(Command(resume={"content_hash":checksum,"decision":"approved"}),key)
    assert final["decision"]=="approved"


def test_contact_parsing():
    assert normalized_contact("whatsapp","+91 (999) 888-7777")=="+919998887777"
    assert normalized_contact("whatsapp","123") is None
    assert normalized_contact("email"," M@example.test ")=="m@example.test"
    assert normalized_contact("email","two@example.test, three@example.test") is None


def test_missing_scores_are_not_zero_and_excused_sessions_excluded():
    student,session,assignment,batch,subject,exam=(uuid4() for _ in range(6))
    day=date(2026,11,1)
    result=calculate_performance({
        "settings":{"exclude_excused":True},"today":day,"to":day,
        "students":[{"id":student}],"subjects":[{"id":subject,"name":"Mathematics"}],
        "staff_assignments":[{"id":assignment,"subject_id":subject,"batch_id":batch}],
        "student_enrollments":[{"student_id":student,"batch_id":batch,"starts_on":day,"ends_on":None}],
        "class_sessions":[{"id":session,"date":day,"staff_assignment_id":assignment}],
        "attendance_records":[{"student_id":student,"session_id":session,"status":"excused"}],
        "assessments":[{"id":exam,"assessment_on":day,"max_marks":50}],
        "assessment_scores":[{"assessment_id":exam,"student_id":student,"status":"absent","marks":None}],
    })[str(student)]
    assert result["eligible_sessions"]==0
    assert result["attendance"] is None
    assert result["average_assessment"] is None
    assert result["flags"]==[]


def test_ai_tools_exclude_all_psychologist_tables():
    from app.tools import COLUMNS

    forbidden = {
        "psychologist_profiles",
        "psychologist_scope_assignments",
        "psychologist_student_assignments",
        "psychology_assessments",
        "psychology_assessment_sections",
        "psychology_monthly_ratings",
        "student_stress_assessments",
        "psychology_guidance_reports",
        "psychology_report_shares",
        "psychology_followups",
        "psychology_audit_logs",
    }
    assert set(COLUMNS.keys()).isdisjoint(forbidden)


def test_ai_assistant_refuses_psychologist_questions():
    from app.workflows import is_psychology_related_query

    assert is_psychology_related_query("What is the student's stress level?") is True
    assert is_psychology_related_query("Show me the psychologist guidance report for Aarav") is True
    assert is_psychology_related_query("Can I see the counselling notes and emotional well-being?") is True
    assert is_psychology_related_query("Which classes have low math attendance?") is False


def test_openai_base_url_validation_and_path_preservation(monkeypatch):
    from app.config import config

    cases = [
        ("", None, "Default OpenAI", None),
        ("https://provider.example/v1/", "https://provider.example/v1", "Custom OpenAI-Compatible Provider", None),
        ("https://provider.example/custom/gateway", "https://provider.example/custom/gateway", "Custom OpenAI-Compatible Provider", None),
        ("http://localhost:8080/v1", "http://localhost:8080/v1", "Custom OpenAI-Compatible Provider", None),
    ]
    for raw_url, expected_url, expected_provider, app_env in cases:
        monkeypatch.setenv("OPENAI_API_KEY", "test-provider-key")
        monkeypatch.setenv("OPENAI_BASE_URL", raw_url)
        monkeypatch.setenv("OPENAI_MODEL", "gpt-4o-mini")
        if app_env is None:
            monkeypatch.delenv("APP_ENV", raising=False)
            monkeypatch.delenv("VERCEL_ENV", raising=False)
            monkeypatch.delenv("NODE_ENV", raising=False)
        config.cache_clear()
        settings = config()
        assert settings.resolved_openai_base_url == expected_url
        assert settings.provider_type == expected_provider
        assert settings.model_ready is True

    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("OPENAI_BASE_URL", "http://localhost:8080/v1")
    config.cache_clear()
    settings = config()
    assert settings.base_url_error is not None
    assert "HTTPS" in settings.base_url_error
    assert settings.model_ready is False

    for invalid_url in (
        "http://remote-provider.example/v1",
        "https://user:secret@provider.example/v1",
        "https://provider.example/v1?api_key=leak",
    ):
        monkeypatch.delenv("APP_ENV", raising=False)
        monkeypatch.setenv("OPENAI_BASE_URL", invalid_url)
        config.cache_clear()
        assert config().base_url_error is not None
        assert config().model_ready is False

    monkeypatch.setenv("OPENAI_BASE_URL", "https://user:secret@provider.example/custom/v1?token=abc")
    config.cache_clear()
    assert config().sanitized_openai_base_url == "https://provider.example/custom/v1"
    config.cache_clear()


def test_centralized_llm_and_sdk_factories(monkeypatch):
    from app import model as model_module
    from app.config import config

    captured = {}

    class FakeChat:
        def __init__(self, **kwargs):
            captured["chat"] = kwargs

    class FakeSDK:
        def __init__(self, **kwargs):
            captured["sdk"] = kwargs

    class FakeAsyncSDK:
        def __init__(self, **kwargs):
            captured["async_sdk"] = kwargs

    monkeypatch.setattr(model_module, "ChatOpenAI", FakeChat)
    monkeypatch.setattr(model_module, "OpenAI", FakeSDK)
    monkeypatch.setattr(model_module, "AsyncOpenAI", FakeAsyncSDK)

    monkeypatch.setenv("OPENAI_API_KEY", "test-custom-key")
    monkeypatch.setenv("OPENAI_BASE_URL", "https://custom.provider.example/gateway")
    monkeypatch.setenv("OPENAI_MODEL", "provider/gpt-4o-mini")
    monkeypatch.setenv("AI_TIMEOUT_SECONDS", "30")
    config.cache_clear()

    model_module.get_chat_model()
    model_module.get_openai_client()
    model_module.get_async_openai_client()

    assert captured["chat"] == {
        "model": "provider/gpt-4o-mini",
        "api_key": "test-custom-key",
        "base_url": "https://custom.provider.example/gateway",
        "temperature": 0,
        "timeout": 30,
        "max_retries": 2,
    }
    assert captured["sdk"] == {
        "api_key": "test-custom-key",
        "base_url": "https://custom.provider.example/gateway",
        "timeout": 30,
        "max_retries": 2,
    }
    assert captured["async_sdk"] == captured["sdk"]

    monkeypatch.setenv("OPENAI_BASE_URL", "")
    monkeypatch.setenv("OPENAI_MODEL", "gpt-4o-mini")
    config.cache_clear()
    model_module.get_chat_model()
    model_module.get_openai_client()
    assert captured["chat"]["base_url"] is None
    assert captured["chat"]["model"] == "gpt-4o-mini"
    assert captured["sdk"]["base_url"] is None
    config.cache_clear()


def test_model_call_uses_centralized_factory_and_structured_output(monkeypatch):
    from pydantic import BaseModel
    from app import model as model_module
    from app.config import config

    class DemoSchema(BaseModel):
        answer: str

    recorded = {}

    class FakeRunnable:
        def invoke(self, messages):
            recorded["messages"] = messages
            return {
                "raw": SimpleNamespace(usage_metadata={"input_tokens": 21, "output_tokens": 9}),
                "parsing_error": None,
                "parsed": DemoSchema(answer="ok"),
            }

    class FakeChat:
        def __init__(self, **kwargs):
            recorded["init"] = kwargs

        def with_structured_output(self, schema, **kwargs):
            recorded["structured"] = (schema, kwargs)
            return FakeRunnable()

    monkeypatch.setattr(model_module, "ChatOpenAI", FakeChat)
    monkeypatch.setenv("OPENAI_API_KEY", "test-custom-key")
    monkeypatch.setenv("OPENAI_BASE_URL", "https://custom.provider.example/v1")
    monkeypatch.setenv("OPENAI_MODEL", "gpt-4o-mini")
    config.cache_clear()

    usage = [0, 0]
    parsed = model_module.model_call(DemoSchema, "Test prompt", {"synthetic": True}, usage)
    assert parsed.answer == "ok"
    assert usage == [21, 9]
    assert recorded["init"]["base_url"] == "https://custom.provider.example/v1"
    assert recorded["init"]["model"] == "gpt-4o-mini"
    assert recorded["structured"] == (DemoSchema, {"method": "function_calling", "include_raw": True})

    # Third-party gateway returning JSON inside message.content + token_usage fallback + json_schema fallback
    class ContentJsonRunnable:
        def invoke(self, _messages):
            return {
                "raw": SimpleNamespace(
                    content='```json\n{"answer": "from-content"}\n```',
                    tool_calls=[],
                    usage_metadata=None,
                    response_metadata={"token_usage": {"prompt_tokens": 11, "completion_tokens": 4}},
                ),
                "parsing_error": None,
                "parsed": None,
            }

    class JsonSchemaFallbackChat:
        def __init__(self, **kwargs):
            pass

        def with_structured_output(self, schema, **kwargs):
            if kwargs.get("method") == "function_calling":
                return ContentJsonRunnable()
            raise AssertionError("json_schema should not run when raw JSON content validates")

    monkeypatch.setattr(model_module, "ChatOpenAI", JsonSchemaFallbackChat)
    usage2 = [0, 0]
    assert model_module.model_call(DemoSchema, "Test prompt", {"synthetic": True}, usage2).answer == "from-content"
    assert usage2 == [11, 4]

    # When function_calling returns plain text, json_schema is tried on the same model before reporting exact failure
    methods_called = []

    class MultiMethodChat:
        def __init__(self, **kwargs):
            pass

        def with_structured_output(self, schema, **kwargs):
            method = kwargs.get("method")
            methods_called.append(method)
            if method == "function_calling":
                return SimpleNamespace(invoke=lambda _m: {
                    "raw": SimpleNamespace(content="plain text response", tool_calls=[], usage_metadata=None, response_metadata={}),
                    "parsing_error": None,
                    "parsed": None,
                })
            return SimpleNamespace(invoke=lambda _m: {
                "raw": SimpleNamespace(content="", tool_calls=[], usage_metadata={"input_tokens": 7, "output_tokens": 3}),
                "parsing_error": None,
                "parsed": DemoSchema(answer="from-json-schema"),
            })

    monkeypatch.setattr(model_module, "ChatOpenAI", MultiMethodChat)
    usage3 = [0, 0]
    assert model_module.model_call(DemoSchema, "Test prompt", {"synthetic": True}, usage3).answer == "from-json-schema"
    assert methods_called == ["function_calling", "json_schema"]
    assert usage3 == [7, 3]
    config.cache_clear()


def test_three_agents_preserve_workflows_with_custom_provider(monkeypatch):
    from app import communication as comm_module
    from app import model as model_module
    from app import workflows as wf_module
    from app.config import config
    from app.db import Actor
    from app.schemas import Analyze, AnalysisAnswer, AssistantAnswer, AssistantPlan, AssistantQuery, DraftContent, DraftIntent, DraftRequest, Finding

    student_id = uuid4()
    staff_id = uuid4()
    conv_id = uuid4()
    analysis_id = uuid4()
    run_id = uuid4()
    institution_id = uuid4()
    user_id = uuid4()
    actor = Actor(user=user_id, institution=institution_id, role="admin", staff_id=None)

    monkeypatch.setenv("OPENAI_API_KEY", "test-custom-key")
    monkeypatch.setenv("OPENAI_BASE_URL", "https://custom.provider.example/v1")
    monkeypatch.setenv("OPENAI_MODEL", "gpt-4o-mini")
    config.cache_clear()

    class FakeQueryResult:
        def __init__(self, one=None, all_rows=None):
            self._one = one
            self._all = all_rows or []

        def fetchone(self):
            return self._one

        def fetchall(self):
            return self._all

    class FakeDB:
        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

        def execute(self, sql, params=None):
            text = sql.lower()
            if "institution_settings" in text:
                return FakeQueryResult(one={"timezone": "Asia/Kolkata"})
            if "insert into public.ai_conversations" in text:
                return FakeQueryResult(one={"id": conv_id})
            if "insert into public.ai_messages" in text:
                return FakeQueryResult(one={"id": uuid4()})
            if "insert into public.ai_analysis_results" in text:
                return FakeQueryResult(one={"id": analysis_id})
            if "from public.staff" in text:
                return FakeQueryResult(all_rows=[{
                    "id": staff_id,
                    "active": True,
                    "email": "teacher@example.test",
                    "whatsapp": None,
                    "email_consent": True,
                    "whatsapp_consent": False,
                }])
            return FakeQueryResult()

    def fake_structured_invoke(schema, instructions, payload, usage):
        usage[0] += 10
        usage[1] += 5
        if schema is AssistantPlan:
            return AssistantPlan(tools=[], handoff="none")
        if schema is AssistantAnswer:
            return AssistantAnswer(body="Synthetic attendance rate is 92%.", source_tools=[], follow_up=[])
        if schema is AnalysisAnswer:
            return AnalysisAnswer(findings=[
                Finding(
                    student_id=student_id,
                    summary="Synthetic student shows low attendance indicator.",
                    recommendations=["Schedule guardian check-in."],
                    evidence_keys=["attendance"],
                )
            ])
        if schema is DraftIntent:
            return DraftIntent(selection="named", personalized=False)
        if schema is DraftContent:
            return DraftContent(subject="Attendance update", body="Please review attendance records.", template_variables=[])
        raise AssertionError(f"Unexpected schema {schema}")

    monkeypatch.setattr(wf_module, "database", lambda: FakeDB())
    monkeypatch.setattr(comm_module, "database", lambda: FakeDB())
    monkeypatch.setattr(wf_module, "model_call", fake_structured_invoke)
    monkeypatch.setattr(comm_module, "model_call", fake_structured_invoke)
    monkeypatch.setattr(model_module, "model_call", fake_structured_invoke)

    # 1. Academic Assistant
    usage_a = [0, 0]
    res_a = wf_module.assistant(actor, AssistantQuery(request_id=uuid4(), question="What is the synthetic class attendance?"), usage_a, lambda *_: {})
    assert res_a["message"]["body"] == "Synthetic attendance rate is 92%."
    assert usage_a == [20, 10]

    # 2. Student Performance Analysis
    monkeypatch.setattr(wf_module, "load_bundle", lambda *_: {"students": [{"id": student_id}], "from": date(2026, 11, 1), "to": date(2026, 11, 30)})
    monkeypatch.setattr(wf_module, "calculate_performance", lambda *_: {
        str(student_id): {"attendance": 62.0, "average_assessment": 74.0, "flags": ["low_attendance"]}
    })
    usage_p = [0, 0]
    res_p = wf_module.performance(actor, Analyze(request_id=uuid4()), run_id, usage_p)
    assert res_p["analyzed"] == 1
    assert res_p["findings"][0]["student_id"] == str(student_id)
    assert usage_p == [10, 5]

    # 3. Communication Agent
    monkeypatch.setattr(comm_module, "selection", lambda *_: ([staff_id], {}, False))
    monkeypatch.setattr(comm_module, "read_template", lambda *_: None)
    usage_c = [0, 0]
    checksum = comm_module.create_draft(actor, DraftRequest(request_id=uuid4(), command="Notify selected teacher", channel="email", staff_ids=[staff_id]), run_id, usage_c)
    assert isinstance(checksum, str) and len(checksum) == 64
    assert usage_c == [20, 10]
    config.cache_clear()


def test_integration_health_check_verify_and_error_handling(monkeypatch):
    from openai import APITimeoutError
    from app import main as main_module
    from app import model as model_module
    from app.config import config
    from app.db import Actor, authorize

    monkeypatch.setenv("OPENAI_API_KEY", "sk-secret-do-not-expose-123456")
    monkeypatch.setenv("OPENAI_BASE_URL", "https://user:pass@custom.provider.example/gateway/v1?secret=xyz")
    monkeypatch.setenv("OPENAI_MODEL", "gpt-4o-mini")
    config.cache_clear()

    # Invalid URL with credentials is blocked before making network calls and sanitized cleanly
    admin_actor = Actor(user=uuid4(), institution=uuid4(), role="admin", staff_id=None)
    app.dependency_overrides[authorize] = lambda: admin_actor
    try:
        with TestClient(app) as client:
            resp = client.get("/api/v1/ai/integrations?verify=true")
            assert resp.status_code == 200
            data = resp.json()
            assert data["provider_type"] == "Custom OpenAI-Compatible Provider"
            assert data["base_url"] == "https://custom.provider.example/gateway/v1"
            assert data["connection_status"] == "error"
            assert data["error_code"] == "invalid_base_url"
            assert "sk-secret" not in str(data)

        monkeypatch.setenv("OPENAI_BASE_URL", "https://custom.provider.example/gateway/v1")
        config.cache_clear()

        def make_fake_client(handler):
            class FakeCompletions:
                def create(self, **kwargs):
                    return handler(kwargs)

            return SimpleNamespace(chat=SimpleNamespace(completions=FakeCompletions()))

        # Success: minimal completion + tool calling probe pass without calling /models
        calls = []

        def success_handler(kwargs):
            calls.append(kwargs)
            if "tools" in kwargs:
                tc = SimpleNamespace(function=SimpleNamespace(name="health_check_probe", arguments='{"ok": true}'))
                return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(tool_calls=[tc]))])
            return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content="OK"))])

        monkeypatch.setattr(model_module, "get_openai_client", lambda **_: make_fake_client(success_handler))
        with TestClient(app) as client:
            ok_data = client.get("/api/v1/ai/integrations?verify=true").json()
        assert len(calls) == 2
        assert ok_data["provider_type"] == "Custom OpenAI-Compatible Provider"
        assert ok_data["base_url"] == "https://custom.provider.example/gateway/v1"
        assert ok_data["configured_model"] == "gpt-4o-mini"
        assert ok_data["api_key_configured"] is True
        assert ok_data["connection_status"] == "connected"
        assert ok_data["model_available"] is True
        assert ok_data["tool_calling_supported"] is True
        assert ok_data["structured_output_supported"] is True
        assert ok_data["latency_ms"] >= 1
        assert ok_data["last_success_at"] is not None
        assert "sk-secret" not in str(ok_data)

        # HTTP status error handling + timeout + unsupported tool calling + invalid structured output
        class FakeStatusError(Exception):
            def __init__(self, status_code):
                super().__init__(f"status {status_code}")
                self.status_code = status_code

        for status_code, expected_code in (
            (401, "invalid_api_key"),
            (403, "permission_denied"),
            (404, "not_found"),
            (429, "rate_limit_or_credits"),
            (500, "provider_server_error"),
            (502, "provider_server_error"),
            (503, "provider_server_error"),
        ):
            def fail_handler(_kwargs, sc=status_code):
                raise FakeStatusError(sc)

            monkeypatch.setattr(model_module, "get_openai_client", lambda **_: make_fake_client(fail_handler))
            res = model_module.check_provider_connection(verify=True)
            assert res["connection_status"] == "error"
            assert res["error_code"] == expected_code
            assert res["last_success_at"] == ok_data["last_success_at"]
            assert "sk-secret" not in str(res)

        def timeout_handler(_kwargs):
            raise APITimeoutError(request=None)

        monkeypatch.setattr(model_module, "get_openai_client", lambda **_: make_fake_client(timeout_handler))
        res_timeout = model_module.check_provider_connection(verify=True)
        assert res_timeout["error_code"] == "timeout"

        def no_tools_handler(kwargs):
            if "tools" in kwargs:
                raise FakeStatusError(400)
            return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content="OK"))])

        monkeypatch.setattr(model_module, "get_openai_client", lambda **_: make_fake_client(no_tools_handler))
        res_notools = model_module.check_provider_connection(verify=True)
        assert res_notools["model_available"] is True
        assert res_notools["tool_calling_supported"] is False
        assert res_notools["error_code"] == "unsupported_tool_calling"

        def bad_json_tool_handler(kwargs):
            if "tools" in kwargs:
                tc = SimpleNamespace(function=SimpleNamespace(name="health_check_probe", arguments="not-json"))
                return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(tool_calls=[tc]))])
            return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content="OK"))])

        monkeypatch.setattr(model_module, "get_openai_client", lambda **_: make_fake_client(bad_json_tool_handler))
        res_badjson = model_module.check_provider_connection(verify=True)
        assert res_badjson["model_available"] is True
        assert res_badjson["structured_output_supported"] is False
        assert res_badjson["error_code"] == "unsupported_structured_output"

        monkeypatch.setattr(main_module, "begin_run", lambda *_: ({"id": uuid4()}, True))
        monkeypatch.setattr(main_module, "finish_run", lambda *_: None)

        def fail_assistant(*_):
            raise model_module.ProviderRequestError("Rate limit exceeded or insufficient provider credits (429).")

        monkeypatch.setattr(main_module, "assistant", fail_assistant)
        with TestClient(app) as client:
            chat_err = client.post(
                "/api/v1/ai/assistant/chat",
                json={"request_id": str(uuid4()), "question": "Show attendance summary"},
            )
        assert chat_err.status_code == 502
        assert "429" in chat_err.json()["detail"]

        # Celery broker & backend support rediss:// URLs cleanly without requiring manual ssl_cert_reqs query params
        from app.worker import build_celery
        monkeypatch.setenv("REDIS_URL", "rediss://default:test-pass@example.upstash.io:6379/0")
        monkeypatch.setenv("CELERY_RESULT_BACKEND", "rediss://default:test-pass@example.upstash.io:6379/0")
        config.cache_clear()
        tls_app = build_celery(config())
        assert tls_app.conf.broker_use_ssl is not None
        assert tls_app.conf.redis_backend_use_ssl is not None
        assert type(tls_app.backend).__name__ == "RedisBackend"

        # Performance analysis runs inline when no Celery worker is online and queues when active
        run_id = uuid4()
        result_id = str(uuid4())
        inline_result = {
            "id": result_id,
            "analyzed": 2,
            "average_attendance": 88.0,
            "average_assessment": 79.0,
            "findings": [],
            "missing": [],
            "evidence": {},
            "period": {"from": "2026-11-01", "to": "2026-11-30"},
        }
        monkeypatch.setattr(main_module, "begin_run", lambda *_: ({"id": run_id, "status": "running", "details": {}}, True))
        monkeypatch.setattr(main_module, "has_active_worker", lambda: False)
        monkeypatch.setattr(main_module, "run_performance_inline", lambda *_: inline_result)
        with TestClient(app) as client:
            inline_resp = client.post("/api/v1/ai/performance/analyze", json={"request_id": str(uuid4())})
        assert inline_resp.status_code == 202
        inline_json = inline_resp.json()
        assert inline_json["status"] == "completed"
        assert inline_json["details"] == {"result_id": result_id}
        assert inline_json["result"]["id"] == result_id

        delayed = []
        monkeypatch.setattr(main_module, "has_active_worker", lambda: True)
        monkeypatch.setattr(main_module.analyze_task, "delay", lambda *args: delayed.append(args))
        with TestClient(app) as client:
            queued_resp = client.post("/api/v1/ai/performance/analyze", json={"request_id": str(uuid4())})
        assert queued_resp.status_code == 202
        assert queued_resp.json()["status"] == "running"
        assert "result" not in queued_resp.json()
        assert len(delayed) == 1
    finally:
        app.dependency_overrides.clear()
        config.cache_clear()
