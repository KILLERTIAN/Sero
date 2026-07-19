from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # .env.local is read last so it overrides .env for local secrets.
    model_config = SettingsConfigDict(env_file=(".env", ".env.local"), extra="ignore")

    app_name: str = "sero-api"
    environment: str = "development"
    # Comma-separated in the environment, a list in code. pydantic-settings
    # parses a bare list[str] as JSON, which means a deploy panel needs
    # '["https://app.example.com"]' with the quotes and brackets exactly right
    # -- and a malformed value fails at import with a stack trace rather than
    # a readable error. A comma-separated string is what someone actually
    # types into a hosting UI.
    cors_origins: str = "http://localhost:3000"

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    # Local Postgres by default. The driver is part of the URL, so pointing this
    # at a hosted instance is the whole migration — nothing in the models or the
    # routers knows which engine answered.
    database_url: str = "postgresql+asyncpg://localhost/sero"

    # Voice provider: elevenlabs | chatterbox | mock
    voice_provider: str = "mock"

    elevenlabs_api_key: str = ""
    elevenlabs_agent_id: str = ""
    elevenlabs_voice_id: str = "21m00Tcm4TlvDq8ikWAM"
    # The mover's voice when a transcript is played back. A different voice for
    # the other side of the call, because two speakers rendered identically are
    # unreadable by ear -- the whole point of listening rather than reading is
    # hearing who is talking without checking the label.
    elevenlabs_vendor_voice_id: str = "pNInz6obpgDQGcFmaJgB"
    # Ultra-low latency model for per-turn synthesis on the text harness.
    elevenlabs_tts_model: str = "eleven_flash_v2_5"

    chatterbox_device: str = "cpu"

    openai_api_key: str = ""

    # Market rate research. Optional: with no key the negotiator falls back to
    # citing competition without naming a number, which is what it did before.
    tavily_api_key: str = ""

    # Shared secret ElevenLabs presents when calling our custom LLM endpoint.
    # That endpoint is reachable from the public internet through the tunnel, so
    # it stays disabled until this is set.
    custom_llm_secret: str = ""

    # Model tiers, split by job so high-volume work does not run on a
    # frontier model. reasoning_model makes the negotiation decisions,
    # fast_model plays the vendor and drives turn-by-turn dialogue, and
    # extraction_model pulls structured quotes out of transcripts.
    reasoning_model: str = "gpt-5.1"
    fast_model: str = "gpt-5-mini"
    extraction_model: str = "gpt-5-mini"

    # Negotiation tuning
    max_negotiation_rounds: int = 4

    # Spend guard. Set to 0 to disable. Counted per process, so it is a
    # development safety net rather than a hard billing limit.
    max_llm_calls_per_run: int = 400


settings = Settings()
