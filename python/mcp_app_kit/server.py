"""Server side: serve an MCP App page as a ui:// resource and point tools at it.

The Python twin of the npm package's ``mcp-app-kit/server``. Every helper writes the same
JSON as its TypeScript counterpart. A test in this repository compares the two servers.

Works with the official ``mcp`` package: ``FastMCP`` in mcp 1.x and ``MCPServer`` in mcp 2.x.
This module does not import ``mcp``. It calls the server's ``resource()`` and ``add_tool()``.
"""

from __future__ import annotations

import inspect
import re
import weakref
from collections.abc import Awaitable, Callable, Mapping, Sequence
from functools import lru_cache
from importlib import resources
from pathlib import Path
from typing import Any, Literal, TypedDict, Union

APP_MIME = "text/html;profile=mcp-app"
"""The MIME type hosts look for on an MCP App resource."""

UI_EXTENSION = "io.modelcontextprotocol/ui"
"""The extension id clients use to say they render MCP Apps."""

Visibility = Literal["model", "app"]

Html = Union[str, Callable[[], Union[str, Awaitable[str]]]]
"""The page: a string, or a function called per request (handy in development)."""


class Csp(TypedDict, total=False):
    """Origins the page may reach. Nothing is reachable unless it is listed."""

    connect_domains: list[str]
    """fetch / XHR / WebSocket targets."""
    resource_domains: list[str]
    """Scripts, styles, images, fonts and media."""
    frame_domains: list[str]
    """Nested iframes."""
    base_uri_domains: list[str]
    """Allowed <base href> targets."""


class Permissions(TypedDict, total=False):
    """Browser features the page asks for. A host may refuse any of them."""

    camera: bool
    microphone: bool
    geolocation: bool
    clipboard_write: bool


class _AppRequired(TypedDict):
    uri: str
    html: Html


class AppOptions(_AppRequired, total=False):
    """The page a tool opens, as ``register_app_tool(app=...)`` takes it.

    The keys are ``register_app``'s keyword arguments. ``name`` defaults to the tool's name.
    """

    name: str
    description: str
    csp: Csp
    permissions: Permissions
    domain: str
    prefers_border: bool


_CSP_KEYS = ("connect_domains", "resource_domains", "frame_domains", "base_uri_domains")


def _camel(key: str) -> str:
    return re.sub(r"_([a-z])", lambda m: m.group(1).upper(), key)


def _csp(csp: Mapping[str, Sequence[str]] | None) -> dict[str, list[str]]:
    csp = dict(csp or {})
    unknown = set(csp) - set(_CSP_KEYS)
    if unknown:
        raise TypeError(f"unknown csp keys {sorted(unknown)}; expected some of {list(_CSP_KEYS)}")
    return {_camel(k): list(csp.get(k) or []) for k in _CSP_KEYS}


def resource_meta(
    *,
    csp: Csp | None = None,
    prefers_border: bool = False,
    permissions: Permissions | None = None,
    domain: str | None = None,
    description: str | None = None,
) -> dict[str, Any]:
    """The resource's ``_meta``: the MCP Apps keys, plus the OpenAI Apps SDK spelling for ChatGPT."""
    c = _csp(csp)
    ui: dict[str, Any] = {"prefersBorder": bool(prefers_border), "csp": c}
    # The spec spells a granted permission as an empty object.
    granted = [_camel(k) for k, on in (permissions or {}).items() if on]
    if granted:
        ui["permissions"] = {k: {} for k in granted}
    if domain:
        ui["domain"] = domain
    meta: dict[str, Any] = {
        "ui": ui,
        "openai/widgetCSP": {
            "connect_domains": c["connectDomains"],
            "resource_domains": c["resourceDomains"],
            "frame_domains": c["frameDomains"],
        },
        "openai/widgetPrefersBorder": bool(prefers_border),
    }
    if domain:
        meta["openai/widgetDomain"] = domain
    if description:
        meta["openai/widgetDescription"] = description
    return meta


def _meta_of(opts: Mapping[str, Any]) -> dict[str, Any]:
    return resource_meta(
        csp=opts.get("csp"),
        prefers_border=opts.get("prefers_border", False),
        permissions=opts.get("permissions"),
        domain=opts.get("domain"),
        description=opts.get("description"),
    )


def app_listing(
    *,
    uri: str,
    name: str,
    html: Html | None = None,
    description: str | None = None,
    csp: Csp | None = None,
    permissions: Permissions | None = None,
    domain: str | None = None,
    prefers_border: bool = False,
) -> dict[str, Any]:
    """The ``resources/list`` entry for the app, for servers that build their own lists."""
    entry: dict[str, Any] = {"uri": uri, "name": name}
    if description is not None:
        entry["description"] = description
    entry["mimeType"] = APP_MIME
    entry["_meta"] = _meta_of(locals())
    return entry


async def _render(html: Html) -> str:
    text = html() if callable(html) else html
    if inspect.isawaitable(text):
        text = await text
    if not isinstance(text, str):
        raise TypeError(f"the app's html must be a str, got {type(text).__name__}")
    return text


async def app_contents(
    *,
    uri: str,
    html: Html,
    name: str | None = None,
    description: str | None = None,
    csp: Csp | None = None,
    permissions: Permissions | None = None,
    domain: str | None = None,
    prefers_border: bool = False,
) -> dict[str, Any]:
    """The ``resources/read`` result for the app, for servers that answer reads themselves."""
    text = await _render(html)
    return {"contents": [{"uri": uri, "mimeType": APP_MIME, "text": text, "_meta": _meta_of(locals())}]}


def register_app(
    server: Any,
    *,
    uri: str,
    name: str,
    html: Html,
    description: str | None = None,
    csp: Csp | None = None,
    permissions: Permissions | None = None,
    domain: str | None = None,
    prefers_border: bool = False,
) -> None:
    """Register the app's page on a FastMCP (mcp 1.x) or MCPServer (mcp 2.x) server.

    ``uri`` is a ui:// URI, for example ``ui://dice/app.html``. Tools point at it with ``ui_meta()``.
    ``html`` is the page, or a function that returns it (called on every read).
    ``domain`` is a dedicated origin for the page, where the host supports one. Its format depends on the host.
    """
    meta = resource_meta(csp=csp, prefers_border=prefers_border, permissions=permissions, domain=domain, description=description)

    async def read() -> str:
        return await _render(html)

    try:
        decorator = server.resource(uri, name=name, description=description, mime_type=APP_MIME, meta=meta)
    except TypeError as e:
        if "meta" in str(e):
            raise TypeError("mcp_app_kit needs mcp 1.26 or later: older servers cannot attach _meta to a resource") from e
        raise
    decorator(read)


def ui_meta(resource_uri: str | None = None, *, visibility: Sequence[Visibility] | None = None) -> dict[str, Any]:
    """A tool's ``_meta`` that tells the host to render the app with the tool's result.

    ``visibility=["app"]`` hides a helper tool from the model while the app can still call it.
    """
    ui: dict[str, Any] = {}
    if resource_uri:
        ui["resourceUri"] = resource_uri
    if visibility is not None:
        ui["visibility"] = list(visibility)
    meta: dict[str, Any] = {"ui": ui}
    if resource_uri:
        # The flat key came first in the spec. Hosts still read it, and the official SDK writes both.
        meta["ui/resourceUri"] = resource_uri
        meta["openai/outputTemplate"] = resource_uri
    if visibility is not None:
        if "app" in visibility:
            meta["openai/widgetAccessible"] = True
        if "model" not in visibility:
            meta["openai/visibility"] = "private"
    return meta


_registered: weakref.WeakKeyDictionary[Any, set[str]] = weakref.WeakKeyDictionary()

_F = Callable[..., Any]


def register_app_tool(
    server: Any,
    name: str,
    description: str | None = None,
    *,
    app: AppOptions,
    handler: _F | None = None,
    title: str | None = None,
    visibility: Sequence[Visibility] | None = None,
    annotations: Any = None,
    meta: Mapping[str, Any] | None = None,
    structured_output: bool | None = None,
) -> Any:
    """Register a tool and the app it opens in one call.

    Registers the ui:// resource once per server and URI, so several tools can share one app.
    Then registers the tool with its ``_meta.ui``. The server builds the tool's input schema from
    the handler's signature, as ``@server.tool()`` does. ``meta`` is extra tool ``_meta``,
    merged over what this sets.

    Pass ``handler``, or leave it out and use the result as a decorator::

        @register_app_tool(server, "roll_dice", "Roll some dice", app={"uri": APP, "html": page})
        def roll_dice(sides: int = 6, count: int = 2) -> dict: ...

    Returns the handler.
    """

    def register(fn: _F) -> _F:
        seen = _registered.setdefault(server, set())
        if app["uri"] not in seen:
            register_app(server, **{"name": name, **app})
            seen.add(app["uri"])
        kwargs: dict[str, Any] = {
            "name": name,
            "meta": {**ui_meta(app["uri"], visibility=visibility), **(meta or {})},
        }
        for k, v in (("title", title), ("description", description), ("annotations", annotations), ("structured_output", structured_output)):
            if v is not None:
                kwargs[k] = v
        server.add_tool(fn, **kwargs)
        return fn

    return register if handler is None else register(handler)


def ui_capability(client_capabilities: Any) -> dict[str, Any] | None:
    """Whether the connected client said it renders MCP Apps, from its initialize capabilities.

    Pass ``ctx.session.client_params.capabilities`` (or a dict). Returns the extension's settings,
    such as ``{"mimeTypes": [...]}``, or None. A tool can fall back to a text-only answer on None.
    """
    caps = client_capabilities
    if caps is None:
        return None
    if hasattr(caps, "model_dump"):
        caps = caps.model_dump(by_alias=True, exclude_none=True)
    if not isinstance(caps, Mapping):
        return None
    ext = (caps.get("extensions") or {}).get(UI_EXTENSION)
    return ext if isinstance(ext, Mapping) else None


@lru_cache(maxsize=None)
def _asset(name: str) -> str:
    # The wheel carries the repository's bridge/ files under mcp_app_kit/assets. A checkout
    # (editable install, tests) reads them from bridge/ itself.
    packaged = resources.files("mcp_app_kit").joinpath("assets", name)
    if packaged.is_file():
        return packaged.read_text(encoding="utf-8")
    repo = Path(__file__).resolve().parents[2] / "bridge" / name
    if repo.is_file():
        return repo.read_text(encoding="utf-8")
    raise FileNotFoundError(f"mcp_app_kit: {name} is missing from the package")


def bridge_source() -> str:
    """The bridge script (``window.McpApp``), for pages you build without the Vite plugin."""
    return _asset("bridge.js")


def base_css() -> str:
    """The base stylesheet: host theme variables with fallbacks, light and dark."""
    return _asset("base.css")


_HEAD = re.compile(r"<head(\s[^>]*)?>", re.IGNORECASE)


def with_bridge(html: str, *, css: bool = True) -> str:
    """Put the bridge and base CSS into a page you wrote by hand.

    A full document gets them at the top of <head>. A fragment is wrapped in a document.
    """
    head = (f"<style>{base_css()}</style>" if css else "") + f"<script>{bridge_source()}</script>"
    m = _HEAD.search(html)
    if m:
        return html[: m.end()] + head + html[m.end() :]
    return (
        '<!doctype html><html><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        f"{head}</head><body>{html}</body></html>"
    )
