from fastapi import APIRouter, Cookie, Response, status

from app.deps import CurrentUser, DbSession
from app.schemas import LoginRequest, RegisterRequest, TokenResponse, UserOut
from app.services import auth_api
from app.services.auth_service import create_token

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
async def register(payload: RegisterRequest, response: Response, db: DbSession):
    user = await auth_api.register_user(db, payload)
    auth_api.set_refresh_cookie(response, create_token(user.id, "refresh"))
    return auth_api.build_token_response(user)


@router.post("/login", response_model=TokenResponse)
async def login(payload: LoginRequest, response: Response, db: DbSession):
    user = await auth_api.authenticate_user(db, payload)
    auth_api.set_refresh_cookie(response, create_token(user.id, "refresh"))
    return auth_api.build_token_response(user)


@router.post("/refresh", response_model=TokenResponse)
async def refresh(
    response: Response,
    db: DbSession,
    refresh_token: str | None = Cookie(default=None, alias=auth_api.REFRESH_COOKIE_NAME),
):
    user = await auth_api.user_from_refresh_token(db, refresh_token)
    # 刷新时轮换 refresh token
    auth_api.set_refresh_cookie(response, create_token(user.id, "refresh"))
    return auth_api.build_token_response(user)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(response: Response):
    auth_api.clear_refresh_cookie(response)
    response.status_code = status.HTTP_204_NO_CONTENT
    return response


@router.get("/me", response_model=UserOut)
async def me(user: CurrentUser):
    return user
