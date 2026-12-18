"""Accounts, password hashing (PBKDF2-SHA256) and session tokens.

Two roles:
- developer: solar developers. Sensitive species locations are generalised to 10 km cells.
- authority: environmental authority staff. Exact data, verification and audit access.

Demo accounts are created on first start. Set ECOPARALLAX_DEVELOPER_PASSWORD and
ECOPARALLAX_AUTHORITY_PASSWORD (or create real users with the CLI) before deploying.
"""
from __future__ import annotations

import hashlib
import hmac
import os
import secrets

from .db import Database

ROLES = ("developer", "authority", "citizen")
SESSION_MAX_AGE = 12 * 3600
ITERATIONS = 200_000

DEMO_USERS = [
    ("developer@ecoparallax.app", "Solar developer (demo)", "developer", "ECOPARALLAX_DEVELOPER_PASSWORD", "developer-demo"),
    ("authority@ecoparallax.app", "Environmental authority (demo)", "authority", "ECOPARALLAX_AUTHORITY_PASSWORD", "authority-demo"),
    ("citizen@ecoparallax.app", "Citizen spotter (demo)", "citizen", "ECOPARALLAX_CITIZEN_PASSWORD", "citizen-demo"),
]


def hash_password(password: str, salt: str | None = None) -> tuple[str, str]:
    salt = salt or secrets.token_hex(16)
    h = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), ITERATIONS).hex()
    return salt, h


def create_user(db: Database, email: str, password: str, role: str, name: str = "") -> None:
    if role not in ROLES:
        raise ValueError(f"role must be one of {ROLES}")
    salt, h = hash_password(password)
    db.upsert_user(email.lower().strip(), name or email, role, salt, h)


def seed_demo_users(db: Database) -> None:
    for email, name, role, env, default in DEMO_USERS:
        if not db.user(email):
            create_user(db, email, os.environ.get(env, default), role, name)


def login(db: Database, email: str, password: str) -> tuple[str, dict] | None:
    u = db.user((email or "").lower().strip())
    if not u:
        hash_password(password or "x")  # constant-ish time
        return None
    _, h = hash_password(password or "", u["salt"])
    if not hmac.compare_digest(h, u["hash"]):
        return None
    token = secrets.token_urlsafe(32)
    db.add_session(token, u["email"])
    return token, {"email": u["email"], "name": u["name"], "role": u["role"]}


def user_for_token(db: Database, token: str | None) -> dict | None:
    if not token:
        return None
    u = db.session_user(token, SESSION_MAX_AGE)
    return {"email": u["email"], "name": u["name"], "role": u["role"]} if u else None
