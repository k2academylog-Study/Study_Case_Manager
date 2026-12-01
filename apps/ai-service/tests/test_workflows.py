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
