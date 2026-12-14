"""Builds docs/architecture.json, the slate deck for mcp-app-kit.

Run: python3 docs/architecture.py && slate render docs/architecture.json -o docs/architecture
Real data: the text answer is the dice example's own (`Rolled 2, 4, 6, 3 (total 15)` shape),
and 23 KB is the size of `vite build examples/dice` (22,659 bytes).
"""
import json
import pathlib

HI, HI_SOFT = "#0F8B8D", "#E3F4F4"   # one highlight: the app


def before_after():
    s = [
        # without
        {"kind": "text", "at": [0.5, 0.3, 9], "text": "Without an app", "size": "caption", "color": "muted", "bold": True},
        {"kind": "rect", "at": [0.5, 1.3, 9.5, 1.6], "fill": "soft", "radius": 14,
         "text": "Roll four dice for me", "size": "body", "color": "title"},
        {"kind": "rect", "at": [0.5, 3.4, 9.5, 2.0], "fill": "white", "stroke": "rule", "radius": 14,
         "text": "Rolled 2, 4, 6, 3 (total 15)", "size": "body", "color": "text"},
        {"kind": "text", "at": [0.5, 6.0, 9.5], "text": "The answer is text. To roll again, the user types again.",
         "size": "body", "color": "muted"},
        # arrow
        {"kind": "line", "from": [10.8, 4.3], "to": [13.0, 4.3], "width": 3},
        # with
        {"kind": "text", "at": [13.6, 0.3, 10], "text": "With mcp-app-kit", "size": "caption", "color": HI, "bold": True},
        {"kind": "rect", "at": [13.6, 1.3, 10, 1.6], "fill": "soft", "radius": 14,
         "text": "Roll four dice for me", "size": "body", "color": "title"},
        {"kind": "rect", "at": [13.6, 3.4, 10, 6.4], "fill": "white", "stroke": HI, "stroke_width": 3, "radius": 14},
        {"kind": "text", "at": [14.3, 3.7, 4], "text": "15", "size": "display", "color": "title", "bold": True},
    ]
    for i, n in enumerate([2, 4, 6, 3]):
        s.append({"kind": "rect", "at": [14.3 + i * 1.6, 5.9, 1.3, 1.3], "fill": "soft", "stroke": "rule", "radius": 6,
                  "text": str(n), "size": "heading", "color": "title"})
    s += [
        {"kind": "rect", "at": [14.3, 7.8, 3.6, 1.2], "fill": HI, "radius": 8, "text": "Roll again", "size": "body", "color": "white"},
        {"kind": "rect", "at": [18.3, 7.8, 3.6, 1.2], "fill": "white", "stroke": "rule", "radius": 8, "text": "Tell Claude",
         "size": "body", "color": "title"},
        {"kind": "text", "at": [13.6, 10.3, 10], "text": "The same tool answers with a page the user can click, inside the chat.",
         "size": "body", "color": "muted"},
    ]
    return {"title": "Your tool can answer with something people click",
            "subtitle": "mcp-app-kit builds MCP Apps: interactive pages that Claude and ChatGPT show in the chat when a tool runs.",
            "component": {"type": "canvas", "shapes": s}}


def journey():
    steps = [
        ("npx mcp-app-kit init", "Scaffold", "A working app in mock mode, before any server exists."),
        ("npm run dev", "Try it like Claude", "The dev host runs a tool as the model would and shows the page."),
        ("strict sandbox", "Real conditions", "The built file in a locked-down frame, rebuilt on every save."),
        ("vite build", "One file", "Page, styles and bridge inlined. The dice example is 23 KB."),
        ("registerAppTool", "In the chat", "Your tool answers with the page."),
    ]
    s = [{"kind": "line", "from": [0.6, 5.5], "to": [23.4, 5.5], "arrow": False, "color": "rule", "width": 4}]
    w = 4.6
    for i, (cmd, head, text) in enumerate(steps):
        x = 0.2 + i * w
        last = i == len(steps) - 1
        s += [
            {"kind": "rect", "at": [x + 0.3, 1.6, w - 0.6, 0.9], "fill": HI_SOFT if last else "soft", "radius": 6,
             "text": cmd, "size": "caption", "color": HI if last else "accent"},
            {"kind": "text", "at": [x, 3.1, w], "text": head, "size": "heading", "color": "title", "bold": True, "align": "center"},
            {"kind": "circle", "at": [x + w / 2, 5.5], "r": 0.45 if last else 0.32, "fill": HI if last else "accent",
             "stroke": "white", "stroke_width": 4, "text": str(i + 1), "size": "caption"},
            {"kind": "text", "at": [x + 0.2, 6.6, w - 0.4], "text": text, "size": "body", "color": "muted", "align": "center"},
        ]
    s.append({"kind": "text", "at": [0.6, 10.2, 23], "size": "body", "color": "title",
              "text": "No connector to reconnect between changes. Browser tests run the same loop in CI."})
    return {"title": "From an empty folder to a page in the chat in five steps",
            "subtitle": "Each step works before the next one exists, so you see the page from the first minute.",
            "component": {"type": "canvas", "shapes": s}}


def nesting():
    s = [
        # the host
        {"kind": "rect", "at": [0.4, 0.3, 15.2, 10.2], "fill": "soft", "stroke": "title", "stroke_width": 2, "radius": 10},
        {"kind": "text", "at": [1.0, 0.7, 9], "text": "Claude or ChatGPT", "size": "heading", "color": "title", "bold": True},
        {"kind": "icon", "id": "tok", "at": [12.1, 0.8], "icon": "aws.gen.ssl-padlock", "size": 56, "label": "Your session"},
        # the sandbox
        {"kind": "rect", "at": [1.4, 3.3, 13.2, 6.5], "fill": "white", "stroke": HI, "stroke_width": 3, "dashed": True, "radius": 10},
        {"kind": "text", "at": [2.0, 3.6, 12], "text": "Sandboxed frame: no token, no network unless declared", "size": "caption",
         "color": HI, "bold": True},
        # the page
        {"kind": "rect", "id": "page", "at": [2.4, 4.9, 6.0, 4.0], "fill": HI_SOFT, "radius": 8, "text": "Your page",
         "subtext": "plain TypeScript or React", "size": "heading", "color": "title"},
        {"kind": "rect", "id": "bridge", "at": [10.8, 4.9, 3.4, 4.0], "fill": "white", "stroke": HI, "stroke_width": 2, "radius": 8,
         "text": "McpApp", "subtext": "the bridge, 18 KB", "size": "heading", "color": HI},
        {"kind": "line", "from": "page", "to": "bridge"},
        {"kind": "text", "at": [8.5, 6.05, 2.2], "text": "call(), tell()", "size": "small", "color": "muted", "align": "center"},
        {"kind": "line", "from": [12.5, 4.9], "to": [12.5, 2.75], "color": HI},
        {"kind": "text", "at": [12.75, 3.45, 3], "text": "postMessage", "size": "small", "color": HI},
        # the server
        {"kind": "icon", "id": "srv", "at": [19.9, 2.9], "icon": "aws.gen.server", "size": 80, "label": "Your MCP server",
         "sublabel": "registerAppTool"},
        {"kind": "line", "from": [15.6, 3.45], "to": [19.7, 3.45], "width": 3},
        {"kind": "text", "at": [15.8, 2.35, 4], "text": "tools/call, as the user", "size": "caption", "color": "muted", "align": "center"},
        {"kind": "text", "at": [16.3, 6.8, 7.4], "size": "body", "color": "muted",
         "text": "The host carries every call with the user's own session. Messages from any other window are ignored."},
    ]
    return {"title": "The page never touches a token",
            "subtitle": "It runs in a sandbox inside the chat and asks the host for everything. Only the host talks to your server.",
            "component": {"type": "canvas", "shapes": s}}


deck = {"title": "mcp-app-kit", "theme": "enterprise", "size": "1920x1080",
        "pages": [before_after(), journey(), nesting()]}
out = pathlib.Path(__file__).with_suffix(".json")
out.write_text(json.dumps(deck, indent=2) + "\n")
print("wrote", out)
