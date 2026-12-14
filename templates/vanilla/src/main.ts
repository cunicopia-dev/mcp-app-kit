/// <reference types="mcp-app-kit/types" />
import './style.css'

const root = document.getElementById('app')!

// The result of the tool call that opened this app. The host sends it after init.
function show(data: unknown) {
  root.replaceChildren(
    McpApp.el('h1', { text: '{{name}}' }),
    McpApp.el('pre', { text: JSON.stringify(data, null, 2) }),
    McpApp.el('div', { class: 'row' }, [
      McpApp.el('button', { text: 'Tell the model', onclick: () => McpApp.tell('The user looked at {{name}}.') }),
      McpApp.el('button', { text: 'Fullscreen', onclick: () => McpApp.fullscreen() }),
    ]),
  )
}

McpApp.init('{{name}}', {
  result: (r) => show(McpApp.data(r) ?? McpApp.text(r)),
}).then(() => show('Waiting for a tool result. In the dev host, pick a tool below and press Run.'))

// Call your server's tools from here: await McpApp.json('my_tool', { ... })
