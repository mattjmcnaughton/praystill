"""The one model seam: the built-in agent's model, as in Koach's ADR 0003.

The agent binds no model; the conversation service passes `resolve_model`'s.
There is no operator key: a real model is built only with the person's own
OpenRouter key, and is routed only to endpoints that keep nothing and train on
nothing. `stub` resolves to a deterministic model that needs no key.
"""

import hashlib

from pydantic import SecretStr
from pydantic_ai.models import Model
from pydantic_ai.models.openrouter import OpenRouterModel, OpenRouterModelSettings
from pydantic_ai.providers.openrouter import OpenRouterProvider

from praystill.config import STUB_MODEL, Settings
from praystill.services.models_stub import stub_model

MAX_CACHED = 64
_cache: dict[tuple[str, str], OpenRouterModel] = {}


def resolve_model(config: Settings, key: SecretStr | None) -> Model:
    """The configured model, billed to the person whose ``key`` it is."""
    if config.agent_model == STUB_MODEL:
        return stub_model()
    # Never build without a key: the provider would fall back to
    # OPENROUTER_API_KEY from the environment and bill whoever owns it.
    if key is None or not key.get_secret_value():
        raise ValueError("A real model needs the person's OpenRouter key.")
    secret = key.get_secret_value()
    # Keyed by the key's digest, never the key itself.
    cached = (config.agent_model, hashlib.sha256(secret.encode()).hexdigest())
    model = _cache.get(cached)
    if model is None:
        if len(_cache) >= MAX_CACHED:
            _cache.clear()
        model = OpenRouterModel(
            config.agent_model,
            provider=OpenRouterProvider(api_key=secret),
            settings=OpenRouterModelSettings(
                openrouter_provider={"zdr": True, "data_collection": "deny"}
            ),
        )
        _cache[cached] = model
    return model
