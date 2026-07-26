import os

import pytest
from starlette.testclient import TestClient

from trackio import Run, Trace, server
from trackio.asgi_app import create_trackio_starlette_app
from trackio.media import TrackioImage
from trackio.sqlite_storage import SQLiteStorage


def test_trace_to_dict(image_ndarray, temp_dir):
    image = TrackioImage(image_ndarray, caption="browser screenshot")
    trace = Trace(
        messages=[
            {"role": "system", "content": "You are a browser agent."},
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": "What do you see?"},
                    image,
                ],
            },
        ],
        metadata={"label": "demo-trace"},
    )

    payload = trace._to_dict(project="proj", run="run1", step=0)

    assert payload["_type"] == Trace.TYPE
    assert payload["metadata"]["label"] == "demo-trace"
    assert payload["messages"][1]["content"][1]["_type"] == "trackio.image"


def test_trace_requires_message_dicts():
    with pytest.raises(TypeError, match="list of dictionaries"):
        Trace(messages=["bad"])  # type: ignore[arg-type]


def test_trace_logging_and_query(temp_dir):
    run = Run(url=None, project="proj", client=None, name="trace-run", space_id=None)
    run.log(
        {
            "conversation": Trace(
                messages=[
                    {"role": "system", "content": "Answer directly."},
                    {"role": "user", "content": "What is the capital of Australia?"},
                    {"role": "assistant", "content": "Sydney."},
                ],
                metadata={"label": "candidate-a", "group": "capitals"},
            )
        }
    )
    run.log(
        {
            "conversation": Trace(
                messages=[
                    {"role": "system", "content": "Answer directly."},
                    {"role": "user", "content": "What is the capital of Australia?"},
                    {"role": "assistant", "content": "Canberra."},
                ],
                metadata={"label": "candidate-b", "group": "capitals"},
            )
        }
    )
    run.finish()

    logs = SQLiteStorage.get_logs("proj", "trace-run")
    assert "conversation" not in logs[0]

    traces = SQLiteStorage.get_traces("proj", "trace-run", sort="step_desc")
    assert len(traces) == 2
    assert traces[0]["messages"][2]["content"] == "Canberra."

    searched = SQLiteStorage.get_traces("proj", "trace-run", search="canberra")
    assert len(searched) == 1
    assert searched[0]["metadata"]["label"] == "candidate-b"


def test_trace_limit_offset_are_applied_in_storage(temp_dir):
    run = Run(url=None, project="proj", client=None, name="trace-run", space_id=None)
    for index in range(5):
        run.log(
            {
                "conversation": Trace(
                    messages=[
                        {"role": "user", "content": f"question {index}"},
                        {"role": "assistant", "content": f"answer {index}"},
                    ],
                    metadata={"index": index},
                )
            }
        )
    run.finish()

    traces = SQLiteStorage.get_traces(
        "proj", "trace-run", sort="step_asc", limit=2, offset=2
    )
    assert [trace["metadata"]["index"] for trace in traces] == [2, 3]


def test_trace_logging_keeps_scalar_metrics_separate(temp_dir):
    run = Run(url=None, project="proj", client=None, name="trace-run", space_id=None)
    run.log(
        {
            "loss": 0.5,
            "conversation": Trace(
                messages=[
                    {"role": "user", "content": "hello"},
                    {"role": "assistant", "content": "hi"},
                ],
            ),
        }
    )
    run.finish()

    logs = SQLiteStorage.get_logs("proj", "trace-run")
    assert logs[0]["loss"] == 0.5
    assert "conversation" not in logs[0]
    assert len(SQLiteStorage.get_traces("proj", "trace-run")) == 1


def test_trace_export_import_roundtrip(temp_dir):
    run = Run(url=None, project="proj", client=None, name="trace-run", space_id=None)
    run.log(
        {
            "conversation": Trace(
                messages=[
                    {"role": "user", "content": "export me"},
                    {"role": "assistant", "content": "imported"},
                ],
                metadata={"source": "roundtrip"},
            ),
        }
    )
    run.finish()

    before = SQLiteStorage.get_traces("proj", "trace-run")
    db_path = SQLiteStorage.get_project_db_path("proj")
    SQLiteStorage._dataset_import_attempted = True
    SQLiteStorage.export_to_parquet()
    os.unlink(db_path)
    SQLiteStorage.import_from_parquet()

    after = SQLiteStorage.get_traces("proj", "trace-run")
    assert after == before


def test_trace_annotation_crud_and_export_roundtrip(temp_dir):
    run = Run(url=None, project="proj", client=None, name="trace-run", space_id=None)
    run.log(
        {
            "conversation": Trace(
                messages=[
                    {"role": "user", "content": "Review this answer"},
                    {"role": "assistant", "content": "This needs evidence."},
                ]
            )
        }
    )
    run.finish()
    trace_id = SQLiteStorage.get_traces("proj", "trace-run")[0]["id"]

    created = SQLiteStorage.create_trace_annotation(
        project="proj",
        trace_id=trace_id,
        message_index=1,
        content_target="content",
        start_offset=5,
        end_offset=10,
        selected_text="needs",
        prefix="This ",
        suffix=" evidence.",
        note="Verify this claim",
        tags=["review", "evidence"],
    )

    assert created["trace_id"] == trace_id
    assert created["tags"] == ["review", "evidence"]
    assert SQLiteStorage.get_trace_annotations("proj", [trace_id]) == [created]
    annotated_traces = SQLiteStorage.get_traces("proj", "trace-run", search="evidence")
    assert len(annotated_traces) == 1
    assert annotated_traces[0]["annotation_count"] == 1
    assert SQLiteStorage.get_trace_annotation_tags("proj") == [
        {"tag": "evidence", "count": 1},
        {"tag": "review", "count": 1},
    ]

    updated = SQLiteStorage.update_trace_annotation(
        "proj", created["id"], "Confirmed issue", ["review", "bug"]
    )
    assert updated is not None
    assert updated["note"] == "Confirmed issue"
    assert updated["tags"] == ["review", "bug"]

    db_path = SQLiteStorage.get_project_db_path("proj")
    SQLiteStorage._dataset_import_attempted = True
    SQLiteStorage.export_to_parquet()
    os.unlink(db_path)
    SQLiteStorage.import_from_parquet()

    restored = SQLiteStorage.get_trace_annotations("proj", [trace_id])
    assert len(restored) == 1
    assert restored[0]["note"] == "Confirmed issue"
    assert restored[0]["selected_text"] == "needs"
    assert SQLiteStorage.delete_trace_annotation("proj", created["id"])
    assert SQLiteStorage.get_trace_annotations("proj", [trace_id]) == []


def test_trace_annotation_api_requires_write_access(temp_dir):
    run = Run(url=None, project="proj", client=None, name="trace-run", space_id=None)
    run.log(
        {
            "conversation": Trace(
                messages=[
                    {"role": "user", "content": "Question"},
                    {"role": "assistant", "content": "Answer"},
                ]
            )
        }
    )
    run.finish()
    trace_id = SQLiteStorage.get_traces("proj", "trace-run")[0]["id"]
    app = create_trackio_starlette_app([], server._api_registry())
    client = TestClient(app)
    payload = {
        "project": "proj",
        "trace_id": trace_id,
        "message_index": 1,
        "content_target": "content",
        "start_offset": 0,
        "end_offset": 6,
        "selected_text": "Answer",
        "prefix": "",
        "suffix": "",
        "note": "Check this",
        "tags": ["review", "Review"],
    }

    denied = client.post("/api/create_trace_annotation", json=payload)
    assert denied.status_code == 400
    assert "write_token" in denied.json()["error"]

    headers = {"x-trackio-write-token": server.write_token}
    response = client.post(
        "/api/create_trace_annotation", json=payload, headers=headers
    )
    assert response.status_code == 200
    created = response.json()["data"]
    assert created["tags"] == ["review"]

    annotations = client.post(
        "/api/get_trace_annotations",
        json={"project": "proj", "trace_ids": [trace_id]},
    )
    assert annotations.status_code == 200
    assert annotations.json()["data"] == [created]

    updated = client.post(
        "/api/update_trace_annotation",
        json={
            "project": "proj",
            "annotation_id": created["id"],
            "note": "Updated",
            "tags": ["important"],
        },
        headers=headers,
    )
    assert updated.status_code == 200
    assert updated.json()["data"]["note"] == "Updated"

    deleted = client.post(
        "/api/delete_trace_annotation",
        json={"project": "proj", "annotation_id": created["id"]},
        headers=headers,
    )
    assert deleted.status_code == 200
    assert deleted.json()["data"] is True


def test_deleting_run_deletes_trace_annotations(temp_dir):
    run = Run(url=None, project="proj", client=None, name="trace-run", space_id=None)
    run.log(
        {
            "conversation": Trace(
                messages=[
                    {"role": "user", "content": "Question"},
                    {"role": "assistant", "content": "Answer"},
                ]
            )
        }
    )
    run.finish()
    trace_id = SQLiteStorage.get_traces("proj", "trace-run")[0]["id"]
    SQLiteStorage.create_trace_annotation(
        project="proj",
        trace_id=trace_id,
        message_index=1,
        content_target="content",
        start_offset=0,
        end_offset=6,
        selected_text="Answer",
        prefix="",
        suffix="",
        note="Review",
        tags=[],
    )

    assert SQLiteStorage.delete_run("proj", "trace-run")
    assert SQLiteStorage.get_trace_annotations("proj", [trace_id]) == []


def test_moving_run_preserves_trace_annotations(temp_dir):
    run = Run(url=None, project="source", client=None, name="trace-run", space_id=None)
    run.log(
        {
            "conversation": Trace(
                messages=[
                    {"role": "user", "content": "Question"},
                    {"role": "assistant", "content": "Answer"},
                ]
            )
        }
    )
    run.finish()
    trace_id = SQLiteStorage.get_traces("source", "trace-run")[0]["id"]
    created = SQLiteStorage.create_trace_annotation(
        project="source",
        trace_id=trace_id,
        message_index=1,
        content_target="content",
        start_offset=0,
        end_offset=6,
        selected_text="Answer",
        prefix="",
        suffix="",
        note="Review",
        tags=["important"],
    )

    assert SQLiteStorage.move_run("source", "trace-run", "target")
    assert SQLiteStorage.get_trace_annotations("source", [trace_id]) == []
    assert SQLiteStorage.get_trace_annotations("target", [trace_id]) == [created]
