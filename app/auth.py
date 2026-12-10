import hashlib
import hmac
import secrets
from dataclasses import dataclass
from typing import Annotated

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response

from .db import DB
from .models import LoginInput, RegisterInput

router = APIRouter(prefix="/api")
passwords = PasswordHasher()
COOKIE = "avtoto_session"
SESSION_SECONDS = 14 * 24 * 60 * 60


def digest(value: str) -> bytes:
    return hashlib.sha256(value.encode("utf-8")).digest()


def csrf_for(token: str) -> str:
    return hmac.digest(token.encode("utf-8"), b"avtoto-csrf-v1", "sha256").hex()


@dataclass(frozen=True)
class Session:
    user_id: int
    email: str
    token: str

    def public(self) -> dict:
        return {"email": self.email, "csrf": csrf_for(self.token)}


def get_session(request: Request, db: DB) -> Session:
    token = request.cookies.get(COOKIE, "")
    if len(token) != 43:
        raise HTTPException(401, "Войдите в аккаунт")
    row = db.execute(
        "SELECT u.id, u.email FROM sessions s JOIN users u ON u.id = s.user_id "
        "WHERE s.token_hash = %s AND s.expires_at > now()",
        (digest(token),),
    ).fetchone()
    if not row:
        raise HTTPException(401, "Войдите в аккаунт")
    return Session(row["id"], row["email"], token)


CurrentSession = Annotated[Session, Depends(get_session)]


def require_csrf(
    session: CurrentSession, x_csrf_token: Annotated[str, Header()] = ""
) -> Session:
    if not hmac.compare_digest(x_csrf_token.encode("utf-8"), csrf_for(session.token).encode("ascii")):
        raise HTTPException(403, "Обновите страницу и повторите действие")
    return session


WritingSession = Annotated[Session, Depends(require_csrf)]


def require_same_site_request(x_avtoto_request: Annotated[str, Header()] = "") -> None:
    # Cross-origin browser requests cannot add this header without a CORS preflight.
    if x_avtoto_request != "1":
        raise HTTPException(403, "Откройте форму на сайте АвтоТО")


def start_session(request: Request, response: Response, db: DB, user: dict) -> dict:
    previous = request.cookies.get(COOKIE, "")
    if len(previous) == 43:
        db.execute(
            "DELETE FROM sessions WHERE token_hash = %s AND user_id = %s",
            (digest(previous), user["id"]),
        )
    db.execute("DELETE FROM sessions WHERE expires_at <= now()")
    token = secrets.token_urlsafe(32)
    db.execute(
        "INSERT INTO sessions (token_hash, user_id, expires_at) "
        "VALUES (%s, %s, now() + make_interval(secs => %s))",
        (digest(token), user["id"], SESSION_SECONDS),
    )
    response.set_cookie(
        COOKIE, token, max_age=SESSION_SECONDS, httponly=True,
        samesite="lax", secure=request.app.state.secure_cookie,
    )
    return Session(user["id"], user["email"], token).public()


@router.post("/register", status_code=201, dependencies=[Depends(require_same_site_request)])
def register(body: RegisterInput, request: Request, response: Response, db: DB):
    user = db.execute(
        "INSERT INTO users (email, password_hash) VALUES (%s, %s) "
        "ON CONFLICT (email) DO NOTHING RETURNING id, email",
        (body.email.casefold(), passwords.hash(body.password)),
    ).fetchone()
    if not user:
        raise HTTPException(409, "Аккаунт с таким email уже существует")
    return start_session(request, response, db, user)


@router.post("/login", dependencies=[Depends(require_same_site_request)])
def login(body: LoginInput, request: Request, response: Response, db: DB):
    email = body.email.casefold()
    email_hash = digest(email)
    db.execute("DELETE FROM login_attempts WHERE window_start < now() - interval '1 day'")
    attempt = db.execute(
        """
        INSERT INTO login_attempts (email_hash, attempts) VALUES (%s, 1)
        ON CONFLICT (email_hash) DO UPDATE SET
            attempts = CASE WHEN login_attempts.window_start > now() - interval '15 minutes'
                            THEN login_attempts.attempts + 1 ELSE 1 END,
            window_start = CASE WHEN login_attempts.window_start > now() - interval '15 minutes'
                                THEN login_attempts.window_start ELSE now() END
        RETURNING attempts
        """,
        (email_hash,),
    ).fetchone()
    # Keep a failed attempt even when the authentication request rolls back.
    db.commit()
    if attempt["attempts"] > 8:
        raise HTTPException(429, "Слишком много попыток. Попробуйте позже")

    user = db.execute(
        "SELECT id, email, password_hash FROM users WHERE email = %s", (email,)
    ).fetchone()
    stored_hash = user["password_hash"] if user else request.app.state.dummy_hash
    try:
        valid = passwords.verify(stored_hash, body.password)
    except VerifyMismatchError:
        valid = False
    if not user or not valid:
        raise HTTPException(401, "Неверный email или пароль")
    db.execute("DELETE FROM login_attempts WHERE email_hash = %s", (email_hash,))
    return start_session(request, response, db, user)


@router.get("/session")
def session_info(session: CurrentSession):
    return session.public()


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response, session: WritingSession, db: DB):
    db.execute("DELETE FROM sessions WHERE token_hash = %s", (digest(session.token),))
    response.delete_cookie(
        COOKIE, httponly=True, samesite="lax", secure=request.app.state.secure_cookie,
    )
