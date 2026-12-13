import asyncio
import hashlib
import secrets
import time
from datetime import UTC, timedelta
from urllib.parse import urlparse

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError

from .audit import record
from .config import settings
from .db import db
from .models import Refresh, User, identifier, now
from .schemas import Credentials

router = APIRouter(prefix="/auth", tags=["authentication"])
hasher = PasswordHasher()
dummy = hasher.hash(secrets.token_urlsafe(24))
bearer = HTTPBearer(auto_error=False)
COOKIE = "ag_refresh"
ISSUER = "agentguard"
attempts = {}
hash_workers = asyncio.Semaphore(2)


def trusted_origin(headers):
    origin = headers.get("origin")
    if origin is None:
        return True
    try:
        parsed = urlparse(origin)
    except ValueError:
        return False
    return parsed.scheme in {"http", "https"} and parsed.netloc == headers.get("host")


def check_origin(request):
    if not trusted_origin(request.headers):
        raise HTTPException(403, "Cross-origin session changes are denied.")


def digest(raw):
    return hashlib.sha256(raw.encode()).hexdigest()


def public(user):
    return {"id": user.id, "email": user.email, "role": user.role, "active": user.active}


def unauthorized():
    return HTTPException(401, "Sign in to continue.", headers={"WWW-Authenticate": "Bearer"})


def verify_password(encoded, password):
    try:
        return hasher.verify(encoded, password)
    except VerificationError:
        return False


def throttle(request, operation, maximum):
    timestamp = time.monotonic()
    if len(attempts) > 1024:
        for key, (_, expiry) in list(attempts.items()):
            if expiry <= timestamp:
                attempts.pop(key, None)
    key = (operation, request.client.host if request.client else "local")
    expiry = timestamp + 60
    if len(attempts) >= 4096 and key not in attempts:
        raise HTTPException(429, "Too many attempts. Try again shortly.")
    count, until = attempts.get(key, (0, expiry))
    if timestamp >= until:
        count, until = 0, expiry
    if count >= maximum:
        raise HTTPException(429, "Too many attempts. Try again shortly.")
    attempts[key] = (count + 1, until)


async def issue(session, user, response, family=None, expires=None):
    config = settings()
    raw = secrets.token_urlsafe(48)
    family = family or identifier()
    expires = expires or now() + timedelta(hours=config.refresh_hours)
    refresh = Refresh(user_id=user.id, digest=digest(raw), expires=expires, family=family)
    session.add(refresh)
    await session.flush()
    access = jwt.encode(
        {
            "sub": user.id,
            "sid": family,
            "iss": ISSUER,
            "aud": "agentguard-api",
            "iat": now(),
            "exp": now() + timedelta(minutes=config.access_minutes),
        },
        config.jwt_secret,
        algorithm="HS256",
    )
    response.set_cookie(
        COOKIE,
        raw,
        max_age=max(0, int((expires.replace(tzinfo=UTC) - now()).total_seconds())),
        httponly=True,
        samesite="strict",
        secure=config.cookie_secure,
        path="/api/auth",
    )
    response.headers["Cache-Control"] = "no-store"
    return {"access_token": access, "token_type": "bearer", "user": public(user)}


async def resolve(session, token):
    try:
        claims = jwt.decode(
            token,
            settings().jwt_secret,
            algorithms=["HS256"],
            issuer=ISSUER,
            audience="agentguard-api",
            options={"require": ["exp", "iat", "sub", "sid"]},
        )
    except jwt.InvalidTokenError as exc:
        raise unauthorized() from exc
    active_session = await session.scalar(
        select(Refresh.id)
        .where(
            Refresh.family == claims["sid"],
            Refresh.user_id == claims["sub"],
            Refresh.revoked.is_(False),
            Refresh.expires > now(),
        )
        .limit(1)
    )
    user = await session.get(User, claims["sub"])
    if not active_session or not user or not user.active:
        raise unauthorized()
    return user, claims


async def current(auth: HTTPAuthorizationCredentials | None = Depends(bearer), session=Depends(db)):
    if not auth:
        raise unauthorized()
    user, _ = await resolve(session, auth.credentials)
    return user


def roles(*allowed):
    async def authorize(user=Depends(current)):
        if user.role not in allowed:
            raise HTTPException(403, "Your role cannot perform this operation.")
        return user

    return authorize


admin = roles("ADMIN")
staff = roles("ADMIN", "SECURITY_ANALYST")


@router.post("/register", status_code=201)
async def register(payload: Credentials, request: Request, response: Response, session=Depends(db)):
    check_origin(request)
    throttle(request, "register", 10)
    if len(payload.password) < 12:
        raise HTTPException(422, "Use a password with at least 12 characters.")
    async with hash_workers:
        encoded = await asyncio.to_thread(hasher.hash, payload.password)
    user = User(email=payload.email, password_hash=encoded)
    session.add(user)
    try:
        await session.flush()
        record(session, "registration", user.id)
        result = await issue(session, user, response)
        await session.commit()
        return result
    except IntegrityError as exc:
        await session.rollback()
        raise HTTPException(409, "This address is already registered.") from exc


@router.post("/login")
async def login(payload: Credentials, request: Request, response: Response, session=Depends(db)):
    check_origin(request)
    throttle(request, "login", 30)
    user = await session.scalar(select(User).where(User.email == payload.email))
    async with hash_workers:
        valid = await asyncio.to_thread(
            verify_password, user.password_hash if user else dummy, payload.password
        )
    if not user or not valid or not user.active:
        record(session, "login_failed", severity="medium", decision="BLOCK")
        await session.commit()
        raise HTTPException(401, "Email or password is invalid.")
    record(session, "login", user.id, decision="ALLOW")
    result = await issue(session, user, response)
    await session.commit()
    return result


@router.post("/refresh")
async def refresh(request: Request, response: Response, session=Depends(db)):
    check_origin(request)
    raw = request.cookies.get(COOKIE)
    if not raw:
        raise unauthorized()
    query = (
        update(Refresh)
        .where(Refresh.digest == digest(raw), Refresh.revoked.is_(False), Refresh.expires > now())
        .values(revoked=True)
        .returning(Refresh)
    )
    previous = (await session.execute(query)).scalar_one_or_none()
    if not previous:
        raise unauthorized()
    user = await session.get(User, previous.user_id)
    if not user or not user.active:
        await session.commit()
        raise unauthorized()
    result = await issue(session, user, response, previous.family, previous.expires)
    record(session, "token_rotation", user.id)
    await session.commit()
    return result


@router.post("/logout", status_code=204)
async def logout(request: Request, response: Response, session=Depends(db)):
    check_origin(request)
    raw = request.cookies.get(COOKIE)
    token = (
        await session.scalar(select(Refresh).where(Refresh.digest == digest(raw))) if raw else None
    )
    if token:
        # Serialize with rotation on the token row and then revoke its full session lineage.
        await session.execute(update(Refresh).where(Refresh.id == token.id).values(revoked=True))
        await session.execute(
            update(Refresh).where(Refresh.family == token.family).values(revoked=True)
        )
        record(session, "logout", token.user_id)
        await session.commit()
    response.delete_cookie(
        COOKIE, path="/api/auth", secure=settings().cookie_secure, httponly=True, samesite="strict"
    )


@router.get("/me")
async def me(user=Depends(current)):
    return public(user)
