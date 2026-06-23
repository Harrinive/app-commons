from __future__ import annotations

import os

import pytest
from flask import Flask, render_template, session

from flask_web_auth import get_auth_config, init_auth, refresh_auth_config, require_auth


@pytest.fixture()
def app() -> Flask:
    os.environ["BASIC_AUTH_USERS"] = "admin:secret,user:pass"
    os.environ["ADMIN_USERS"] = "admin"
    app = Flask(__name__, template_folder="templates")
    init_auth(app)

    @app.route("/login", endpoint="login")
    def login():
        return "login"

    @app.route("/protected")
    @require_auth()
    def protected():
        return "protected"

    @app.route("/admin")
    @require_auth(require_admin=True)
    def admin_only():
        return "admin"

    @app.route("/child")
    def child_template():
        return render_template("child.html")

    return app


def _login_session(client, app: Flask, username: str) -> None:
    config = get_auth_config(app)
    with client.session_transaction() as sess:
        sess["user"] = username
        sess["creds_ver"] = config.creds_version
        sess.permanent = True


def test_session_login_allows_access(app: Flask) -> None:
    client = app.test_client()
    _login_session(client, app, "user")
    resp = client.get("/protected")
    assert resp.status_code == 200
    assert resp.data == b"protected"


def test_creds_version_bump_forces_reauth(app: Flask) -> None:
    client = app.test_client()
    _login_session(client, app, "user")
    os.environ["BASIC_AUTH_USERS"] = "admin:secret,user:newpass"
    refresh_auth_config(app)
    resp = client.get("/protected")
    assert resp.status_code == 302
    assert "/login" in resp.headers["Location"]


def test_admin_required_returns_403(app: Flask) -> None:
    client = app.test_client()
    _login_session(client, app, "user")
    resp = client.get("/admin")
    assert resp.status_code == 403


def test_basic_auth_header_works(app: Flask) -> None:
    client = app.test_client()
    resp = client.get("/protected", auth=("user", "pass"))
    assert resp.status_code == 200


def test_unauthenticated_redirects_to_login(app: Flask) -> None:
    client = app.test_client()
    resp = client.get("/protected")
    assert resp.status_code == 302
    assert "/login" in resp.headers["Location"]


def test_base_template_renders() -> None:
    import flask_web_auth
    from jinja2 import Environment, FileSystemLoader

    pkg_dir = os.path.join(os.path.dirname(flask_web_auth.__file__), "templates")
    env = Environment(loader=FileSystemLoader(pkg_dir))
    html = env.get_template("base.html").render(theme="cycloud")
    assert 'data-theme="cycloud"' in html
    assert "container" in html
