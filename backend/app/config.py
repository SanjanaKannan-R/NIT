from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "Kaveri Snacks Order-to-Audit ERP"
    database_url: str = "sqlite:///./order_to_audit.db"
    jwt_secret: str = "kaveri-snacks-dev-secret-key-change-in-production"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 720  # 12 hours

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


settings = Settings()
