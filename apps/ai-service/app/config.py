from functools import lru_cache
from urllib.parse import urlsplit

from pydantic_settings import BaseSettings, SettingsConfigDict

_LOCAL_DEV_HOSTS = {"localhost", "127.0.0.1", "::1"}
_LOCAL_DEV_ENVS = {"", "dev", "development", "local", "test"}


def validate_openai_base_url(
    raw_url: str,
    *,
    is_production: bool = False,
    allow_http_localhost: bool = True,
) -> str | None:
    """Validate optional custom OpenAI-compatible Base URL without auto-appending /v1."""
    cleaned = raw_url.strip()
    if not cleaned:
        return None
    try:
        parsed = urlsplit(cleaned)
    except ValueError as exc:
        raise ValueError("Configured OPENAI_BASE_URL is not a valid URL.") from exc

    scheme = (parsed.scheme or "").lower()
    if scheme not in {"http", "https"} or not parsed.netloc or not parsed.hostname:
        raise ValueError("Configured OPENAI_BASE_URL must be a valid http or https URL with a host.")
    if parsed.username is not None or parsed.password is not None:
        raise ValueError("Configured OPENAI_BASE_URL must not contain embedded credentials.")
    if parsed.query or parsed.fragment:
        raise ValueError("Configured OPENAI_BASE_URL must not contain query parameters or fragments.")

    hostname = parsed.hostname.lower()
    if scheme == "http":
        if is_production:
            raise ValueError("HTTPS is required for OPENAI_BASE_URL in production.")
        if not (allow_http_localhost and hostname in _LOCAL_DEV_HOSTS):
            raise ValueError("HTTP OPENAI_BASE_URL is permitted only for explicit local development localhost endpoints.")

    return cleaned.rstrip("/")


def sanitize_base_url(raw_url: str) -> str:
    """Return scheme, host[:port], and path only, stripping credentials, query params, and fragments."""
    cleaned = raw_url.strip()
    if not cleaned:
        return ""
    try:
        parsed = urlsplit(cleaned)
    except ValueError:
        return "Invalid URL"
    scheme = (parsed.scheme or "").lower()
    hostname = parsed.hostname
    if scheme not in {"http", "https"} or not hostname:
        return "Invalid URL"
    host_display = f"[{hostname}]" if ":" in hostname else hostname
    try:
        port = parsed.port
    except ValueError:
        return "Invalid URL"
    if port is not None:
        host_display = f"{host_display}:{port}"
    path = parsed.path.rstrip("/")
    return f"{scheme}://{host_display}{path}"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=(".env", ".env.local"), extra="ignore")
    app_env: str = ""
    vercel_env: str = ""
    node_env: str = ""
    next_public_supabase_url: str = ""
    next_public_supabase_anon_key: str = ""
    supabase_service_role_key: str = ""
    database_url: str = ""
    internal_api_secret: str = ""
    openai_api_key: str = ""
    openai_base_url: str = ""
    openai_model: str = "gpt-4o-mini"
    ai_timeout_seconds: int = 45
    ai_input_usd_per_million: float = 0.15
    ai_output_usd_per_million: float = 0.60
    institution_timezone: str = "Asia/Kolkata"
    redis_url: str = ""
    celery_broker_url: str = ""
    celery_result_backend: str = ""
    resend_api_key: str = ""
    email_from: str = ""
    email_webhook_secret: str = ""
    whatsapp_access_token: str = ""
    whatsapp_phone_number_id: str = ""
    whatsapp_business_account_id: str = ""
    whatsapp_verify_token: str = ""
    meta_app_secret: str = ""
    whatsapp_graph_api_version: str = ""

    @property
    def is_production(self) -> bool:
        envs = {
            self.app_env.strip().lower(),
            self.vercel_env.strip().lower(),
            self.node_env.strip().lower(),
        }
        return bool(envs & {"production", "prod"})

    @property
    def allow_http_localhost(self) -> bool:
        if self.is_production or self.vercel_env.strip():
            return False
        app_env = self.app_env.strip().lower()
        node_env = self.node_env.strip().lower()
        return app_env in _LOCAL_DEV_ENVS and node_env in _LOCAL_DEV_ENVS

    @property
    def provider_type(self) -> str:
        return "Custom OpenAI-Compatible Provider" if self.openai_base_url.strip() else "Default OpenAI"

    @property
    def resolved_openai_base_url(self) -> str | None:
        return validate_openai_base_url(
            self.openai_base_url,
            is_production=self.is_production,
            allow_http_localhost=self.allow_http_localhost,
        )

    @property
    def base_url_error(self) -> str | None:
        try:
            self.resolved_openai_base_url
        except ValueError as exc:
            return str(exc)
        return None

    @property
    def sanitized_openai_base_url(self) -> str:
        return sanitize_base_url(self.openai_base_url)

    @property
    def api_key_configured(self) -> bool:
        return bool(self.openai_api_key.strip())

    @property
    def configured_model(self) -> str:
        return self.openai_model.strip()

    @property
    def model_ready(self) -> bool:
        return bool(self.api_key_configured and self.configured_model and self.base_url_error is None)

    @property
    def broker(self) -> str:
        return self.celery_broker_url or self.redis_url

    def channel_ready(self, channel: str) -> bool:
        if channel == "email":
            return bool(self.resend_api_key and self.email_from and self.email_webhook_secret)
        if channel == "whatsapp":
            return bool(self.whatsapp_access_token and self.whatsapp_phone_number_id and
                        self.whatsapp_business_account_id and self.whatsapp_verify_token and
                        self.meta_app_secret and self.whatsapp_graph_api_version)
        return False


@lru_cache
def config() -> Settings:
    return Settings()

