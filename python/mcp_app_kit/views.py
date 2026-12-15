"""Views: many MCP App pages behind one server, one page and a fixed set of CRUD tools.

The Python twin of ``registerViews`` in the npm package. A view is data (a name, some HTML and a
little metadata) in a store, not a tool. ``register_views`` registers ``list_views``,
``get_view``, ``create_view``, ``update_view``, ``delete_view`` and ``show_view`` once, plus one
shell page. ``show_view`` opens the shell, which loads the named view and hands it the data.
Adding, changing or removing a view is a tool call: no new tool, server, client config entry or
restart. The tools, page and ``_meta`` match the TypeScript helpers; a test compares them.
"""

import inspect
import json
import os
import re
from collections.abc import Iterable, Mapping
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Protocol

from .server import Csp, Permissions, _asset, register_app, ui_meta, with_bridge

VIEW_META = "mcp-app-kit/view"
"""The result ``_meta`` key ``show_view`` puts the view in, so the shell needs no second round trip."""

_NAME = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
_PREFIX = re.compile(r"^[a-zA-Z0-9_-]+$")


def check_view_name(name: str) -> str:
    """Raise unless ``name`` is a valid view name (also what keeps file stores inside their folder)."""
    if not isinstance(name, str) or not _NAME.match(name):
        raise ValueError(
            f'invalid view name "{name}": use lowercase letters, digits and dashes (1-64), starting with a letter or digit'
        )
    return name


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _summary(view: Mapping[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in view.items() if k != "html" and v is not None}


class ViewStore(Protocol):
    """Where views live. Methods may be sync or async.

    A view is a dict: ``name``, ``html``, ``createdAt``, ``updatedAt``, and optional ``title``
    and ``description``. ``list`` returns them without ``html``.
    """

    def list(self) -> Any: ...
    def get(self, name: str) -> Any: ...
    def put(self, view: dict[str, Any]) -> Any: ...
    def delete(self, name: str) -> Any: ...


async def _a(value: Any) -> Any:
    return await value if inspect.isawaitable(value) else value


class MemoryViewStore:
    """Views kept in memory, optionally seeded. Lost when the process exits."""

    def __init__(self, seed: Iterable[Mapping[str, Any]] = ()) -> None:
        self._views: dict[str, dict[str, Any]] = {}
        now = _now()
        for v in seed:
            self._views[check_view_name(v["name"])] = {"createdAt": now, "updatedAt": now, **v}

    def list(self) -> list[dict[str, Any]]:
        return [_summary(v) for _, v in sorted(self._views.items())]

    def get(self, name: str) -> dict[str, Any] | None:
        v = self._views.get(name)
        return dict(v) if v else None

    def put(self, view: dict[str, Any]) -> None:
        self._views[check_view_name(view["name"])] = dict(view)

    def delete(self, name: str) -> bool:
        return self._views.pop(name, None) is not None


class FileViewStore:
    """Views as files in a folder: ``<name>.html`` holds the page, ``<name>.json`` the title,
    description and dates. A ``.html`` file dropped in by hand, with no ``.json``, is a view too.
    Writes go to a temporary file first, so a reader never sees half a view.
    """

    def __init__(self, directory: str | os.PathLike[str]) -> None:
        self.dir = Path(directory)

    def _html(self, name: str) -> Path:
        return self.dir / f"{check_view_name(name)}.html"

    def _json(self, name: str) -> Path:
        return self.dir / f"{check_view_name(name)}.json"

    @staticmethod
    def _write(path: Path, text: str) -> None:
        tmp = path.with_name(f"{path.name}.{os.getpid()}.tmp")
        tmp.write_text(text, encoding="utf-8")
        os.replace(tmp, path)

    def _meta(self, name: str) -> dict[str, Any]:
        st = self._html(name).stat()
        born = getattr(st, "st_birthtime", st.st_ctime)
        iso = lambda t: datetime.fromtimestamp(t, timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")  # noqa: E731
        base = {"name": name, "createdAt": iso(born), "updatedAt": iso(st.st_mtime)}
        try:
            return {**base, **json.loads(self._json(name).read_text(encoding="utf-8")), "name": name}
        except (OSError, ValueError):
            return base

    def list(self) -> list[dict[str, Any]]:
        if not self.dir.is_dir():
            return []
        names = sorted(p.stem for p in self.dir.glob("*.html") if _NAME.match(p.stem))
        return [self._meta(n) for n in names]

    def get(self, name: str) -> dict[str, Any] | None:
        if not _NAME.match(name or "") or not self._html(name).is_file():
            return None
        return {**self._meta(name), "html": self._html(name).read_text(encoding="utf-8")}

    def put(self, view: dict[str, Any]) -> None:
        self.dir.mkdir(parents=True, exist_ok=True)
        self._write(self._html(view["name"]), view["html"])
        self._write(self._json(view["name"]), json.dumps(_summary(view), indent=2) + "\n")

    def delete(self, name: str) -> bool:
        if not _NAME.match(name or "") or not self._html(name).is_file():
            return False
        self._html(name).unlink()
        self._json(name).unlink(missing_ok=True)
        return True


def memory_view_store(seed: Iterable[Mapping[str, Any]] = ()) -> MemoryViewStore:
    """Views kept in memory, optionally seeded with dicts that have at least ``name`` and ``html``."""
    return MemoryViewStore(seed)


def file_view_store(directory: str | os.PathLike[str]) -> FileViewStore:
    """Views as ``<name>.html`` and ``<name>.json`` files in ``directory``."""
    return FileViewStore(directory)


VIEW_GUIDE = (
    "A view is an HTML document or fragment. Its <style> and <script> elements run in the view host page, "
    "where window.McpApp calls the server's tools and tells the model what the user did (McpApp.json(tool, args), McpApp.tell(text)), "
    "and window.McpView hands the view its data: McpView.onData(fn) calls fn with the data passed to show_view, now and on every later show; "
    "McpView.show(name, data) switches to another view. Use McpApp.el(tag, attrs, children) to build DOM from data safely. "
    "Inline everything: scripts, styles, images and fetches from other origins are blocked unless the server allows them. "
    "Don't rely on <form> submit; handle button clicks and the Enter key."
)

# The document around the shell script. The npm package writes the same bytes.
_SHELL_HEAD = (
    '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>View</title>'
    "<style>#mcp-view-status{padding:12px;color:var(--c-mute)}#mcp-view-status.bad{color:var(--c-bad)}</style></head>"
    '<body><div id="mcp-view"><p id="mcp-view-status">Waiting for a view.</p></div><script>'
)
_SHELL_TAIL = "</script></body></html>"


def view_shell(get_tool: str = "get_view") -> str:
    """The shell: one page that loads whichever view ``show_view`` names and runs it."""
    tools = json.dumps({"get": get_tool}, separators=(",", ":")).replace("<", "\\u003c")
    return with_bridge(_SHELL_HEAD + _asset("view-shell.js").replace("__MCP_VIEW_TOOLS__", tools, 1) + _SHELL_TAIL)


def register_views(
    server: Any,
    *,
    store: Any,
    uri: str = "ui://views/shell.html",
    name: str = "Views",
    prefix: str = "",
    read_only: bool = False,
    csp: Csp | None = None,
    permissions: Permissions | None = None,
    prefers_border: bool = False,
    domain: str | None = None,
) -> dict[str, Any]:
    """Register views on a FastMCP (mcp 1.x) or MCPServer (mcp 2.x) server: the shell page and
    the CRUD tools over ``store``. Returns ``{"tools": {...names}, "uri": uri}``.

    ``prefix`` goes before every tool name (``notes_`` gives ``notes_list_views``), so two view
    sets can share a server. ``read_only`` registers only list, get and show. ``csp`` and
    ``permissions`` apply to every view.
    """
    from typing import Annotated

    from mcp.types import CallToolResult, TextContent, ToolAnnotations
    from pydantic import Field

    if prefix and not _PREFIX.match(prefix):
        raise ValueError(f'invalid prefix "{prefix}"')
    names = {k: f"{prefix}{v}" for k, v in {
        "list": "list_views", "get": "get_view", "create": "create_view",
        "update": "update_view", "delete": "delete_view", "show": "show_view",
    }.items()}
    register_app(
        server, uri=uri, name=name, description="Shows any view from the store", html=view_shell(names["get"]),
        csp=csp, permissions=permissions, prefers_border=prefers_border, domain=domain,
    )

    Name = Annotated[str, Field(description="The view's name: lowercase letters, digits and dashes")]
    Title = Annotated[str | None, Field(description="A short title")]
    Desc = Annotated[str | None, Field(description="What the view shows and what data it expects")]

    def text(t: str) -> list[TextContent]:
        return [TextContent(type="text", text=t)]

    def fail(t: str) -> CallToolResult:
        return CallToolResult(content=text(t), isError=True)

    def ok(t: str, data: dict[str, Any], meta: dict[str, Any] | None = None) -> CallToolResult:
        return CallToolResult(content=text(t), structuredContent=data, _meta=meta)

    async def missing(view: str) -> CallToolResult:
        found = [v["name"] for v in await _a(store.list())]
        return fail(f'No view named "{view}". ' + (f"Views: {', '.join(found)}." if found else "There are no views yet."))

    def guarded(fn):
        async def run(**kw: Any) -> CallToolResult:
            try:
                return await fn(**kw)
            except Exception as e:  # a store or name error is the tool's error, not the server's
                return fail(str(e))
        run.__signature__ = inspect.signature(fn)  # type: ignore[attr-defined]
        run.__annotations__ = fn.__annotations__
        run.__name__ = fn.__name__
        return run

    def add(fn, key: str, title: str, description: str, annotations: dict[str, bool] | None = None) -> None:
        kwargs: dict[str, Any] = {"name": names[key], "title": title, "description": description}
        if annotations:
            kwargs["annotations"] = ToolAnnotations(**annotations)
        if key == "show":
            kwargs["meta"] = ui_meta(uri)
        server.add_tool(guarded(fn), **kwargs)

    async def list_views() -> CallToolResult:
        views = await _a(store.list())
        lines = [
            v["name"] + (f" ({v['title']})" if v.get("title") else "") + (f": {v['description']}" if v.get("description") else "")
            for v in views
        ]
        return ok("\n".join(lines) if views else "No views yet.", {"views": views})

    async def get_view(name: Name) -> CallToolResult:
        v = await _a(store.get(name))
        return ok(v["html"], dict(v)) if v else await missing(name)

    async def show_view(
        name: Name,
        data: Annotated[Any, Field(description="Anything JSON; the view receives it through McpView.onData")] = None,
    ) -> CallToolResult:
        v = await _a(store.get(name))
        if not v:
            return await missing(name)
        view = {"name": v["name"], "title": v.get("title"), "html": v["html"], "updatedAt": v["updatedAt"]}
        return ok(
            f'Showing the "{v.get("title") or v["name"]}" view.',
            {"view": v["name"], "data": data},
            {VIEW_META: {k: x for k, x in view.items() if x is not None}},
        )

    add(list_views, "list", "List views", "List the views that show_view can open, with their titles and descriptions.", {"readOnlyHint": True})
    add(get_view, "get", "Get a view", "Read one view: its HTML, title, description and dates.", {"readOnlyHint": True})
    add(show_view, "show", "Show a view", f"Show a view to the user, with data for it. {names['list']} says which views exist.")

    if read_only:
        return {"tools": names, "uri": uri}

    async def create_view(
        name: Name,
        html: Annotated[str, Field(description="The view's HTML")],
        title: Title = None,
        description: Desc = None,
    ) -> CallToolResult:
        check_view_name(name)
        if await _a(store.get(name)):
            return fail(f'A view named "{name}" already exists. Use {names["update"]} to change it.')
        now = _now()
        v = {"name": name, "html": html, "title": title, "description": description, "createdAt": now, "updatedAt": now}
        v = {k: x for k, x in v.items() if x is not None}
        await _a(store.put(v))
        return ok(f'Created view "{name}".', _summary(v))

    async def update_view(
        name: Name,
        html: Annotated[str | None, Field(description="The view's new HTML")] = None,
        title: Title = None,
        description: Desc = None,
    ) -> CallToolResult:
        v = await _a(store.get(name))
        if not v:
            return await missing(name)
        changes = {k: x for k, x in {"html": html, "title": title, "description": description}.items() if x is not None}
        nxt = {**v, **changes, "updatedAt": _now()}
        await _a(store.put(nxt))
        return ok(f'Updated view "{name}".', _summary(nxt))

    async def delete_view(name: Name) -> CallToolResult:
        if await _a(store.delete(name)):
            return ok(f'Deleted view "{name}".', {"name": name, "deleted": True})
        return await missing(name)

    add(create_view, "create", "Create a view", f"Create a view, then open it with {names['show']}. {VIEW_GUIDE}")
    add(update_view, "update", "Update a view", f"Change a view. Only the fields you pass change. {VIEW_GUIDE}", {"idempotentHint": True})
    add(delete_view, "delete", "Delete a view", "Delete a view. This cannot be undone.", {"destructiveHint": True, "idempotentHint": True})
    return {"tools": names, "uri": uri}
