"""Agents can do what the API does: every operation has a tool or a reason."""

import subprocess
import sys

from praystill.app import create_app
from praystill.services.tools import CATALOG, PERSON_ONLY


def operations() -> set[str]:
    paths = create_app().openapi()["paths"]
    return {
        f"{method.upper()} {path}"
        for path, item in paths.items()
        if path.startswith("/api/")
        for method in item
    }


def test_every_api_operation_has_a_tool_or_is_person_only() -> None:
    tools = {tool.operation for tool in CATALOG.values()}
    assert operations() - tools - set(PERSON_ONLY) == set()
    assert tools & set(PERSON_ONLY) == set()
    # Nothing names an operation that does not exist.
    assert (tools | set(PERSON_ONLY)) - operations() == set()


def test_startup_imports_neither_the_agent_nor_mcp_libraries() -> None:
    # They are slow to import, and a deploy waits only seconds for the port.
    loaded = subprocess.run(
        [
            sys.executable,
            "-c",
            "import sys, praystill.app;"
            "print(sorted(m for m in ('pydantic_ai', 'fastmcp', 'mcp')"
            " if m in sys.modules))",
        ],
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()
    assert loaded == "[]"
