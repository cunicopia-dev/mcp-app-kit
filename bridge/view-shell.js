/*! mcp-app-kit view shell | Apache-2.0 | https://github.com/cunicopia-dev/mcp-app-kit */
// The page registerViews() serves: it loads whichever view show_view names, mounts its HTML,
// runs its scripts and hands it the data through window.McpView. The server puts the tool
// names in place of __MCP_VIEW_TOOLS__. Shared by the npm and Python packages.
(function () {
  var T = __MCP_VIEW_TOOLS__, root = document.getElementById('mcp-view'), cur = null, subs = [], seq = 0
  function status(text, bad) { var p = document.createElement('p'); p.id = 'mcp-view-status'; if (bad) p.className = 'bad'; p.textContent = text; root.replaceChildren(p) }
  function deliver(fn) { try { fn(view.data, view) } catch (e) { setTimeout(function () { throw e }) } }
  var view = window.McpView = {
    name: null, title: null, data: undefined,
    onData: function (fn) { subs.push(fn); if (view.data !== undefined) deliver(fn) },
    show: function (name, data) { return load({ view: name, data: data }, null) },
  }
  function mount(v, data) {
    var fresh = !cur || cur.name !== v.name || cur.updatedAt !== v.updatedAt
    view.name = v.name; view.title = v.title || v.name; view.data = data === undefined ? null : data
    if (!fresh) { subs.slice().forEach(deliver); return }
    cur = { name: v.name, updatedAt: v.updatedAt }; subs = []
    document.querySelectorAll('[data-mcp-view]').forEach(function (n) { n.remove() })
    var doc = new DOMParser().parseFromString(v.html, 'text/html')
    var scripts = [].slice.call(doc.querySelectorAll('script'))
    scripts.forEach(function (s) { s.remove() })
    doc.head.querySelectorAll('style,link[rel=stylesheet]').forEach(function (n) {
      var c = document.importNode(n, true); c.setAttribute('data-mcp-view', ''); document.head.appendChild(c)
    })
    root.replaceChildren.apply(root, [].slice.call(doc.body.childNodes).map(function (n) { return document.importNode(n, true) }))
    document.title = view.title
    // Scripts parsed by DOMParser never run; fresh script elements do, in document order.
    scripts.forEach(function (s) {
      var n = document.createElement('script')
      for (var i = 0; i < s.attributes.length; i++) n.setAttribute(s.attributes[i].name, s.attributes[i].value)
      // A block per classic script: let/const/class stay scoped to this mount, so showing the view
      // again, or another view declaring the same names, doesn't throw "already declared".
      var classic = !s.type || /^(text|application)\/(java|ecma)script$/i.test(s.type)
      n.setAttribute('data-mcp-view', ''); n.textContent = classic ? '{\n' + s.textContent + '\n}' : s.textContent
      document.body.appendChild(n)
    })
  }
  function load(d, given) {
    var n = ++seq
    if (given && given.name === d.view && typeof given.html === 'string') { mount(given, d.data); return Promise.resolve() }
    if (!cur || cur.name !== d.view) status('Loading ' + d.view + '…')
    return McpApp.json(T.get, { name: d.view }, { timeoutMs: 15000 }).then(function (v) {
      if (n === seq) mount(v, d.data)
    }, function (e) { if (n === seq) status('Could not load view "' + d.view + '": ' + e.message, true) })
  }
  McpApp.init('views', {
    result: function (r) {
      if (r.isError) { status(McpApp.text(r) || 'The tool failed.', true); return }
      var d = McpApp.data(r)
      if (d && d.view) load(d, r._meta && r._meta['mcp-app-kit/view'])
    },
  }).catch(function (e) { status('Not connected to a host: ' + e.message, true) })
})()
