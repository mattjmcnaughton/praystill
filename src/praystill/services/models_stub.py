"""The stub model: deterministic replies for tests and local development.

It replies "Stub reply: <the person's words>". Cues in the person's words
change that, so a test can drive the agent through the app's own routes:

- ``[stub-calls] [{"tool": "search_scripture", "args": {"q": "rest"}}]``
  makes those tool calls first, then replies with each tool's result;
- ``[force-failure]`` makes the model fail.
"""

import json
import re
from collections.abc import AsyncIterator
from functools import cache

from pydantic_ai.messages import (
    ModelMessage,
    ModelRequest,
    ModelResponse,
    TextPart,
    ToolCallPart,
    ToolReturnPart,
    UserPromptPart,
)
from pydantic_ai.models.function import (
    AgentInfo,
    DeltaToolCall,
    DeltaToolCalls,
    FunctionModel,
)

STUB_CALLS = "[stub-calls]"
FORCE_FAILURE = "[force-failure]"


class StubModelError(RuntimeError):
    """A failure the person's words asked for."""


def _latest_prompt(messages: list[ModelMessage]) -> str:
    for message in reversed(messages):
        if isinstance(message, ModelRequest):
            for part in message.parts:
                if isinstance(part, UserPromptPart) and isinstance(part.content, str):
                    return part.content
    return ""


def _step(messages: list[ModelMessage]) -> list[TextPart | ToolCallPart]:
    last = messages[-1]
    returned = [p for p in getattr(last, "parts", []) if isinstance(p, ToolReturnPart)]
    if returned:
        lines = [
            f"{p.tool_name}: {json.dumps(p.content, default=str)}" for p in returned
        ]
        return [TextPart("Stub results.\n" + "\n".join(lines))]
    prompt = _latest_prompt(messages)
    if FORCE_FAILURE in prompt:
        raise StubModelError("the stub was asked to fail")
    if STUB_CALLS in prompt:
        listed = re.search(r"\[stub-calls\]\s*(\[.*\])", prompt, re.S)
        calls = json.loads(listed[1]) if listed else []
        return [
            ToolCallPart(c["tool"], c.get("args", {}), tool_call_id=f"stub-{i}")
            for i, c in enumerate(calls)
        ]
    return [TextPart(f"Stub reply: {prompt}")]


def _respond(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
    return ModelResponse(parts=_step(messages))


async def _stream(
    messages: list[ModelMessage], info: AgentInfo
) -> AsyncIterator[str | DeltaToolCalls]:
    parts = _step(messages)
    texts = [p for p in parts if isinstance(p, TextPart)]
    if len(texts) == len(parts):
        for p in texts:
            # Two pieces, so a test sees the reply stream in pieces.
            text = p.content
            half = len(text) // 2
            yield text[:half]
            yield text[half:]
        return
    yield {
        i: DeltaToolCall(
            name=p.tool_name, json_args=json.dumps(p.args), tool_call_id=p.tool_call_id
        )
        for i, p in enumerate(parts)
        if isinstance(p, ToolCallPart)
    }


@cache
def stub_model() -> FunctionModel:
    return FunctionModel(_respond, stream_function=_stream, model_name="stub")
