/*! mcp-app-kit bridge | Apache-2.0 | https://github.com/cunicopia-dev/mcp-app-kit */
// window.McpApp: the page side of an MCP App (io.modelcontextprotocol/ui). It speaks the
// host's postMessage JSON-RPC, so the page never holds a token and never talks to the
// server itself: every tool call goes through the host, with the user's own session.
// No dependencies, no build step, ES5 so it runs anywhere a host puts it.
(function () {
  if (window.McpApp) return
  var PROTOCOL = '2026-01-26'
  var nextId = 1, pending = {}, handlers = {}, ctx = {}, listeners = {}

  function send(m) { m.jsonrpc = '2.0'; window.parent.postMessage(m, '*') }
  function request(method, params) {
    return new Promise(function (res, rej) {
      var id = nextId++
      pending[id] = { res: res, rej: rej }
      send({ id: id, method: method, params: params || {} })
    })
  }
  function notify(method, params) { send({ method: method, params: params || {} }) }

  function emit(name, arg) {
    ;(listeners[name] || []).slice().forEach(function (fn) {
      try { fn(arg) } catch (e) { if (name !== 'error') emit('error', { kind: 'listener', message: String(e && e.message || e) }) }
    })
  }

  function applyContext(c) {
    if (!c) return
    var prevMode = ctx.displayMode, prevTheme = ctx.theme
    for (var k in c) ctx[k] = c[k]
    var root = document.documentElement
    if (c.theme) root.setAttribute('data-theme', c.theme)
    var st = c.styles
    if (st && st.variables) for (var v in st.variables) { if (st.variables[v]) root.style.setProperty(v, st.variables[v]) }
    if (st && st.css && st.css.fonts) { var f = document.createElement('style'); f.textContent = st.css.fonts; document.head.appendChild(f) }
    if (c.displayMode) root.setAttribute('data-display', c.displayMode)
    if (handlers.context) handlers.context(ctx)
    emit('context', ctx)
    if (c.displayMode && c.displayMode !== prevMode) emit('displaymode', c.displayMode)
    if (c.theme && c.theme !== prevTheme) emit('theme', c.theme)
  }

  window.addEventListener('message', function (ev) {
    if (ev.source !== window.parent) return
    var m = ev.data
    if (!m || m.jsonrpc !== '2.0') return
    if (m.method === undefined && m.id !== undefined) {
      var p = pending[m.id]
      if (!p) return
      delete pending[m.id]
      if (m.error) p.rej(Object.assign(new Error(m.error.message || 'request failed'), { code: m.error.code }))
      else p.res(m.result)
      return
    }
    if (m.id !== undefined) {
      if (m.method === 'ui/resource-teardown') { if (handlers.teardown) handlers.teardown(); emit('teardown'); send({ id: m.id, result: {} }) }
      else if (m.method === 'ping') send({ id: m.id, result: {} })
      else send({ id: m.id, error: { code: -32601, message: 'method not found: ' + m.method } })
      return
    }
    var params = m.params || {}
    if (m.method === 'ui/notifications/tool-result') { if (handlers.result) handlers.result(params); emit('result', params) }
    else if (m.method === 'ui/notifications/tool-input') { if (handlers.input) handlers.input(params.arguments || {}); emit('input', params.arguments || {}) }
    else if (m.method === 'ui/notifications/host-context-changed') applyContext(params)
  })

  // Size reporting. The host sizes an inline frame from what the page reports, so the page
  // must be measured as if the frame had no height of its own. A page that styles html/body
  // as height:100% would otherwise always measure exactly as tall as the frame and never grow.
  var lastH = 0
  function reportSize() {
    var de = document.documentElement
    if (!de || !document.body) return
    var prev = de.style.height
    de.style.height = 'max-content'
    var h = Math.ceil(de.getBoundingClientRect().height)
    de.style.height = prev
    if (h && h !== lastH) { lastH = h; notify('ui/notifications/size-changed', { width: Math.ceil(de.clientWidth), height: h }) }
  }
  // Measure on the next frame, not inside the observer callback: measuring changes the
  // document, and doing that inside the callback is what raises "ResizeObserver loop".
  var sizeQueued = false
  function queueSize() { if (sizeQueued) return; sizeQueued = true; requestAnimationFrame(function () { sizeQueued = false; reportSize() }) }
  function watchSize() {
    if (window.ResizeObserver && document.body) { var ro = new ResizeObserver(queueSize); ro.observe(document.body); ro.observe(document.documentElement) }
  }
  if (document.body) watchSize(); else document.addEventListener('DOMContentLoaded', watchSize)

  // Keys typed in the frame never reach the host page. Escape is forwarded so a host (and the
  // dev host) can leave fullscreen; hosts that don't know the notification ignore it.
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') notify('mcp-app-kit/notifications/escape') })
  document.addEventListener('visibilitychange', function () { emit('visibility', !document.hidden) })

  function dataOf(result) {
    if (!result) return null
    if (result.structuredContent) return result.structuredContent
    var t = textOf(result)
    try { return JSON.parse(t) } catch (e) { return null }
  }
  function textOf(result) {
    var c = (result && result.content) || []
    for (var i = 0; i < c.length; i++) if (c[i].type === 'text') return c[i].text
    return ''
  }
  function AppError(message, props) {
    var e = new Error(message); e.name = 'McpAppError'
    for (var k in props) e[k] = props[k]
    return e
  }

  var inflight = 0
  function plainCall(name, args) { return request('tools/call', { name: name, arguments: args || {} }) }

  var api = {
    version: '0.1.0',

    // Handshake with the host. handlers: { result(toolResult), input(args), context(hostContext), teardown() }
    init: function (name, h) {
      handlers = h || {}
      return request('ui/initialize', {
        appInfo: { name: name, version: api.version },
        appCapabilities: { availableDisplayModes: ['inline', 'fullscreen'] },
        protocolVersion: PROTOCOL
      }).then(function (r) {
        applyContext(r && r.hostContext)
        notify('ui/notifications/initialized')
        reportSize()
        return ctx
      })
    },

    // call(tool, args)        -> resolves with the result, isError included
    // call(tool, args, opts)  -> {throwOnError, timeoutMs, signal}: rejects with a McpAppError instead
    call: function (name, args, opts) {
      opts = opts || {}
      inflight++; emit('busy', inflight)
      return new Promise(function (resolve, reject) {
        var timer = null, settled = false
        function finish(fn, v) { if (settled) return; settled = true; clearTimeout(timer); inflight--; emit('busy', inflight); fn(v) }
        if (opts.timeoutMs) timer = setTimeout(function () { finish(reject, AppError(name + ' timed out after ' + opts.timeoutMs + ' ms', { code: 'timeout', tool: name })) }, opts.timeoutMs)
        if (opts.signal) {
          if (opts.signal.aborted) return finish(reject, AppError('aborted', { code: 'aborted', tool: name }))
          // Stops waiting. The host cannot cancel a call that already left.
          opts.signal.addEventListener('abort', function () { finish(reject, AppError('aborted', { code: 'aborted', tool: name })) })
        }
        plainCall(name, args).then(function (r) {
          if (opts.throwOnError && r && r.isError) finish(reject, AppError(textOf(r) || name + ' failed', { code: 'tool_error', tool: name, result: r }))
          else finish(resolve, r)
        }, function (e) {
          var code = e && e.code === -32601 ? 'unsupported' : 'host_error'
          finish(reject, AppError((e && e.message) || 'call failed', { code: code, tool: name }))
        })
      })
    },
    // The result's data (structuredContent, else JSON text). Throws a McpAppError on a tool error.
    json: function (name, args, opts) {
      opts = opts || {}; opts.throwOnError = true
      return api.call(name, args, opts).then(dataOf)
    },
    data: dataOf,
    text: textOf,
    busy: function () { return inflight },

    // Tell the model what the user just did, so its next turn matches the screen. Silent.
    tell: function (text) { return request('ui/update-model-context', { content: [{ type: 'text', text: text }] }).catch(function () {}) },
    // Post a message into the conversation as the user.
    message: function (text) { return request('ui/message', { role: 'user', content: [{ type: 'text', text: text }] }) },
    openLink: function (url) { return request('ui/open-link', { url: url }) },
    fullscreen: function () { return request('ui/request-display-mode', { mode: 'fullscreen' }).catch(function () {}) },
    inline: function () { return request('ui/request-display-mode', { mode: 'inline' }).catch(function () {}) },
    context: function () { return ctx },
    raw: request,

    // Events: 'context' | 'displaymode' | 'theme' | 'visibility' | 'teardown' | 'busy' | 'result' | 'input' | 'error'
    on: function (name, fn) {
      ;(listeners[name] = listeners[name] || []).push(fn)
      return function () { listeners[name] = (listeners[name] || []).filter(function (f) { return f !== fn }) }
    },

    // DOM builder: text and attributes only, so data can never become markup.
    el: function (tag, attrs, kids) {
      var e = document.createElement(tag)
      if (attrs) for (var k in attrs) {
        var v = attrs[k]
        if (v == null || v === false) continue
        if (k === 'class') e.className = v
        else if (k === 'text') e.textContent = v
        else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v)
        else e.setAttribute(k, v === true ? '' : v)
      }
      ;(kids || []).forEach(function (c) {
        if (c == null || c === false) return
        e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c)
      })
      return e
    },
    toast: function (msg) {
      var t = document.getElementById('mcp-app-toast')
      if (!t) { t = document.createElement('div'); t.id = 'mcp-app-toast'; document.body.appendChild(t) }
      t.textContent = msg; t.className = 'show'
      clearTimeout(t._h); t._h = setTimeout(function () { t.className = '' }, 3500)
    }
  }

  // What this host and device can do. A host's sandbox can block an API that exists,
  // so probe() actually tries the things a policy can silently break.
  var caps = null, probed = null
  api.capabilities = function () {
    if (caps) return caps
    var n = window.navigator || {}
    caps = {
      webgl: false, webgl2: false, webgpu: !!n.gpu, offscreenCanvas: typeof OffscreenCanvas !== 'undefined',
      worker: typeof Worker !== 'undefined', wasm: typeof WebAssembly === 'object', sharedArrayBuffer: typeof SharedArrayBuffer !== 'undefined',
      crossOriginIsolated: !!window.crossOriginIsolated, audio: typeof AudioContext !== 'undefined' || typeof window.webkitAudioContext !== 'undefined',
      touch: 'ontouchstart' in window || (n.maxTouchPoints || 0) > 0, devicePixelRatio: window.devicePixelRatio || 1,
      cores: n.hardwareConcurrency || null, memoryGb: n.deviceMemory || null,
      reducedMotion: !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches),
      renderer: null, vendor: null, maxTexture: null,
      displayMode: ctx.displayMode || null, host: ctx.userAgent || null, platform: ctx.platform || null
    }
    try {
      var c = document.createElement('canvas')
      var gl2 = c.getContext && c.getContext('webgl2'), gl = gl2 || (c.getContext && (c.getContext('webgl') || c.getContext('experimental-webgl')))
      caps.webgl2 = !!gl2; caps.webgl = !!gl
      if (gl) {
        caps.maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE)
        var x = gl.getExtension('WEBGL_debug_renderer_info')
        if (x) { caps.renderer = gl.getParameter(x.UNMASKED_RENDERER_WEBGL); caps.vendor = gl.getParameter(x.UNMASKED_VENDOR_WEBGL) }
      }
    } catch (e) { /* a blocked context is a false, not an error */ }
    return caps
  }
  api.probe = function () {
    if (probed) return probed
    var out = api.capabilities()
    var wasm = new Promise(function (res) {
      try { WebAssembly.instantiate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])).then(function () { res(true) }, function () { res(false) }) } catch (e) { res(false) }
    })
    var worker = new Promise(function (res) {
      try {
        var w = new Worker(URL.createObjectURL(new Blob(['postMessage(1)'])))
        var t = setTimeout(function () { try { w.terminate() } catch (e) {} res(false) }, 1500)
        w.onmessage = function () { clearTimeout(t); w.terminate(); res(true) }
        w.onerror = function () { clearTimeout(t); res(false) }
      } catch (e) { res(false) }
    })
    var gpu = new Promise(function (res) {
      var g = window.navigator && window.navigator.gpu
      if (!g) return res(false)
      g.requestAdapter().then(function (a) { res(!!a) }, function () { res(false) })
    })
    probed = Promise.all([wasm, worker, gpu]).then(function (r) {
      out.wasmWorks = r[0]; out.workerWorks = r[1]; out.webgpuAdapter = r[2]
      return out
    })
    return probed
  }

  // Diagnostics. Errors inside a sandboxed frame are invisible to the person debugging it,
  // so they become 'error' events, and a notification the dev host shows (real hosts ignore it).
  var seen = {}, count = 0, windowStart = Date.now()
  function diagnose(d) {
    var key = d.kind + '|' + d.message + '|' + (d.url || '')
    if (seen[key]) return
    seen[key] = 1
    if (Date.now() - windowStart > 60000) { windowStart = Date.now(); count = 0 }
    if (count++ >= 15) return
    emit('error', d)
    notify('mcp-app-kit/notifications/diagnostic', d)
  }
  window.addEventListener('error', function (e) {
    var t = e.target
    if (t && t !== window && (t.src || t.href)) diagnose({ kind: 'asset', message: 'failed to load <' + String(t.tagName).toLowerCase() + '>', url: t.src || t.href })
    // The browser's harmless "ResizeObserver loop" notices are not the app's bugs.
    else if (!/^ResizeObserver loop/.test(e.message || '')) diagnose({ kind: 'error', message: String(e.message || 'error'), url: e.filename, line: e.lineno })
  }, true)
  window.addEventListener('unhandledrejection', function (e) { var r = e.reason; diagnose({ kind: 'rejection', message: String((r && r.message) || r) }) })
  window.addEventListener('securitypolicyviolation', function (e) {
    diagnose({ kind: 'csp', message: e.violatedDirective + ' blocked ' + (e.blockedURI || 'inline'), url: e.blockedURI, directive: e.violatedDirective })
  })

  window.McpApp = api
})()
