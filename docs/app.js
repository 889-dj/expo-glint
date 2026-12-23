(function () {
  var DATA = window.GLINT;
  var DOCS = window.GLINT_DOCS;
  var comps = DATA.components;
  var byId = {};
  comps.forEach(function (c) { byId[c.id] = c; });
  var docById = {};
  DOCS.forEach(function (d) { docById[d.id] = d; });

  // For local development: ?app=http://localhost:8081/ points the previews at the live Expo dev server.
  var APPBASE = new URLSearchParams(location.search).get("app") || "app/";
  var RAW = "https://raw.githubusercontent.com/889-dj/expo-glint/main";
  var CLI = "npx expo-glint";

  var shell = document.getElementById("shell");
  var nav = document.getElementById("nav");
  var main = document.getElementById("main");
  var search = document.getElementById("search");
  var query = "";
  var catFilter = "All";
  var tab = "preview";
  var activeFile = 0;

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function addCmd(id) { return CLI + " add " + id; }
  function matches(c) {
    if (!query) return true;
    var q = query.toLowerCase();
    return c.name.toLowerCase().indexOf(q) > -1 || c.id.indexOf(q) > -1 || c.category.toLowerCase().indexOf(q) > -1;
  }

  /* ---------- tiny markdown ---------- */
  function inline(s) {
    return esc(s)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, function (_, t, u) {
        var ext = /^https?:/.test(u);
        return '<a href="' + u + '"' + (ext ? ' target="_blank" rel="noreferrer"' : "") + ">" + t + "</a>";
      });
  }
  function md(src) {
    var lines = src.replace(/\{\{count\}\}/g, comps.length).trim().split("\n");
    var out = [], i = 0, list = null;
    function closeList() { if (list) { out.push("</" + list + ">"); list = null; } }
    while (i < lines.length) {
      var l = lines[i];
      var fence = l.match(/^```(\w*)/);
      if (fence) {
        closeList();
        var code = [];
        i++;
        while (i < lines.length && !/^```/.test(lines[i])) { code.push(lines[i]); i++; }
        var lang = fence[1] || "plaintext";
        var text = code.join("\n");
        out.push('<div class="code"><div class="bar"><span>' + (fence[1] || "") + '</span><button class="copy" data-copy="' + esc(text) + '">Copy</button></div><pre><code class="language-' + lang + '">' + esc(text) + "</code></pre></div>");
        i++;
        continue;
      }
      var h = l.match(/^(#{2,3}) (.*)/);
      if (h) { closeList(); out.push("<h" + h[1].length + ">" + inline(h[2]) + "</h" + h[1].length + ">"); i++; continue; }
      var ul = l.match(/^- (.*)/);
      var ol = l.match(/^\d+\. (.*)/);
      if (ul || ol) {
        var kind = ul ? "ul" : "ol";
        if (list !== kind) { closeList(); out.push("<" + kind + ">"); list = kind; }
        out.push("<li>" + inline((ul || ol)[1]) + "</li>");
        i++;
        continue;
      }
      if (!l.trim()) { closeList(); i++; continue; }
      closeList();
      var para = [l];
      i++;
      while (i < lines.length && lines[i].trim() && !/^(```|#{2,3} |- |\d+\. )/.test(lines[i])) { para.push(lines[i]); i++; }
      out.push("<p>" + inline(para.join(" ")) + "</p>");
    }
    closeList();
    return out.join("\n");
  }

  /* ---------- routing ---------- */
  function route() {
    var parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
    if (!parts.length) return { name: "home" };
    if (parts[0] === "docs") return { name: "doc", id: docById[parts[1]] ? parts[1] : "introduction" };
    if (parts[0] === "components") return parts[1] && byId[parts[1]] ? { name: "component", id: parts[1] } : { name: "components" };
    if (byId[parts[0]]) return { name: "component", id: parts[0], legacy: true };
    return { name: "home" };
  }

  /* ---------- sidebar ---------- */
  function renderNav(r) {
    document.querySelectorAll(".links a").forEach(function (a) {
      var on = (a.dataset.link === "docs" && r.name === "doc") || (a.dataset.link === "components" && (r.name === "components" || r.name === "component"));
      a.classList.toggle("on", on);
    });
    if (r.name === "home") { shell.classList.add("nosidebar"); nav.innerHTML = ""; return; }
    shell.classList.remove("nosidebar");
    var html = "";
    if (r.name === "doc") {
      html += "<h4>Get started</h4>";
      DOCS.forEach(function (d) {
        html += '<a href="#/docs/' + d.id + '" class="' + (d.id === r.id ? "on" : "") + '">' + esc(d.title) + "</a>";
      });
    } else {
      html += '<a href="#/components" class="' + (r.name === "components" ? "on" : "") + '">All components</a>';
      DATA.order.forEach(function (cat) {
        var list = comps.filter(function (c) { return c.category === cat && matches(c); });
        if (!list.length) return;
        html += "<h4>" + cat + "<em>" + list.length + "</em></h4>";
        list.forEach(function (c) {
          html += '<a href="#/components/' + c.id + '" class="' + (c.id === r.id ? "on" : "") + '">' + esc(c.name) + "</a>";
        });
      });
    }
    nav.innerHTML = html;
  }

  function cmdHtml(text, prompt) {
    return '<div class="cmd"><code>' + (prompt === false ? "" : '<span class="p">$</span> ') + esc(text) + '</code><button class="copy" data-copy="' + esc(text) + '">Copy</button></div>';
  }

  /* ---------- pages ---------- */
  var WALL = ["aurora-background", "flip-card", "slide-confirm", "ripple-water", "shuffle-text", "thermometer-fill"];
  var dotsRaf = 0;

  function footerHtml() {
    return '<footer class="foot"><span>expo-glint · MIT licensed · by 889-dj</span><nav><a href="#/components">Components</a><a href="#/docs/introduction">Docs</a>' +
      '<a href="https://github.com/889-dj/expo-glint" target="_blank" rel="noreferrer">GitHub</a><a href="https://www.npmjs.com/package/expo-glint" target="_blank" rel="noreferrer">npm</a></nav></footer>';
  }

  function renderHome() {
    var cats = DATA.order.map(function (cat) {
      var n = comps.filter(function (c) { return c.category === cat; }).length;
      return '<a class="cat" href="#/components" data-cat="' + cat + '"><b>' + cat + '</b><span>' + n + " components</span></a>";
    }).join("");
    var tiles = WALL.filter(function (id) { return byId[id]; }).map(function (id) {
      var c = byId[id];
      return '<div class="tile"><div class="tile-view" data-demo="' + id + '"></div><a class="tile-cap" href="#/components/' + id + '"><b>' + esc(c.name) + "</b><span>" + c.category + " →</span></a></div>";
    }).join("");
    var customCount = comps.filter(function (c) { return c.controls; }).length;
    main.innerHTML =
      '<section class="hero"><canvas id="dots"></canvas><div class="hero-in">' +
      '<a class="badge" href="#/components"><i>NEW</i> Live Customize panel on ' + customCount + " components →</a>" +
      '<h1><span class="dim">Animated components</span><br>for <span>Expo</span></h1>' +
      '<p class="lead">Copy, paste, tweak. ' + comps.length + " Skia and Reanimated components with real physics, built to be read, owned and changed.</p>" +
      '<div class="installbox"><code><span class="p">$</span>' + esc(addCmd("aurora-background")) + '</code><button class="copy" data-copy="' + esc(addCmd("aurora-background")) + '">Copy</button></div>' +
      '<div class="cta"><a class="btn primary" href="#/docs/installation">Get started →</a><a class="btn" href="#/components">Browse components</a></div>' +
      '<div class="stats"><div><b>' + comps.length + "</b>components</div><div><b>" + customCount + "</b>with live controls</div><div><b>MIT</b>licensed, copy freely</div></div>" +
      "</div></section>" +
      '<section class="sec"><div class="sec-head"><h2>Press something. It is real.</h2><p>These are the actual components, running in your browser. Open any of them to change its props live.</p></div><div class="wall">' + tiles + "</div></section>" +
      '<section class="sec"><div class="sec-head"><h2>Made to be owned</h2><p>No package to wrap or fight. A component is a file in your project.</p></div><div class="figs">' +
      '<div class="fig"><div class="lab">Fig 1 · Copy in</div><h3>One command, one file</h3><p>The CLI copies the source into your project. Read it, change it, delete what you do not need.</p>' +
      '<div class="mini"><div><span class="g">$</span> npx expo-glint add flip-card</div><div class="d">✓ components/glint/flip-card.tsx</div><div class="d">✓ react-native-reanimated</div><div class="d">Done. It is yours now.</div></div></div>' +
      '<div class="fig"><div class="lab">Fig 2 · UI thread</div><h3>Smooth when JS is busy</h3><p>Animation runs in Reanimated worklets and Skia, off the JavaScript thread, so a heavy render does not stutter it.</p>' +
      '<div class="mini"><div class="lanes"><div class="lane idle"><span>JS thread</span><div class="bar"><i></i></div></div><div class="lane"><span>UI thread</span><div class="bar"><i></i></div></div><div class="lane"><span>Skia</span><div class="bar"><i style="animation-delay:-.8s"></i></div></div></div></div></div>' +
      '<div class="fig"><div class="lab">Fig 3 · Props first</div><h3>Tweak it before you copy it</h3><p>Every number, colour and switch is a prop. The Customize panel writes the snippet for you.</p>' +
      '<div class="mini"><div class="row"><span>count</span><span class="track"><i style="width:60%"></i></span><span>6</span></div><div class="row"><span>size</span><span class="track"><i style="width:35%"></i></span><span>20</span></div><div class="row"><span>color</span><span class="sw" style="background:#f43f5e"></span><span>#f43f5e</span></div><div class="d">&lt;LoadingDots count={6} size={20} /&gt;</div></div></div>' +
      "</div></section>" +
      '<section class="sec"><div class="sec-head"><h2>Browse by kind</h2></div><div class="cats">' + cats + "</div></section>" +
      footerHtml();
    window.scrollTo(0, 0);
    startDots();
    mountWall();
  }

  // Lazy-load the live tiles: each is a real iframe of the demo app, created only when scrolled near.
  function mountWall() {
    var els = document.querySelectorAll(".tile-view[data-demo]");
    if (!("IntersectionObserver" in window)) return;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        io.unobserve(en.target);
        var f = document.createElement("iframe");
        f.title = en.target.dataset.demo + " live preview";
        f.src = APPBASE + "?demo=" + en.target.dataset.demo;
        // Reveal once the demo app says it has mounted (or after a long wait, whichever comes first).
        function show() { f.classList.add("ready"); window.removeEventListener("message", onReady); }
        function onReady(ev) { if (ev.source === f.contentWindow && ev.data && ev.data.type === "glint-ready") setTimeout(show, 500); }
        window.addEventListener("message", onReady);
        setTimeout(show, 25000);
        function fit() { f.style.setProperty("--s", en.target.clientWidth / 390); }
        fit(); window.addEventListener("resize", fit);
        en.target.appendChild(f);
      });
    }, { rootMargin: "300px" });
    els.forEach(function (e) { io.observe(e); });
  }

  // Pixel-dot art behind the hero: three clusters that thin out with distance, twinkling slowly.
  function startDots() {
    cancelAnimationFrame(dotsRaf);
    var cv = document.getElementById("dots"); if (!cv) return;
    var ctx = cv.getContext("2d"), dpr = Math.min(window.devicePixelRatio || 1, 2), dots = [], reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    function seed() {
      var w = cv.clientWidth, h = cv.clientHeight; cv.width = w * dpr; cv.height = h * dpr;
      var centers = [[w * 0.5, -10, Math.min(w, 1000) * 0.42], [-30, h * 0.55, Math.min(w, 1000) * 0.3], [w + 30, h * 0.55, Math.min(w, 1000) * 0.3]];
      var step = 9, r = 7919; function rnd() { r = (r * 16807) % 2147483647; return r / 2147483647; }
      dots = [];
      for (var y = 0; y < h; y += step) for (var x = 0; x < w; x += step) {
        var best = 0;
        centers.forEach(function (c) { var d = Math.hypot(x - c[0], y - c[1]) / c[2]; best = Math.max(best, 1 - d); });
        if (best <= 0) continue;
        if (rnd() < Math.pow(best, 1.1) * 1.3) dots.push({ x: x + 2, y: y + 2, s: rnd() < best * 0.35 ? 3 : 2, a: 0.3 + best * 0.7, p: rnd() * 6.28, v: 0.4 + rnd() * 1.2 });
      }
    }
    function draw(t) {
      var rgb = getComputedStyle(document.documentElement).getPropertyValue("--dot").trim() || "244,244,245";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, cv.clientWidth, cv.clientHeight);
      dots.forEach(function (d) {
        var tw = reduce ? 1 : 0.55 + 0.45 * Math.sin(t / 1000 * d.v + d.p);
        ctx.fillStyle = "rgba(" + rgb + "," + (d.a * tw).toFixed(3) + ")"; ctx.fillRect(d.x, d.y, d.s, d.s);
      });
    }
    seed();
    var last = 0;
    function loop(t) {
      if (!document.getElementById("dots")) return;
      if (t - last > 70) { draw(t); last = t; }
      dotsRaf = requestAnimationFrame(loop);
    }
    if (reduce) draw(0); else loop(0);
    window.addEventListener("resize", function () { if (document.getElementById("dots")) { seed(); if (reduce) draw(0); } });
  }

  function renderDoc(id) {
    var d = docById[id];
    var idx = DOCS.indexOf(d);
    var prev = DOCS[idx - 1], next = DOCS[idx + 1];
    main.innerHTML = '<article class="doc"><div class="doc-head"><h1>' + esc(d.title) + '</h1><button class="copy" data-copy-doc="' + id + '">Copy as Markdown</button></div>' + md(d.md) +
      '<div class="pager">' + (prev ? '<a href="#/docs/' + prev.id + '">← ' + esc(prev.title) + "</a>" : "<span></span>") + (next ? '<a href="#/docs/' + next.id + '">' + esc(next.title) + " →</a>" : "<span></span>") + "</div></article>" + footerHtml();
    highlight();
    window.scrollTo(0, 0);
  }

  function renderComponents() {
    var chips = ["All"].concat(DATA.order).map(function (c) {
      return '<button data-cat="' + c + '" class="' + (c === catFilter ? "on" : "") + '">' + c + "</button>";
    }).join("");
    var list = comps.filter(function (c) { return (catFilter === "All" || c.category === catFilter) && matches(c); });
    function card(c) {
      return '<a class="card" href="#/components/' + c.id + '"><b>' + esc(c.name) + "</b><span>" + esc(c.blurb) + "</span><i>" + c.category + " · " + (c.skia ? "Skia" : "Reanimated") + "</i></a>";
    }
    var body;
    if (!list.length) body = '<div class="empty">No matches</div>';
    else if (catFilter === "All" && !query) {
      body = DATA.order.map(function (cat) {
        var g = list.filter(function (c) { return c.category === cat; });
        return g.length ? '<div class="group-title">' + cat + " <em>" + g.length + '</em></div><div class="grid">' + g.map(card).join("") + "</div>" : "";
      }).join("");
    } else body = '<div class="grid">' + list.map(card).join("") + "</div>";
    main.innerHTML = '<div class="page"><h1>Components</h1><p class="blurb">' + comps.length + " animated components. Pick one to see it running, copy the source, and tweak its props.</p>" +
      '<div class="chipbar">' + chips + "</div>" + body + "</div>" + footerHtml();
    window.scrollTo(0, 0);
  }

  function snackFiles(c) {
    var files = { "App.tsx": { type: "CODE", contents: c.example } };
    c.files.forEach(function (f) { files[f.path] = { type: "CODE", contents: f.contents }; });
    return files;
  }

  function mountSnack(c) {
    var holder = document.getElementById("snack");
    if (!holder) return;
    holder.innerHTML = "";
    var box = document.createElement("div");
    holder.appendChild(box);
    (function go() {
      if (!window.ExpoSnack) return setTimeout(go, 150);
      window.ExpoSnack.append(box, {
        name: "expo-glint · " + c.name,
        files: JSON.stringify(snackFiles(c)),
        dependencies: c.dependencies.join(","),
        platform: c.skia ? "ios" : "web",
        supportedPlatforms: "ios,android,web",
        preview: "true",
        theme: "dark",
      });
    })();
  }

  function highlight() {
    if (!window.hljs) return;
    document.querySelectorAll(".code pre code").forEach(function (el) { try { hljs.highlightElement(el); } catch (e) {} });
  }

  function componentMarkdown(c) {
    return "# " + c.name + " (expo-glint)\n\n" + c.blurb + "\n\n## Install\n\n```bash\n" + addCmd(c.id) + "\n```\n\nDependencies: " +
      c.dependencies.join(", ") + "\n\nProps: " + c.props.join(", ") + "\n\n## Example\n\n```tsx\n" + c.example + "\n```\n\n" +
      c.files.map(function (f) { return "## " + f.path + "\n\n```tsx\n" + f.contents + "\n```\n"; }).join("\n");
  }


  // ---- Customize panel: live prop controls that drive the embedded demo ----------------
  var VARIANT_IDS = ["slide-confirm", "hold-button", "marquee", "shimmer-skeleton", "loading-dots", "confetti-burst", "toast-stack"];
  var vstate = { labels: [], index: 0 };
  var custom = {}; // target key (component id or variant file) -> { prop: value }
  function pascal(id) { return id.split("-").map(function (p) { return p.charAt(0).toUpperCase() + p.slice(1); }).join(""); }
  // What the panel currently edits: the original component, or the selected alternative version.
  function cur(c) {
    if (vstate.index > 0 && c.variants && c.variants[vstate.index - 1]) {
      var v = c.variants[vstate.index - 1];
      return { key: v.file, name: v.name, controls: v.controls || [] };
    }
    return { key: c.id, name: pascal(c.id), controls: c.controls || [] };
  }
  function hasPanel(c) { return !!c.controls || VARIANT_IDS.indexOf(c.id) >= 0; }
  function curVals(t) { return custom[t.key] || (custom[t.key] = {}); }
  function changed(t) {
    var out = {}, v = curVals(t);
    t.controls.forEach(function (k) { if (k.name in v && v[k.name] !== k.default) out[k.name] = v[k.name]; });
    return out;
  }
  function snippet(t) {
    var ch = changed(t), parts = Object.keys(ch).map(function (k) {
      var v = ch[k];
      return k + "=" + (typeof v === "string" ? JSON.stringify(v) : "{" + v + "}");
    });
    return "<" + t.name + (parts.length ? "\n  " + parts.join("\n  ") + "\n" : " ") + "/>";
  }
  function ctrlRow(t, k) {
    var v = k.name in curVals(t) ? curVals(t)[k.name] : k.default, id = "ct-" + k.name, input;
    if (k.type === "range") input = '<input type="range" id="' + id + '" data-ctrl="' + k.name + '" min="' + k.min + '" max="' + k.max + '" step="' + k.step + '" value="' + v + '">';
    else if (k.type === "color") input = '<input type="color" id="' + id + '" data-ctrl="' + k.name + '" value="' + esc(String(v)) + '">';
    else if (k.type === "boolean") input = '<input type="checkbox" id="' + id + '" data-ctrl="' + k.name + '"' + (v ? " checked" : "") + ">";
    else if (k.type === "select") input = '<select id="' + id + '" data-ctrl="' + k.name + '">' + k.options.map(function (o) { return '<option' + (o === v ? " selected" : "") + ">" + esc(o) + "</option>"; }).join("") + "</select>";
    else input = '<input type="text" id="' + id + '" data-ctrl="' + k.name + '" value="' + esc(String(v)) + '">';
    return '<label class="crow' + (k.type === "text" ? " wide" : "") + '" for="' + id + '"><span class="cname">' + esc(k.name) + '</span>' +
      (k.type === "range" ? '<span class="cval" data-val="' + k.name + '">' + v + "</span>" : "") + input + "</label>";
  }
  function ctrlsHtml(c) {
    var t = cur(c);
    return '<div class="custom-head"><b>' + (t.controls.length ? "Customize" : "Your props") + '</b>' + (t.controls.length ? '<button class="copy" data-reset="1">Reset</button>' : "") + "</div>" +
      t.controls.map(function (k) { return ctrlRow(t, k); }).join("") +
      '<div class="snip"><div class="bar"><span>' + (t.controls.length ? "Your props" : "Usage") + '</span><button class="copy" data-copy-snip="1">Copy</button></div><pre id="snip">' + esc(snippet(t)) + "</pre></div>";
  }
  function customizeHtml(c) {
    vstate = { labels: [], index: 0 };
    return '<aside class="custom"><div id="vpick" class="vpick"></div><div id="ctrls">' + ctrlsHtml(c) + "</div></aside>";
  }
  function drawVariants() {
    var box = document.getElementById("vpick"); if (!box) return;
    var r = route(), c = byId[r.id];
    var many = vstate.labels.length > 1;
    box.innerHTML = many ? '<div class="custom-head"><b>Version</b><a class="vlink" data-gotoprops="1" href="#">Import names</a></div><div class="vchips">' + vstate.labels.map(function (l, i) {
      return '<button class="vchip' + (i === vstate.index ? " on" : "") + '" data-variant="' + i + '">' + esc(l) + "</button>";
    }).join("") + "</div>" : "";
    var ct = document.getElementById("ctrls"); if (ct && c) ct.innerHTML = ctrlsHtml(c);
  }
  function pushProps() {
    var r = route(); if (r.name !== "component") return;
    var c = byId[r.id]; if (!c || !hasPanel(c)) return;
    var t = cur(c), f = document.querySelector(".phone iframe");
    if (f && f.contentWindow) f.contentWindow.postMessage({ type: "glint-props", target: t.key, props: changed(t) }, "*");
  }
  function onCtrl(e) {
    var t0 = e.target, name = t0 && t0.getAttribute && t0.getAttribute("data-ctrl");
    if (!name) return;
    var r = route(), c = byId[r.id]; if (!c) return;
    var t = cur(c);
    var k = t.controls.filter(function (x) { return x.name === name; })[0];
    if (!k) return;
    var v = t0.type === "checkbox" ? t0.checked : k.type === "range" ? parseFloat(t0.value) : t0.value;
    curVals(t)[name] = v;
    var out = document.querySelector('[data-val="' + name + '"]'); if (out) out.textContent = v;
    var sn = document.getElementById("snip"); if (sn) sn.textContent = snippet(t);
    pushProps();
  }
  document.addEventListener("input", onCtrl);
  document.addEventListener("change", onCtrl);
  window.addEventListener("message", function (e) {
    if (!e.data) return;
    if (e.data.type === "glint-ready") pushProps();
    else if (e.data.type === "glint-variants") { vstate = { labels: e.data.labels, index: 0 }; drawVariants(); }
  });

  function renderComponent(c) {
    var html = '<div class="page"><div class="crumb"><a href="#/components">Components</a> / ' + c.category + "</div>" +
      '<div class="doc-head"><h1>' + esc(c.name) + '</h1><button class="copy" data-copy-ai="1">Copy for AI</button></div><p class="blurb">' + esc(c.blurb) + "</p>" + cmdHtml(addCmd(c.id)) +
      '<div class="tabs">' + ["preview", "snack", "code", "usage", "props"].map(function (t) {
        return '<button data-tab="' + t + '" class="' + (t === tab ? "on" : "") + '">' + { preview: "Preview", snack: "Try in Snack", code: "Source", usage: "Example", props: "Props" }[t] + "</button>";
      }).join("") + "</div>";

    if (tab === "preview" && c.noWeb) {
      html += '<div class="note"><b>Native only.</b> ' + (c.id === "flow-gallery"
        ? "This one uses a Skia feature the browser build doesn't have (runtime shaders as image filters)."
        : c.id === "camera-island"
          ? "This one needs the phone's camera and motion sensor."
          : "This one draws text with Skia and a system font, and browsers don't provide system fonts to Skia.") +
        ' Open <b>Try in Snack</b> to run it on an iOS or Android simulator, or scan the QR code with Expo Go.</div>' +
        '<div class="empty"><button class="btn" data-tab="snack">Open in Snack →</button></div>';
    } else if (tab === "preview") {
      html += '<div class="note"><b>Live in your browser.</b> This is the real component, drawn with Skia\'s WebAssembly build. Click and drag on it. It runs smoother on a phone, and the <b>Try in Snack</b> tab opens it in Expo Go.</div>' +
        '<div class="stage' + (hasPanel(c) ? " has-custom" : "") + '"><div class="phone"><iframe title="' + esc(c.name) + ' preview" src="' + APPBASE + '?demo=' + c.id + '" loading="lazy"></iframe></div>' + (hasPanel(c) ? customizeHtml(c) : "") + "</div>";
    } else if (tab === "snack") {
      html += '<div class="note"><b>Runs in an Expo Snack.</b> ' +
        (c.skia
          ? "This one uses Skia, which can't draw in a plain web preview, so it opens in the <b>iOS</b> simulator: press <b>Tap to Start</b> inside the phone. Or scan the Snack's QR code with Expo Go."
          : "This runs live in the browser. Use the <b>iOS / Android</b> toggle under the preview for the real device feel, or scan the Snack's QR code with Expo Go.") +
        '</div><div class="snack-wrap" id="snack"></div>';
    } else if (tab === "code") {
      var f = c.files[Math.min(activeFile, c.files.length - 1)];
      html += '<div class="filebar">' + c.files.map(function (x, i) {
        return '<button data-file="' + i + '" class="' + (i === activeFile ? "on" : "") + '">' + esc(x.path.replace("glint/", "")) + "</button>";
      }).join("") + '</div><div class="code"><div class="bar"><span>components/glint/' + esc(f.path.replace("glint/", "")) + '</span><button class="copy" data-copy-file="' + c.files.indexOf(f) + '">Copy</button></div><pre><code class="language-typescript">' + esc(f.contents) + "</code></pre></div>";
      html += '<p class="deps">Dependencies: ' + c.dependencies.map(function (d) { return "<code>" + esc(d) + "</code>"; }).join(", ") + ". See <a href=\"#/docs/installation\">Installation</a>.</p>";
    } else if (tab === "usage") {
      html += '<div class="code"><div class="bar"><span>App.tsx</span><button class="copy" data-copy-example="1">Copy</button></div><pre><code class="language-typescript">' + esc(c.example) + "</code></pre></div>";
    } else {
      if (c.variants) {
        html += '<h3 class="vh">Versions</h3><p class="deps vsub">Each version is its own component in its own file, not a prop. <code>add ' + esc(c.id) + '</code> copies them all. Import the one you want:</p>' +
          '<div class="vlist">' + c.variants.map(function (v) {
            return '<div class="vcard"><div class="vtop"><b>' + esc(v.label) + '</b><code>' + esc(v.name) + '</code></div>' +
              '<pre class="vimp">import { ' + esc(v.name) + ' } from "./glint/' + esc(v.file) + '";</pre>' +
              '<div class="chips">' + v.props.map(function (p) { return "<span>" + esc(p) + "</span>"; }).join("") + "</div></div>";
          }).join("") + '</div><h3 class="vh">Original</h3>';
      }
      html += '<div class="chips">' + c.props.map(function (p) { return "<span>" + esc(p) + "</span>"; }).join("") + "</div>" +
        '<p class="deps">The full prop types are at the top of the source file. Dependencies: ' + c.dependencies.map(function (d) { return "<code>" + esc(d) + "</code>"; }).join(", ") + ".</p>";
    }
    html += "</div>" + footerHtml();
    main.innerHTML = html;
    if (tab === "snack") mountSnack(c);
    if (tab === "code" || tab === "usage") highlight();
  }

  function render() {
    var r = route();
    if (r.legacy) { location.replace("#/components/" + r.id); return; }
    renderNav(r);
    if (r.name === "home") renderHome();
    else if (r.name === "doc") renderDoc(r.id);
    else if (r.name === "components") renderComponents();
    else renderComponent(byId[r.id]);
  }

  // theme toggle, star count, ⌘K
  var themeBtn = document.getElementById("theme");
  themeBtn.addEventListener("click", function () {
    var next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("glint-theme", next); } catch (e) {}
  });
  document.getElementById("kbd").textContent = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K";
  document.addEventListener("keydown", function (e) {
    var typing = /input|textarea|select/i.test((e.target.tagName || ""));
    if (((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") || (e.key === "/" && !typing)) { e.preventDefault(); search.focus(); search.select(); }
    else if (e.key === "Escape" && document.activeElement === search) { search.value = ""; query = ""; search.blur(); render(); }
  });
  try {
    fetch("https://api.github.com/repos/889-dj/expo-glint").then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (j && typeof j.stargazers_count === "number") document.getElementById("stars").textContent = j.stargazers_count;
    }).catch(function () {});
  } catch (e) {}

  window.addEventListener("hashchange", function () { tab = "preview"; activeFile = 0; render(); });
  search.addEventListener("input", function () {
    query = search.value.trim();
    var r = route();
    if (r.name === "home" || r.name === "doc") { if (query) location.hash = "#/components"; return; }
    render();
  });

  document.addEventListener("click", function (e) {
    var cat = e.target.closest("[data-cat]");
    if (cat && cat.dataset.cat) { catFilter = cat.dataset.cat; if (route().name === "components") { e.preventDefault(); renderComponents(); } return; }
    var gp = e.target.closest("[data-gotoprops]");
    if (gp) { e.preventDefault(); tab = "props"; renderComponent(byId[route().id]); return; }
    var t = e.target.closest("button");
    if (!t) return;
    var r = route();
    if (t.dataset.tab) { tab = t.dataset.tab; renderComponent(byId[r.id]); return; }
    if (t.dataset.file) { activeFile = +t.dataset.file; renderComponent(byId[r.id]); return; }
    if (t.dataset.variant !== undefined) {
      vstate.index = +t.dataset.variant; drawVariants();
      var fr = document.querySelector(".phone iframe");
      if (fr && fr.contentWindow) fr.contentWindow.postMessage({ type: "glint-variant", index: vstate.index }, "*");
      pushProps();
      return;
    }
    if (t.hasAttribute("data-reset")) { custom[cur(byId[r.id]).key] = {}; var keep = vstate.index; renderComponent(byId[r.id]); vstate.index = keep; return; }
    var text = null;
    if (t.hasAttribute("data-copy-snip")) text = snippet(cur(byId[r.id]));
    else if (t.hasAttribute("data-copy")) text = t.dataset.copy;
    else if (t.hasAttribute("data-copy-file")) text = byId[r.id].files[+t.dataset.copyFile].contents;
    else if (t.hasAttribute("data-copy-example")) text = byId[r.id].example;
    else if (t.hasAttribute("data-copy-ai")) text = componentMarkdown(byId[r.id]);
    else if (t.hasAttribute("data-copy-doc")) text = "# " + docById[t.dataset.copyDoc].title + "\n\n" + docById[t.dataset.copyDoc].md.replace(/\{\{count\}\}/g, comps.length).trim();
    if (text !== null) {
      navigator.clipboard.writeText(text).then(function () { var o = t.textContent; t.textContent = "Copied"; setTimeout(function () { t.textContent = o; }, 1200); });
    }
  });

  render();
})();
