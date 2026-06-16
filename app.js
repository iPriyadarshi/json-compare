(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const left = $("left"), right = $("right");
  const msgL = $("msgL"), msgR = $("msgR");
  const paneL = $("paneL"), paneR = $("paneR");
  const diffEl = $("diff");
  const counts = { add: $("cAdd"), del: $("cDel"), chg: $("cChg"), same: $("cSame") };

  // ---- diff engine ---------------------------------------------------------
  // Produces a flat list of lines describing the structural difference between
  // two parsed JSON values. Each "node" is rendered recursively.

  const STATUS = { SAME: "same", ADD: "add", DEL: "del", CHG: "chg" };

  function typeOf(v) {
    if (v === null) return "null";
    if (Array.isArray(v)) return "array";
    return typeof v;
  }

  function isContainer(v) { const t = typeOf(v); return t === "array" || t === "object"; }

  // Walk both trees building a render list. `status` is inherited when a whole
  // subtree is added or deleted.
  function buildLines(key, a, b, hasA, hasB, depth, status, lines) {
    // status: undefined => compute; else forced (add/del subtree)
    if (status === STATUS.ADD || status === STATUS.DEL) {
      const v = status === STATUS.ADD ? b : a;
      pushValue(key, v, depth, status, lines);
      return;
    }

    const ta = hasA ? typeOf(a) : null;
    const tb = hasB ? typeOf(b) : null;

    if (hasA && !hasB) { pushValue(key, a, depth, STATUS.DEL, lines); return; }
    if (!hasA && hasB) { pushValue(key, b, depth, STATUS.ADD, lines); return; }

    // both present
    if (ta !== tb || (!isContainer(a) && !isContainer(b))) {
      // leaf comparison or type change
      if (deepEqual(a, b)) {
        pushValue(key, a, depth, STATUS.SAME, lines);
      } else {
        lines.push({ depth, status: STATUS.CHG, key, change: { old: a, new: b } });
      }
      return;
    }

    // both containers of same kind -> recurse
    if (ta === "object") {
      const keys = unionKeys(a, b);
      lines.push({ depth, status: STATUS.SAME, key, open: "{" });
      for (const k of keys) {
        const inA = Object.prototype.hasOwnProperty.call(a, k);
        const inB = Object.prototype.hasOwnProperty.call(b, k);
        buildLines(k, a[k], b[k], inA, inB, depth + 1, undefined, lines);
      }
      lines.push({ depth, status: STATUS.SAME, close: "}" });
    } else { // array
      lines.push({ depth, status: STATUS.SAME, key, open: "[" });
      const n = Math.max(a.length, b.length);
      for (let i = 0; i < n; i++) {
        const inA = i < a.length, inB = i < b.length;
        buildLines(null, a[i], b[i], inA, inB, depth + 1, undefined, lines);
      }
      lines.push({ depth, status: STATUS.SAME, close: "]" });
    }
  }

  function pushValue(key, v, depth, status, lines) {
    if (isContainer(v)) {
      const isArr = Array.isArray(v);
      lines.push({ depth, status, key, open: isArr ? "[" : "{" });
      if (isArr) {
        for (let i = 0; i < v.length; i++) pushValue(null, v[i], depth + 1, status, lines);
      } else {
        for (const k of Object.keys(v)) pushValue(k, v[k], depth + 1, status, lines);
      }
      lines.push({ depth, status, close: isArr ? "]" : "}" });
    } else {
      lines.push({ depth, status, key, value: v });
    }
  }

  function unionKeys(a, b) {
    const seen = new Set();
    const out = [];
    for (const k of Object.keys(a)) { if (!seen.has(k)) { seen.add(k); out.push(k); } }
    for (const k of Object.keys(b)) { if (!seen.has(k)) { seen.add(k); out.push(k); } }
    return out;
  }

  function deepEqual(a, b) {
    if (a === b) return true;
    const ta = typeOf(a), tb = typeOf(b);
    if (ta !== tb) return false;
    if (ta === "array") {
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
      return true;
    }
    if (ta === "object") {
      const ka = Object.keys(a), kb = Object.keys(b);
      if (ka.length !== kb.length) return false;
      for (const k of ka) {
        if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
        if (!deepEqual(a[k], b[k])) return false;
      }
      return true;
    }
    return false;
  }

  // ---- word-level diff -----------------------------------------------------
  // Split a string into tokens: runs of word chars, runs of whitespace, and
  // single punctuation chars. Keeping whitespace/punctuation as tokens lets us
  // faithfully reconstruct each side from the diff.
  function tokenize(s) {
    return s.match(/\w+|\s+|[^\w\s]/g) || [];
  }

  // Classic LCS token diff. Returns a flat list of {t:'eq'|'del'|'add', s}.
  function wordDiff(oldStr, newStr) {
    const a = tokenize(oldStr), b = tokenize(newStr);
    const n = a.length, m = b.length;
    // dp[i][j] = LCS length of a[i..] and b[j..]
    const dp = [];
    for (let i = 0; i <= n; i++) dp.push(new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    const out = [];
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) { out.push({ t: "eq", s: a[i] }); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ t: "del", s: a[i] }); i++; }
      else { out.push({ t: "add", s: b[j] }); j++; }
    }
    while (i < n) out.push({ t: "del", s: a[i++] });
    while (j < m) out.push({ t: "add", s: b[j++] });
    return out;
  }

  // ---- rendering -----------------------------------------------------------

  function esc(s) {
    return String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  }

  function valHtml(v) {
    const t = typeOf(v);
    if (t === "string") return '<span class="val-str">"' + esc(v) + '"</span>';
    if (t === "number") return '<span class="val-num">' + esc(v) + "</span>";
    if (t === "boolean") return '<span class="val-bool">' + v + "</span>";
    if (t === "null") return '<span class="val-null">null</span>';
    return esc(JSON.stringify(v));
  }

  function keyHtml(key) {
    if (key === null || key === undefined) return "";
    return '<span class="key">"' + esc(key) + '"</span><span class="punct">: </span>';
  }

  function makeRow(statusCls, gut, depth, innerHtml) {
    const row = document.createElement("div");
    row.className = "row " + statusCls;
    const indent = "  ".repeat(depth);
    row.innerHTML = '<span class="gutter">' + gut + "</span>" +
      '<span class="content">' + esc(indent) + innerHtml + "</span>";
    return row;
  }

  // Build the inner HTML for the old (-) and new (+) sides of a changed value.
  // For two strings, highlight the differing words inline; otherwise highlight
  // the whole value on each side.
  function changeSidesHtml(oldV, newV) {
    if (typeOf(oldV) === "string" && typeOf(newV) === "string") {
      const parts = wordDiff(oldV, newV);
      let o = "", nw = "";
      for (const p of parts) {
        const tok = esc(p.s);
        if (p.t === "eq") { o += '<span class="w-eq">' + tok + "</span>"; nw += '<span class="w-eq">' + tok + "</span>"; }
        else if (p.t === "del") { o += '<span class="w-del">' + tok + "</span>"; }
        else { nw += '<span class="w-add">' + tok + "</span>"; }
      }
      return {
        oldInner: '<span class="val-str">"' + o + '"</span>',
        newInner: '<span class="val-str">"' + nw + '"</span>',
      };
    }
    return {
      oldInner: '<span class="w-del-block">' + valHtml(oldV) + "</span>",
      newInner: '<span class="w-add-block">' + valHtml(newV) + "</span>",
    };
  }

  function render(lines, showSame) {
    if (!lines.length) {
      diffEl.innerHTML = '<div class="empty">No differences — the two documents are identical.</div>';
      return;
    }
    const frag = document.createDocumentFragment();
    for (const ln of lines) {
      if (!showSame && ln.status === STATUS.SAME && !ln.open && !ln.close && !("change" in ln)) {
        // hide purely-unchanged leaf lines
        continue;
      }
      if ("change" in ln) {
        // Render a changed value as a removed (-) row above an added (+) row,
        // with word-level highlighting inside each.
        const sides = changeSidesHtml(ln.change.old, ln.change.new);
        frag.appendChild(makeRow("del", "-", ln.depth, keyHtml(ln.key) + sides.oldInner));
        frag.appendChild(makeRow("add", "+", ln.depth, keyHtml(ln.key) + sides.newInner));
        continue;
      }
      const gut = ln.status === STATUS.ADD ? "+" : ln.status === STATUS.DEL ? "-" : "";
      let inner;
      if (ln.open) {
        inner = keyHtml(ln.key) + '<span class="punct">' + ln.open + "</span>";
      } else if (ln.close) {
        inner = '<span class="punct">' + ln.close + "</span>";
      } else {
        inner = keyHtml(ln.key) + valHtml(ln.value);
      }
      frag.appendChild(makeRow(ln.status, gut, ln.depth, inner));
    }
    diffEl.innerHTML = "";
    if (!frag.childNodes.length) {
      diffEl.innerHTML = '<div class="empty">Only unchanged content (hidden). Toggle “show unchanged”.</div>';
      return;
    }
    diffEl.appendChild(frag);
  }

  function countStatuses(lines) {
    const c = { add: 0, del: 0, chg: 0, same: 0 };
    for (const ln of lines) {
      if (ln.close || ln.open) continue; // brackets are punctuation, not fields
      if (ln.status === STATUS.ADD) c.add++;
      else if (ln.status === STATUS.DEL) c.del++;
      else if (ln.status === STATUS.CHG) c.chg++;
      else c.same++;
    }
    return c;
  }

  // ---- parse + drive -------------------------------------------------------

  function parsePane(ta, msg, pane) {
    const text = ta.value.trim();
    if (!text) {
      msg.textContent = "";
      msg.className = "pane-msg";
      pane.classList.remove("err");
      return { ok: false, empty: true };
    }
    try {
      const val = JSON.parse(text);
      msg.textContent = "✓ valid JSON";
      msg.className = "pane-msg ok";
      pane.classList.remove("err");
      return { ok: true, value: val };
    } catch (e) {
      msg.textContent = "✗ " + e.message;
      msg.className = "pane-msg";
      pane.classList.add("err");
      return { ok: false, error: e };
    }
  }

  function compare() {
    const a = parsePane(left, msgL, paneL);
    const b = parsePane(right, msgR, paneR);

    if (a.empty || b.empty) {
      diffEl.innerHTML = '<div class="empty">Paste JSON in both panes, then press Compare.</div>';
      resetCounts();
      return;
    }
    if (!a.ok || !b.ok) {
      diffEl.innerHTML = '<div class="empty">Fix the JSON error(s) above to compare.</div>';
      resetCounts();
      return;
    }

    // Both parsed cleanly — pretty-print them so the inputs stay tidy.
    left.value = JSON.stringify(a.value, null, 2);
    right.value = JSON.stringify(b.value, null, 2);

    const lines = [];
    // top-level: treat as a single (possibly keyless) root node
    buildLines(null, a.value, b.value, true, true, 0, undefined, lines);

    const c = countStatuses(lines);
    counts.add.textContent = c.add;
    counts.del.textContent = c.del;
    counts.chg.textContent = c.chg;
    counts.same.textContent = c.same;

    render(lines, $("fSame").checked);
    lastLines = lines;
  }

  let lastLines = null;
  function resetCounts() {
    counts.add.textContent = "0";
    counts.del.textContent = "0";
    counts.chg.textContent = "0";
    counts.same.textContent = "0";
    lastLines = null;
  }

  // ---- helpers for buttons -------------------------------------------------

  function formatPane(ta, msg, pane) {
    const r = parsePane(ta, msg, pane);
    if (r.ok) ta.value = JSON.stringify(r.value, null, 2);
  }

  // ---- events --------------------------------------------------------------

  $("compareBtn").addEventListener("click", compare);
  $("swapBtn").addEventListener("click", () => {
    const t = left.value; left.value = right.value; right.value = t;
    compare();
  });
  $("clearBtn").addEventListener("click", () => {
    left.value = ""; right.value = "";
    parsePane(left, msgL, paneL); parsePane(right, msgR, paneR);
    diffEl.innerHTML = '<div class="empty">Cleared.</div>';
    resetCounts();
  });
  $("fSame").addEventListener("change", () => {
    if (lastLines) render(lastLines, $("fSame").checked);
  });
  $("sampleBtn").addEventListener("click", () => {
    left.value = JSON.stringify({
      name: "acme-app",
      version: "1.4.0",
      active: true,
      tags: ["web", "api", "beta"],
      config: { retries: 3, timeout: 30, debug: false },
      owner: { name: "Alice", email: "alice@acme.dev" }
    }, null, 2);
    right.value = JSON.stringify({
      name: "acme-app",
      version: "1.5.0",
      active: true,
      tags: ["web", "api", "stable"],
      config: { retries: 5, timeout: 30 },
      owner: { name: "Alice", email: "alice@acme.dev", role: "admin" }
    }, null, 2);
    compare();
  });

  // live validation as you type (debounced)
  let t1, t2;
  left.addEventListener("input", () => { clearTimeout(t1); t1 = setTimeout(() => parsePane(left, msgL, paneL), 250); });
  right.addEventListener("input", () => { clearTimeout(t2); t2 = setTimeout(() => parsePane(right, msgR, paneR), 250); });

  // Auto pretty-print on paste. We let the browser insert the pasted text
  // first (next tick), then format if the whole field parses as JSON.
  function autoFormatOnPaste(ta, msg, pane, otherOk) {
    ta.addEventListener("paste", () => {
      setTimeout(() => {
        const r = parsePane(ta, msg, pane);
        if (r.ok) {
          ta.value = JSON.stringify(r.value, null, 2);
          // If both panes now hold valid JSON, show the diff right away.
          if (otherOk()) compare();
        }
      }, 0);
    });
  }
  autoFormatOnPaste(left, msgL, paneL, () => {
    try { JSON.parse(right.value.trim()); return right.value.trim() !== ""; } catch { return false; }
  });
  autoFormatOnPaste(right, msgR, paneR, () => {
    try { JSON.parse(left.value.trim()); return left.value.trim() !== ""; } catch { return false; }
  });

  // Tidy typed/edited JSON when you click or tab away from a pane.
  left.addEventListener("blur", () => formatPane(left, msgL, paneL));
  right.addEventListener("blur", () => formatPane(right, msgR, paneR));

  // Ctrl/Cmd+Enter compares
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); compare(); }
  });
})();
