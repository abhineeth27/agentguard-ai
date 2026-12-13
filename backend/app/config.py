from functools import lru_cache

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="AG_", env_file=".env", extra="ignore")

    database_url: str = "sqlite+aiosqlite:///./agentguard.db"
    jwt_secret: str = "local-demo-replace-this-5v4aa3d2f1c0"
    demo: bool = True
    cookie_secure: bool = False
    openai_url: str = ""
    openai_key: str = ""
    ollama_url: str = ""
    access_minutes: int = 15
    refresh_hours: int = 168

    @model_validator(mode="after")
    def validate_deployment(self):
        if not self.demo and (
            len(self.jwt_secret) < 32
            or self.jwt_secret.startswith("local-demo-")
            or not self.cookie_secure
        ):
            raise ValueError("Non-demo deployments require a private JWT secret and secure cookies")
        return self


@lru_cache
def settings():
    return Settings()
