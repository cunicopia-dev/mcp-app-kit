/**
 * React hooks over window.McpApp, the bridge the Vite plugin injects into every page.
 *
 *   const { ready, context } = useMcpApp('my-app')
 *   const { data } = useToolResult<Weather>()
 *   const refresh = useCall<Weather>('get_weather')     // refresh.run({ city }), refresh.loading, ...
 *   const theme = useHostTheme()
 */
/// <reference path="../types/mcp-app.d.ts" />
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { CallOptions, HostContext, McpAppApi, McpAppError, ToolResult } from '../types/mcp-app.js'

export type { CallOptions, HostContext, McpAppApi, McpAppError, ToolResult }

function app(): McpAppApi {
  const a = typeof window !== 'undefined' ? window.McpApp : undefined
  if (!a) throw new Error('window.McpApp is missing: build the page with mcp-app-kit/vite, or add the bridge with withBridge()')
  return a
}

// One handshake per page, however many components ask (and StrictMode's double effects).
let initP: Promise<HostContext> | null = null
function initOnce(name: string) {
  initP ??= app().init(name)
  return initP
}

/** A store over one bridge event, for useSyncExternalStore. */
function useBridgeValue<T>(event: string, read: () => T): T {
  const subscribe = useCallback((fn: () => void) => app().on(event as any, fn), [event])
  return useSyncExternalStore(subscribe, read, read)
}

// useSyncExternalStore needs a stable snapshot: the bridge mutates its context object in place,
// so copy it once per change.
let ctxSnap: HostContext = {}
let ctxSeen = false
function readContext(): HostContext {
  if (!ctxSeen && typeof window !== 'undefined' && window.McpApp) {
    ctxSeen = true
    ctxSnap = { ...window.McpApp.context() }
    window.McpApp.on('context', (c) => { ctxSnap = { ...c } })
  }
  return ctxSnap
}

export interface McpAppState {
  /** True once the host answered ui/initialize. */
  ready: boolean
  /** The handshake failed (no host, or the host refused). */
  error: Error | null
  /** The host context: theme, displayMode, locale, safe areas and so on. Updates live. */
  context: HostContext
  /** The bridge itself, for everything the hooks don't cover. */
  app: McpAppApi
}

/**
 * Start the handshake (once per page) and follow the host context.
 * Call it near the top of the tree; the other hooks work in any component.
 */
export function useMcpApp(name = 'mcp-app'): McpAppState {
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<Error | null>(null)
  useEffect(() => {
    let live = true
    initOnce(name).then(() => { if (live) setReady(true) }, (e) => { if (live) setError(e) })
    return () => { live = false }
  }, [name])
  const context = useBridgeValue('context', readContext)
  return { ready, error, context, app: app() }
}

/** The host context alone, live. */
export function useHostContext(): HostContext {
  return useBridgeValue('context', readContext)
}

function systemTheme(): 'light' | 'dark' {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

/** 'light' or 'dark': the host's theme, else the system's. */
export function useHostTheme(): 'light' | 'dark' {
  const ctx = useHostContext()
  return ctx.theme ?? systemTheme()
}

/** 'inline', 'fullscreen' or 'pip'. */
export function useDisplayMode(): string {
  return useHostContext().displayMode ?? 'inline'
}

export interface ToolResultState<T> {
  /** The result the host sent for the tool call that opened the app, or null until it arrives. */
  result: ToolResult | null
  /** Its data: structuredContent, else JSON text, else null. */
  data: T | null
  /** The tool's arguments, which the host sends before the result. */
  input: Record<string, unknown> | null
  /** The arguments while the model is still writing them. */
  partialInput: Record<string, unknown> | null
  /** True when the tool call was cancelled. */
  cancelled: boolean
}

const read = {
  result: () => (typeof window !== 'undefined' && window.McpApp ? window.McpApp.result() : null),
  input: () => (typeof window !== 'undefined' && window.McpApp ? window.McpApp.input() : null),
  partial: () => (typeof window !== 'undefined' && window.McpApp ? window.McpApp.partialInput() : null),
}

/** The tool input and result the host sent. Works in any component, mounted early or late. */
export function useToolResult<T = any>(): ToolResultState<T> {
  const result = useBridgeValue('result', read.result)
  const input = useBridgeValue('input', read.input)
  const partialInput = useBridgeValue('partial', read.partial)
  const [cancelled, setCancelled] = useState(false)
  useEffect(() => app().on('cancelled', () => setCancelled(true)), [])
  const data = useMemo(() => (result ? app().data<T>(result) : null), [result])
  return { result, data, input, partialInput, cancelled }
}

export interface CallState<T> {
  /** Call the tool. Resolves with its data; on failure resolves undefined and sets error. */
  run(args?: object): Promise<T | undefined>
  data: T | null
  error: McpAppError | null
  loading: boolean
  /** Clear data and error. */
  reset(): void
}

/**
 * A tool the app calls through the host, with loading, error and data state.
 * Only the latest run's answer is kept, so a slow earlier call can't overwrite a newer one.
 */
export function useCall<T = any>(tool: string, opts: Omit<CallOptions, 'throwOnError'> = {}): CallState<T> {
  const [state, setState] = useState<{ data: T | null; error: McpAppError | null; loading: boolean }>({ data: null, error: null, loading: false })
  const seq = useRef(0)
  const optsRef = useRef(opts)
  optsRef.current = opts
  useEffect(() => () => { seq.current++ }, [])
  const run = useCallback(async (args?: object) => {
    const n = ++seq.current
    setState((s) => ({ ...s, loading: true, error: null }))
    try {
      const data = await app().json<T>(tool, args, { ...optsRef.current })
      if (n === seq.current) setState({ data, error: null, loading: false })
      return data
    } catch (e) {
      if (n === seq.current) setState((s) => ({ ...s, error: e as McpAppError, loading: false }))
      return undefined
    }
  }, [tool])
  const reset = useCallback(() => { seq.current++; setState({ data: null, error: null, loading: false }) }, [])
  return { run, reset, ...state }
}
