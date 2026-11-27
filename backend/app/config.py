from typing import Literal
from pydantic_settings import BaseSettings, SettingsConfigDict

DEV_DEFAULT_JWT_SECRET = "kaveri-snacks-dev-secret-key-change-in-production"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "Kaveri Snacks Order-to-Audit ERP"
    environment: Literal["development", "production", "test"] = "development"
    database_url: str = "sqlite:///./order_to_audit.db"
    jwt_secret: str = DEV_DEFAULT_JWT_SECRET
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 480  # 8 hours
    cors_origins: str = "http://127.0.0.1:5173,http://localhost:5173"
    enable_api_docs: bool = True

    # Rate limiting (login brute-force protection)
    login_rate_limit_attempts: int = 10
    login_rate_limit_window_seconds: int = 60

    # Factory / Legal entity profile (Tamil Nadu)
    factory_legal_name: str = "Kaveri Traditional Snacks Pvt. Ltd."
    factory_gstin: str = "33AABCK1234F1Z5"
    factory_state_name: str = "Tamil Nadu"
    factory_state_code: str = "33"
    factory_address: str = "Plot 14, SIDCO Industrial Estate, Thuvakudi, Tiruchirappalli, Tamil Nadu 620015"
    factory_phone: str = "+91 431 250 1122"
    factory_email: str = "accounts@kaverisnacks.in"

    # Default variance tolerance (3.00% = 300 bps)
    default_variance_tolerance_bps: int = 300

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    def validate_security_config(self) -> None:
        if self.environment == "production":
            if self.jwt_secret == DEV_DEFAULT_JWT_SECRET or len(self.jwt_secret) < 32:
                raise RuntimeError(
                    "Production startup blocked: JWT_SECRET must be set to a random secret of at least 32 characters."
                )


settings = Settings()
