from __future__ import annotations

import os
from dataclasses import dataclass
from datetime import timedelta
from functools import wraps
from typing import Callable, TypeVar

from flask import Flask, Response, abort, redirect, request, session, url_for

F = TypeVar("F", bound=Callable)


@dataclass
class AuthConfig:
    basic_users: dict[str, str]
    admin_users: set[str]
    protect_reads: bool
    creds_version: str
    login_endpoint: str = "login"


def _parse_users_env(env_value: str) -> dict[str, str]:
    users: dict[str, str] = {}
    if not env_value:
        return users
    for part in [p.strip() for p in env_value.split(",") if p.strip()]:
        if ":" in part:
            username, password = part.split(":", 1)
            users[username] = password
    return users


def _load_auth_config(
    *,
    users_env: str = "BASIC_AUTH_USERS",
    admin_env: str = "ADMIN_USERS",
    protect_reads_env: str = "PROTECT_READS",
) -> AuthConfig:
    basic_users = _parse_users_env(os.environ.get(users_env, ""))
    admin_users = set(u.strip() for u in os.environ.get(admin_env, "").split(",") if u.strip())
    protect_reads = os.environ.get(protect_reads_env, "false").lower() in ("1", "true", "yes")
    creds_version = str(
        hash("|".join(f"{u}:{basic_users[u]}" for u in sorted(basic_users.keys())))
    )
    return AuthConfig(
        basic_users=basic_users,
        admin_users=admin_users,
        protect_reads=protect_reads,
        creds_version=creds_version,
    )


def get_auth_config(app: Flask) -> AuthConfig:
    return app.extensions["flask_web_auth"]


def init_auth(
    app: Flask,
    *,
    secret_key_env: str = "SECRET_KEY",
    default_secret_key: str = "change-me-dev-secret",
    session_lifetime_days: int = 3650,
    users_env: str = "BASIC_AUTH_USERS",
    admin_env: str = "ADMIN_USERS",
    protect_reads_env: str = "PROTECT_READS",
    login_endpoint: str = "login",
) -> AuthConfig:
    app.secret_key = os.environ.get(secret_key_env, default_secret_key)
    app.permanent_session_lifetime = timedelta(days=session_lifetime_days)
    config = _load_auth_config(
        users_env=users_env,
        admin_env=admin_env,
        protect_reads_env=protect_reads_env,
    )
    config.login_endpoint = login_endpoint
    app.extensions["flask_web_auth"] = config
    return config


def refresh_auth_config(app: Flask, **kwargs) -> AuthConfig:
    config = _load_auth_config(**kwargs)
    config.login_endpoint = get_auth_config(app).login_endpoint
    app.extensions["flask_web_auth"] = config
    return config


def require_auth(require_admin: bool = False) -> Callable[[F], F]:
    def decorator(fn: F) -> F:
        @wraps(fn)
        def wrapper(*args, **kwargs):
            from flask import current_app

            config = get_auth_config(current_app)
            username = session.get("user")
            if session.get("creds_ver") != config.creds_version:
                session.clear()
                username = None

            if username and username in config.basic_users:
                if require_admin and username not in config.admin_users:
                    abort(403)
                return fn(*args, **kwargs)

            auth = request.authorization
            if (
                auth
                and auth.username in config.basic_users
                and config.basic_users.get(auth.username) == (auth.password or "")
            ):
                if require_admin and auth.username not in config.admin_users:
                    abort(403)
                session.permanent = True
                session["user"] = auth.username
                session["creds_ver"] = config.creds_version
                return fn(*args, **kwargs)

            if request.method == "GET":
                next_path = request.full_path if request.query_string else request.path
                return redirect(url_for(config.login_endpoint, next=next_path))
            return Response(
                "Authentication required",
                401,
                {"WWW-Authenticate": 'Basic realm="App"'},
            )

        return wrapper  # type: ignore[return-value]

    return decorator


def login_user(app: Flask, username: str) -> None:
    config = get_auth_config(app)
    session.permanent = True
    session["user"] = username
    session["creds_ver"] = config.creds_version


def logout_user() -> None:
    session.pop("user", None)
    session.pop("creds_ver", None)
