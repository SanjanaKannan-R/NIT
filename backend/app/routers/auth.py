from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import (
    create_access_token,
    get_client_ip,
    get_current_user,
    get_current_user_and_payload,
    hash_password,
    login_rate_limiter,
    record_audit,
    revoke_token,
    verify_password,
)
from app.config import settings
from app.database import get_db
from app.models import User
from app.schemas import ChangePasswordIn, LoginRequest, LoginResponse, UserOut

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/login", response_model=LoginResponse)
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    username = payload.username.strip()
    client_ip = get_client_ip(request)
    ip_key = f"ip:{client_ip}"
    acct_key = f"acct:{client_ip}:{username.lower()}"

    retry_ip = login_rate_limiter.check_and_record(
        ip_key, settings.login_rate_limit_attempts * 3, settings.login_rate_limit_window_seconds
    )
    retry_acct = login_rate_limiter.check_and_record(
        acct_key, settings.login_rate_limit_attempts, settings.login_rate_limit_window_seconds
    )
    retry = max(retry_ip, retry_acct)
    if retry > 0:
        record_audit(
            db,
            entity_type="AUTH",
            entity_id=0,
            action="LOGIN_RATE_LIMITED",
            user=None,
            fallback_username=username or "unknown",
            summary=f"Rate-limited login attempt for '{username}' from {client_ip}",
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many login attempts. Please wait before retrying.",
            headers={"Retry-After": str(retry)},
        )

    user = db.execute(
        select(User).where(User.username == username, User.is_active.is_(True))
    ).scalar_one_or_none()
    if not user or not verify_password(payload.password, user.password_hash):
        record_audit(
            db,
            entity_type="AUTH",
            entity_id=user.id if user else 0,
            action="LOGIN_FAILED",
            user=None,
            fallback_username=username or "unknown",
            summary=f"Failed login attempt for '{username}' from {client_ip}",
        )
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid username or password")

    login_rate_limiter.reset_key(acct_key)
    token = create_access_token(user)
    record_audit(
        db,
        entity_type="AUTH",
        entity_id=user.id,
        action="LOGIN_SUCCESS",
        user=user,
        summary=f"User '{user.username}' logged in from {client_ip}",
    )
    db.commit()
    return LoginResponse(access_token=token, user=UserOut.model_validate(user))


@router.post("/logout")
def logout(
    auth_ctx: tuple[User, dict] = Depends(get_current_user_and_payload),
    db: Session = Depends(get_db),
):
    user, payload = auth_ctx
    revoke_token(db, payload, user_id=user.id)
    record_audit(
        db,
        entity_type="AUTH",
        entity_id=user.id,
        action="LOGOUT",
        user=user,
        summary=f"User '{user.username}' logged out and token revoked",
    )
    db.commit()
    return {"status": "logged_out"}


@router.post("/change-password")
def change_password(
    payload: ChangePasswordIn,
    auth_ctx: tuple[User, dict] = Depends(get_current_user_and_payload),
    db: Session = Depends(get_db),
):
    user, token_payload = auth_ctx
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Current password is incorrect")
    if payload.new_password == payload.current_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="New password must differ from current password"
        )
    user.password_hash = hash_password(payload.new_password)
    revoke_token(db, token_payload, user_id=user.id)
    record_audit(
        db,
        entity_type="AUTH",
        entity_id=user.id,
        action="PASSWORD_CHANGE",
        user=user,
        summary=f"Password updated for '{user.username}' (session rotated)",
    )
    db.commit()
    new_token = create_access_token(user)
    return {"status": "password_updated", "access_token": new_token}


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    return UserOut.model_validate(user)
