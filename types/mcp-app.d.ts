/**
 * Types for window.McpApp, the bridge every mcp-app-kit page gets.
 * Add to your tsconfig: "types": ["mcp-app-kit/types"]
 */

export interface ToolResult {
  content: { type: string; text?: string; [k: string]: unknown }[]
  structuredContent?: Record<string, unknown>
  isError?: boolean
}

export type McpAppErrorCode = 'tool_error' | 'timeout' | 'aborted' | 'host_error' | 'unsupported'
export interface McpAppError extends Error { name: 'McpAppError'; code: McpAppErrorCode; tool?: string; result?: ToolResult }

export interface CallOptions {
  /** Reject with a McpAppError instead of resolving when the tool returns isError. */
  throwOnError?: boolean
  /** Reject after this long. The host cannot cancel the call; this stops waiting for it. */
  timeoutMs?: number
  /** Same, driven by an AbortController. */
  signal?: AbortSignal
}

export interface HostContext {
  theme?: 'light' | 'dark'
  displayMode?: 'inline' | 'fullscreen' | 'pip'
  availableDisplayModes?: string[]
  platform?: 'web' | 'desktop' | 'mobile'
  userAgent?: string
  locale?: string
  timeZone?: string
  [k: string]: unknown
}

export interface Capabilities {
  webgl: boolean; webgl2: boolean; webgpu: boolean
  offscreenCanvas: boolean; worker: boolean; wasm: boolean
  sharedArrayBuffer: boolean; crossOriginIsolated: boolean
  audio: boolean; touch: boolean; reducedMotion: boolean
  devicePixelRatio: number; cores: number | null; memoryGb: number | null
  renderer: string | null; vendor: string | null; maxTexture: number | null
  displayMode: string | null; host: string | null; platform: string | null
}
/** probe() adds what actually works, which a host's policy can make differ from "the API exists". */
export interface ProbedCapabilities extends Capabilities { wasmWorks: boolean; workerWorks: boolean; webgpuAdapter: boolean }

export interface Diagnostic { kind: 'error' | 'asset' | 'rejection' | 'csp' | 'listener'; message: string; url?: string; line?: number; directive?: string }

export interface McpAppEvents {
  context: HostContext
  displaymode: string
  theme: string
  visibility: boolean
  teardown: void
  busy: number
  result: ToolResult
  input: Record<string, unknown>
  error: Diagnostic
}

export interface McpAppApi {
  readonly version: string
  init(name: string, handlers?: {
    result?(r: ToolResult): void
    input?(args: Record<string, unknown>): void
    context?(c: HostContext): void
    teardown?(): void
  }): Promise<HostContext>
  call(tool: string, args?: object, opts?: CallOptions): Promise<ToolResult>
  /** call() that throws on a tool error and returns the result's data (structuredContent, else parsed JSON text). */
  json<T = any>(tool: string, args?: object, opts?: CallOptions): Promise<T>
  data<T = any>(r: ToolResult): T | null
  text(r: ToolResult): string
  /** Calls in flight, for loading states. Also emitted as the 'busy' event. */
  busy(): number
  /** Tell the model what the user just did, so its next turn matches the screen. */
  tell(text: string): Promise<void>
  /** Post a message into the conversation as the user. */
  message(text: string): Promise<unknown>
  openLink(url: string): Promise<unknown>
  fullscreen(): Promise<void>
  inline(): Promise<void>
  context(): HostContext
  on<K extends keyof McpAppEvents>(event: K, fn: (arg: McpAppEvents[K]) => void): () => void
  capabilities(): Capabilities
  probe(): Promise<ProbedCapabilities>
  el(tag: string, attrs?: Record<string, unknown>, kids?: (Node | string | null | false | undefined)[]): HTMLElement
  toast(message: string): void
  /** Any host request, for protocol methods this API doesn't wrap. */
  raw(method: string, params?: object): Promise<any>
}

declare global {
  interface Window { McpApp: McpAppApi }
  const McpApp: McpAppApi
}
