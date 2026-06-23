from __future__ import annotations

import json
from pathlib import Path

import pytest

from atomic_json import write_audit_report, write_json_atomic


def test_write_json_atomic_creates_file(tmp_path: Path) -> None:
    path = tmp_path / "state.json"
    payload = {"version": 1, "items": [1, 2]}
    write_json_atomic(path, payload)
    assert json.loads(path.read_text()) == payload


def test_write_json_atomic_no_tmp_leftover(tmp_path: Path) -> None:
    path = tmp_path / "state.json"
    write_json_atomic(path, {"ok": True})
    assert not path.with_suffix(path.suffix + ".tmp").exists()


def test_write_json_atomic_creates_parent_dirs(tmp_path: Path) -> None:
    path = tmp_path / "nested" / "deep" / "state.json"
    write_json_atomic(path, {"nested": True})
    assert path.exists()


def test_write_audit_report_timestamped_name(tmp_path: Path) -> None:
    report_path = write_audit_report(tmp_path, {"run_id": "daily-batch", "status": "success"})
    assert report_path.parent == tmp_path
    assert report_path.name.endswith("-daily-batch.json")
    assert report_path.name[:8].isdigit()


def test_write_json_atomic_overwrite(tmp_path: Path) -> None:
    path = tmp_path / "state.json"
    write_json_atomic(path, {"version": 1})
    write_json_atomic(path, {"version": 2})
    assert json.loads(path.read_text())["version"] == 2
