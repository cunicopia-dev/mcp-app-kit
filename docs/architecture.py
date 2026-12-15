"""Builds docs/architecture.json, the slate deck for mcp-app-kit: one system at three altitudes.

Run: python3 docs/architecture.py && slate render docs/architecture.json -o docs/architecture

Real data:
- the text answer has the dice example's own shape: `Rolled ${rolls} (total ${total})`
- 23 KB is `vite build examples/dice` (22,659 bytes); the bridge is 17,870 bytes unminified
- message names are the ones bridge/bridge.js sends and handles
- the strict sandbox is `sandbox="allow-scripts"` with srcdoc, an opaque origin, as hosts run it
"""
import json
import pathlib


def T(at, text, **kw):
    return {"kind": "text", "at": at, "text": text, **kw}


def label(at, text, **kw):
    return T(at, text, style="label", **kw)


def line(a, b, **kw):
    return {"kind": "line", "from": a, "to": b, **kw}


# ---------------------------------------------------------------- functional
def functional():
    jobs = [
        "**The answer can be a page**, sized to fit, in the chat's light or dark theme.",
        "**Roll again** calls your server's `reroll` through the host, as the signed-in user.",
        "**Tell Claude** updates what the model knows, so its next turn matches the screen.",
        "**The same page** works in Claude and ChatGPT. Its calls go through the chat app, so it needs no token of its own.",
    ]
    s = [
        {"kind": "glyph", "id": "you", "at": [52, 54], "name": "person", "size": 80, "label": "You",
         "sublabel": "“roll four dice”", "label_width": 220, "label_size": 22},
        {"kind": "glyph", "id": "model", "at": [290, 54], "name": "agent", "size": 80, "label": "Claude",
         "sublabel": "calls roll_dice", "label_width": 220, "label_size": 22},
        {"kind": "glyph", "id": "server", "at": [528, 54], "name": "server", "size": 80, "label": "Your server",
         "sublabel": "text + data", "label_width": 220, "label_size": 22},
        line("you", "model"), line("model", "server"),
        line([570, 54], [720, 54], color="accent", text="the page"),
        label([0, 236], "without an app", color="dim"),
        {"kind": "rect", "at": [0, 266, 600, 62], "fill": "surface", "radius": 18},
        T([28, 284, 560], "Rolled 2, 4, 6, 3 (total 15)", font="mono", size=20, color="muted"),
        T([0, 344, 600], "To roll again, the user asks again, and the model answers again.", size=18, color="muted"),
        label([0, 424], "with mcp-app-kit"),
    ]
    for i, j in enumerate(jobs):
        y = 458 + 62 * i
        s += [{"kind": "badge", "at": [14, y + 13], "n": i + 1}, T([44, y, 560], j, size=18, color="muted")]

    # the hero: a chat window with the app inside it
    s += [
        {"kind": "rect", "at": [720, 0, 1008, 640], "fill": "surface", "stroke": "rule", "stroke_width": 2, "radius": 26},
        *[{"kind": "circle", "at": [754 + 22 * k, 32], "r": 7, "fill": c} for k, c in enumerate(["danger", "dim", "dim"])],
        T([830, 20], "Claude", font="mono", size=16, color="dim"),
        {"kind": "rect", "at": [720, 62, 1008, 2], "fill": "rule"},
        {"kind": "rect", "at": [1356, 88, 340, 56], "fill": "background", "radius": 18, "text": "Roll four dice.", "size": 20},
        T([760, 168, 700], "Here's your roll. You can roll again from the app.", size=20, color="text"),
        {"kind": "rect", "at": [760, 222, 936, 380], "fill": "background", "stroke": "accent", "stroke_width": 3,
         "glow": True, "radius": 20},
        T([786, 238], "ui://dice/app.html", font="mono", size=14, color="dim"),
        T([786, 270, 200], "15", font="display", size=132, color="ink"),
        *[{"kind": "rect", "at": [1010 + 106 * k, 296, 86, 86], "fill": "surface", "stroke": "ink", "stroke_width": 3,
           "radius": 16, "text": str(n), "size": 36} for k, n in enumerate([2, 4, 6, 3])],
        T([1010, 400, 420], "d6 × 4 · total 15", font="mono", size=15, color="dim"),
        {"kind": "rect", "at": [786, 492, 220, 64], "fill": "accent", "radius": "pill", "text": "Roll again",
         "color": "background", "size": 22},
        {"kind": "rect", "at": [1026, 492, 220, 64], "fill": "none", "stroke": "ink", "stroke_width": 2, "radius": "pill",
         "text": "Tell Claude", "size": 22},
        T([1290, 498, 380], "`reroll` is hidden from the model, so the page calls it and Claude doesn't.", size=16, color="muted"),
        {"kind": "badge", "at": [1696, 222], "n": 1},
        {"kind": "badge", "at": [1006, 492], "n": 2},
        {"kind": "badge", "at": [1246, 492], "n": 3},
        {"kind": "badge", "at": [1696, 32], "n": 4},
    ]
    return {
        "view": "functional",
        "title": "mcp-app-kit lets an MCP tool answer with a *web page*.",
        "subtitle": "A toolkit for MCP servers, the programs that give Claude and ChatGPT tools. When a tool runs, the chat can show a small web page you built, alongside the text reply.",
        "why": "With text alone, the user asks again to change anything. With a page, they can act on the answer where it is, and the page can **tell the model** what they did.",
        "component": {"type": "canvas", "grid": "px", "shapes": s},
    }


# ---------------------------------------------------------------- hybrid
def hybrid():
    page_code = ("McpApp.init('dice', {\n  result: (r) => show(McpApp.data(r)),\n})\n\n"
                 "await *McpApp.json*('reroll', args)\n*McpApp.tell*('The user rolled 15')")
    server_code = ("*registerAppTool*(server, {\n  name: 'roll_dice',\n  app: {\n    uri: 'ui://dice/app.html',\n"
                   "    html, csp: { connectDomains: [] },\n  },\n  handler,\n})")
    steps = [("npx mcp-app-kit init", "a working app"), ("npm run dev", "mock tools answer"),
             ("strict sandbox", "the built file, as hosts run it"), ("vite build", "one 23 KB file"),
             ("registerAppTool", "in the chat")]
    s = [
        # your page
        {"kind": "rect", "at": [0, 0, 520, 450], "fill": "surface", "radius": 22},
        T([32, 26], "src/main.ts · built by Vite", font="mono", size=16, color="dim"),
        T([32, 52, 460], "**Your page**", size=26, color="ink"),
        T([32, 106, 470], page_code, font="mono", size=16, color="text", leading=1.55),
        T([32, 318, 460], "With React: `useToolResult()`, `useCall('reroll')`, `useHostTheme()`.", size=16, color="muted"),
        T([32, 392, 460], "*bridge* · window.McpApp · 18 KB, no dependencies", font="mono", size=14, color="dim"),
        # the host, holding the frame
        line([520, 150], [600, 150], color="accent"),
        {"kind": "rect", "at": [604, 0, 520, 450], "fill": "surface", "stroke": "accent", "stroke_width": 4,
         "glow": True, "radius": 40},
        T([644, 26], "Claude · ChatGPT", font="mono", size=16, color="dim"),
        T([644, 52, 440], "**The host**", size=26, color="ink"),
        label([644, 110], "page → host"),
        T([644, 136, 450], "`ui/initialize` · `tools/call`\n`ui/update-model-context` · `ui/message`", font="mono", size=15,
          color="text", leading=1.6),
        label([644, 220], "host → page"),
        T([644, 246, 450], "`…/tool-input` · `…/tool-result`\n`…/host-context-changed`", font="mono", size=15,
          color="text", leading=1.6),
        T([644, 320, 440], "It shows the page in a frame and makes the page's calls **with the user's session**.",
          size=16, color="muted"),
        T([644, 396, 450], "*postMessage* ← your page · your server → *MCP*", font="mono", size=14, color="dim"),
        line([1124, 150], [1204, 150], color="accent"),
        # your server
        {"kind": "rect", "at": [1208, 0, 520, 450], "fill": "surface", "radius": 22},
        T([1240, 26], "mcp-app-kit/server", font="mono", size=16, color="dim"),
        T([1240, 52, 460], "**Your MCP server**", size=26, color="ink"),
        T([1240, 106, 470], server_code, font="mono", size=16, color="text", leading=1.55),
        T([1240, 330, 460], "Writes the MCP Apps keys **and** the `openai/*` keys. `visibility: ['app']` hides `reroll` from the model.",
          size=16, color="muted"),
        T([1240, 400, 460], "Python: *register_app_tool* for FastMCP, same JSON", font="mono", size=14, color="dim"),
        label([0, 506], "while you build · the dev host runs your page the way a host does"),
    ]
    for i, (cmd, what) in enumerate(steps):
        x = 352 * i
        last = i == len(steps) - 1
        s += [{"kind": "rect", "id": f"st{i}", "at": [x, 548, 300, 64], "radius": "pill",
               "fill": "accent" if last else "surface", "text": cmd, "size": 18,
               "color": "background" if last else "ink"},
              T([x, 626, 300], what, size=16, color="accent" if last else "muted", align="center")]
        if i:
            s.append(line(f"st{i - 1}", f"st{i}", color="accent" if last else "line"))
    return {
        "view": "hybrid",
        "title": "How mcp-app-kit connects your page, the chat and *your server*.",
        "subtitle": "Vite builds your page with the `McpApp` bridge inside. The host, the chat app (Claude or ChatGPT), shows it and relays its calls. `registerAppTool` serves it next to the tool that opens it.",
        "why": "You write a web page and a tool. The kit handles the message protocol, the metadata both hosts read, and the single-file build.",
        "component": {"type": "canvas", "grid": "px", "shapes": s},
    }


# ---------------------------------------------------------------- technical
def technical():
    lessons = [
        "**Replies come from the parent window.** The bridge ignores other windows, so another frame can't resolve your calls.",
        "**Measure at max-content**, on the next frame, so the page can grow past its first size.",
        "**el() sets text, not markup**, so data from a tool doesn't become HTML.",
        "**probe(), not feature tests.** A sandbox can block WebAssembly or workers that exist on paper.",
    ]
    s = [
        # the host page, holding the locked frame
        {"kind": "rect", "at": [0, 0, 1180, 500], "fill": "surface", "stroke": "rule", "stroke_width": 2, "radius": 28},
        T([30, 22], "host page · claude.ai, chatgpt.com", font="mono", size=15, color="dim"),
        {"kind": "rect", "at": [30, 70, 470, 400], "fill": "background", "stroke": "accent", "stroke_width": 3,
         "dashed": True, "radius": 18, "glow": True},
        T([58, 90, 420], "sandbox=\"allow-scripts\" · opaque origin", font="mono", size=14, color="accent"),
        T([58, 130, 420], "**Your page**", size=26, color="ink"),
        T([58, 180, 420], "bridge.js · `window.McpApp`\nnetwork: the domains in `connectDomains`\nno access to the host's cookies or storage",
          font="mono", size=15, color="text", leading=1.75),
        {"kind": "glyph", "at": [420, 392], "name": "window", "size": 74, "color": "ink", "fill": "surface"},
        # messages across the boundary
        label([540, 74], "page → host"),
        line([500, 108], [860, 108], color="accent"),
        T([540, 124, 300], "`ui/initialize`\n`tools/call` · `resources/read`\n`ui/update-model-context`\n`ui/message` · `ui/open-link`\n`…/size-changed`",
          font="mono", size=14, color="text", leading=1.6),
        label([540, 296], "host → page"),
        line([860, 330], [500, 330], color="line"),
        T([540, 346, 300], "`…/tool-input` · `…/tool-result`\n`…/host-context-changed`\n`…/tool-cancelled` · teardown",
          font="mono", size=14, color="text", leading=1.6),
        T([540, 450, 320], "JSON-RPC 2.0 over postMessage", font="mono", size=13, color="dim"),
        # the host core: the only holder of the session
        {"kind": "rect", "id": "host", "at": [870, 90, 280, 330], "fill": "background", "stroke": "ink", "stroke_width": 2,
         "radius": 18},
        {"kind": "glyph", "at": [1010, 170], "name": "lock", "size": 76, "color": "ink", "fill": "surface"},
        T([884, 236, 252], "**The host**\nholds the user's session and token", size=18, color="muted", align="center"),
        T([884, 330, 252], "the window the\nbridge listens to", font="mono", size=14, color="dim", align="center"),
        # your server, reached only through the host
        {"kind": "glyph", "id": "server", "at": [1540, 254], "name": "server", "size": 110, "label": "Your MCP server",
         "sublabel": "HTTP or stdio"},
        line([1150, 254], [1474, 254], color="accent", text="tools/call · as the user"),
        T([1350, 400, 380], "The page's tool calls go through the host, with the user's session.",
          size=16, color="muted", align="center"),
        label([0, 548], "lessons built into the bridge"),
    ]
    for i, l in enumerate(lessons):
        s.append(T([440 * i, 584, 400], l, size=17, color="muted"))
    return {
        "view": "technical",
        "title": "How the page runs: in a *sandboxed frame*, through the host.",
        "subtitle": "The page sends JSON-RPC messages to the host, the chat app, with `postMessage`. The host calls your server over MCP.",
        "why": "The page runs inside someone else's chat, next to their session. The sandbox, your CSP and the bridge limit **what it can reach**.",
        "note": "Message names from bridge/bridge.js.",
        "component": {"type": "canvas", "grid": "px", "shapes": s},
    }


deck = {"title": "mcp-app-kit", "theme": "paper", "size": "1920x1080",
        "pages": [functional(), hybrid(), technical()]}
out = pathlib.Path(__file__).with_suffix(".json")
out.write_text(json.dumps(deck, indent=1, ensure_ascii=False) + "\n")
print("wrote", out)
