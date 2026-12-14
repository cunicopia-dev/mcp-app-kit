import { useState } from 'react'
import { useCall, useHostTheme, useMcpApp, useToolResult } from 'mcp-app-kit/react'

type Greeting = { greeting: string; name: string; at: string }

export function App() {
  const { ready, error, app } = useMcpApp('{{name}}')
  // The result of the tool call that opened this app. In the dev host, run a tool below the frame.
  const { data } = useToolResult<Greeting>()
  // A tool the app calls itself, through the host.
  const greet = useCall<Greeting>('greet', { timeoutMs: 10_000 })
  const theme = useHostTheme()
  const [name, setName] = useState('')

  if (error) return <p className="mute">Not connected to a host: {error.message}</p>
  if (!ready) return <p className="mute">Connecting…</p>

  const shown = greet.data ?? data
  return (
    <>
      <h1>{'{{name}}'}</h1>
      {shown
        ? <p className="big">{shown.greeting}, {shown.name}!</p>
        : <p className="mute">Waiting for a tool result. In the dev host, pick get_greeting and press Run.</p>}
      <form className="row" onSubmit={(e) => { e.preventDefault(); greet.run({ name }) }}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" aria-label="Name" />
        <button className="primary" disabled={greet.loading}>{greet.loading ? 'Greeting…' : 'Greet'}</button>
        <button type="button" onClick={() => app.tell(`The user is looking at a greeting for ${shown?.name ?? 'nobody yet'}.`)}>Tell the model</button>
      </form>
      {greet.error && <p className="bad">{greet.error.code}: {greet.error.message}</p>}
      <p className="mute small">Theme: {theme}</p>
    </>
  )
}
