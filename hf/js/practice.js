/* Practice test runner: static, no network. Data comes from #pt-data (generated from the review-guide sources). */
(function () {
  var app = document.getElementById("pt-app");
  var dataEl = document.getElementById("pt-data");
  if (!app || !dataEl) return;
  var data = JSON.parse(dataEl.textContent);
  var MOCK = data.mode === "mock";
  var Q = MOCK ? [] : data.questions;   // mock: the current random draw
  var state, submitted, results;
  var minutes = MOCK ? data.minutes : 0;
  var deadline = 0, timerId = null, autoSubmitted = false;
  // test hook: ?testSeconds=N shortens the mock timer (used by the automated browser tests)
  if (MOCK) {
    var ts = Number(new URLSearchParams(location.search).get("testSeconds"));
    if (ts > 0) minutes = ts / 60;
  }

  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === "class") e.className = attrs[k];
      else if (k === "html") e.innerHTML = attrs[k];
      else if (k === "text") e.textContent = attrs[k];
      else e.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) e.appendChild(c); });
    return e;
  }
  function optText(q, k) {
    for (var i = 0; i < q.options.length; i++) if (q.options[i].k === k) return q.options[i].t;
    return "";
  }
  function fmt(q, letters) {
    if (!letters.length) return "未作答";
    if (q.type === "order") return letters.map(function (k, i) { return (i + 1) + ". " + k + ") " + optText(q, k); }).join("  →  ");
    return letters.map(function (k) { return k + ") " + optText(q, k); }).join("; ");
  }
  function sameSet(a, b) {
    if (a.length !== b.length) return false;
    var s = a.slice().sort(), t = b.slice().sort();
    return s.every(function (x, i) { return x === t[i]; });
  }


  var CT = {
    label: "题目数量",
    unit: function (n) { return n + " 题"; },
    apply: "应用 / 重新抽题",
    newset: "重新抽题",
    hintIdle: "拖动滑块或选择预设，即可更改本次测试的题目数量。",
    hintPending: "点击“应用 / 重新抽题”，按新的题目数量开始一组新题。当前作答将被清空。",
    hintMock: "时间限制按每题 1.2 分钟（72 秒）计算：10 题 = 12 分钟，75 题 = 90 分钟，100 题 = 120 分钟。你仍可在下方调整时间。",
    qnum: function (i, n) { return "题目 " + i + " / " + n; },
    maxPreset: function (n) { return "全部 · " + n + " 题"; },
    mockIntro: function (n) {
      var mid = data.id === "midterm-mock", nch = data.chapters.length;
      return "每次开始都会从共 " + data.questions.length + " 道题的完整" + (mid ? "累积" : "") + "题库中随机抽取 " + n + " 道题，覆盖" + (mid ? "第 1–5 周的全部 " + nch + " 章" : "考试 1 的全部 " + nch + " 章") + "。计时到 0:00 时测试会自动提交。";
    }
  };

  /* ---------------- Question-count slider (Exam 1 / Midterm practice tests and timed mocks) ---------------- */
  var WEEKLY = /^week\d+-quiz$/.test(data.id || "");        // weekly quizzes: random draw, slider 10..pool
  var COUNT_ON = WEEKLY || /^(exam1|midterm)(-mock)?$/.test(data.id || "");
  var COUNT_MIN = WEEKLY ? Math.min(10, data.questions.length) : 10;
  var COUNT_MAX = WEEKLY ? Math.max(COUNT_MIN, data.questions.length) : (COUNT_ON ? Math.max(COUNT_MIN, Math.min(100, data.questions.length)) : 100);
  var FULL = MOCK ? [] : data.questions.slice();          // untimed: the complete question set
  var DEFAULT_N = MOCK ? data.count : (WEEKLY ? Math.max(COUNT_MIN, Math.min(data.count || 15, COUNT_MAX)) : (COUNT_ON ? Math.min(FULL.length, COUNT_MAX) : 0));
  var activeN = DEFAULT_N;                                  // questions in the current set
  var sliderN = DEFAULT_N;                                  // value shown on the slider
  var mockCount = MOCK ? data.count : 0;                    // timed mock: questions drawn on start
  var SEC_PER_Q = MOCK ? data.minutes * 60 / data.count : 72; // 90 min / 75 Q = 72 s per question
  var testTimeOverride = MOCK && Number(new URLSearchParams(location.search).get("testSeconds")) > 0;
  var countPanel = null;
  var silentReset = false;

  function clampN(n) { n = Math.round(Number(n)); if (!(n >= COUNT_MIN)) n = COUNT_MIN; return Math.min(n, COUNT_MAX); }

  function buildCountPanel(mock) {
    var p = el("section", { class: "pt-count" + (mock ? " in-start" : ""), id: "pt-count-panel", "aria-labelledby": "pt-count-label" });
    var head = el("div", { class: "pt-count-head" }, [
      el("label", { id: "pt-count-label", for: "pt-count-range", text: CT.label }),
      el("output", { id: "pt-count-out", for: "pt-count-range", class: "pt-count-out" })
    ]);
    var range = el("input", { type: "range", id: "pt-count-range", min: String(COUNT_MIN), max: String(COUNT_MAX), step: "1", value: String(sliderN) });
    var scale = el("div", { class: "pt-count-scale", "aria-hidden": "true" }, [el("span", { text: String(COUNT_MIN) }), el("span", { text: String(COUNT_MAX) })]);
    var presets = el("div", { class: "pt-count-presets" });
    var vals = (WEEKLY ? [10, 15, 25] : [10, 25, 50, 75, 100]).filter(function (v) { return v >= COUNT_MIN && v <= COUNT_MAX; });
    if (!WEEKLY && vals.indexOf(DEFAULT_N) === -1) { vals.push(DEFAULT_N); vals.sort(function (a, b) { return a - b; }); }
    if (WEEKLY && vals.indexOf(COUNT_MAX) === -1) vals.push(COUNT_MAX);
    vals.forEach(function (v) {
      var b = el("button", { type: "button", class: "pt-count-preset", "data-n": String(v), text: WEEKLY && v === COUNT_MAX ? CT.maxPreset(v) : CT.unit(v) });
      b.addEventListener("click", function () { sliderN = v; range.value = String(v); onSliderCommit(mock); });
      presets.appendChild(b);
    });
    p.appendChild(head); p.appendChild(range); p.appendChild(scale); p.appendChild(presets);
    if (!mock) {
      var actions = el("div", { class: "pt-count-actions" });
      var apply = el("button", { type: "button", class: "btn", id: "pt-count-apply", text: CT.apply });
      apply.addEventListener("click", function () { applyUntimed(sliderN, true); });
      var ns = el("button", { type: "button", class: "btn secondary", id: "pt-count-new", text: CT.newset });
      ns.addEventListener("click", function () { applyUntimed(sliderN, true); });
      actions.appendChild(apply); actions.appendChild(ns);
      p.appendChild(actions);
    }
    p.appendChild(el("p", { class: "pt-count-hint", id: "pt-count-hint" }));
    range.addEventListener("input", function () { sliderN = clampN(range.value); onSliderInput(mock); });
    range.addEventListener("change", function () { sliderN = clampN(range.value); onSliderCommit(mock); });
    countPanel = p;
    return p;
  }
  function refreshCountPanel(mock) {
    if (!countPanel) return;
    var out = countPanel.querySelector("#pt-count-out");
    out.textContent = CT.unit(sliderN);
    var range = countPanel.querySelector("#pt-count-range");
    range.value = String(sliderN);
    range.setAttribute("aria-valuetext", CT.unit(sliderN));
    range.style.setProperty("--pct", ((sliderN - COUNT_MIN) / Math.max(1, COUNT_MAX - COUNT_MIN) * 100) + "%");
    countPanel.querySelectorAll(".pt-count-preset").forEach(function (b) {
      var on = Number(b.getAttribute("data-n")) === sliderN;
      b.classList.toggle("on", on); b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    var hint = countPanel.querySelector("#pt-count-hint");
    if (mock) { hint.textContent = CT.hintMock; return; }
    var pending = sliderN !== activeN;
    var apply = countPanel.querySelector("#pt-count-apply");
    apply.hidden = !pending;
    hint.textContent = pending ? CT.hintPending : CT.hintIdle;
  }
  function inProgress() {
    if (submitted) return true;
    return !!state && state.some(function (_, i) { return answered(i); });
  }
  function onSliderInput(mock) {
    if (mock) { setMockCount(sliderN); return; }
    refreshCountPanel(false);
    if (!inProgress() && sliderN !== activeN) applyUntimed(sliderN, false);
    else refreshCountPanel(false);
  }
  function onSliderCommit(mock) {
    if (mock) { setMockCount(sliderN); return; }
    if (!inProgress() && sliderN !== activeN) applyUntimed(sliderN, false);
    refreshCountPanel(false);
  }

  // Untimed: choose N questions balanced across chapters (proportional to each chapter's share), then shuffle.
  function pickSubset(n, forceNew) {
    if (n >= FULL.length) return forceNew ? shuffle(FULL) : FULL.slice();
    var order = [], by = {};
    FULL.forEach(function (q) { var k = String(q.ch); if (!by[k]) { by[k] = []; order.push(k); } by[k].push(q); });
    var min = order.length <= n ? 1 : 0;
    var shares = largestRemainderMin(order.map(function (k) { return by[k].length; }), n, min);
    var picked = [];
    order.forEach(function (k, i) { picked = picked.concat(shuffle(by[k]).slice(0, shares[i])); });
    if (picked.length < n) {
      var rest = shuffle(FULL.filter(function (q) { return picked.indexOf(q) === -1; }));
      picked = picked.concat(rest.slice(0, n - picked.length));
    }
    return shuffle(picked).slice(0, n);
  }
  function applyUntimed(n, force) {
    n = clampN(n);
    activeN = n; sliderN = n;
    Q = pickSubset(n, force && n >= FULL.length).map(function (q) { return clone(q); });
    app.classList.remove("only-missed");
    silentReset = !force;
    reset();
  }
  function largestRemainderMin(weights, total, minimum) {
    var n = weights.length, w = weights.reduce(function (a, b) { return a + b; }, 0);
    var raw = weights.map(function (x) { return w ? total * x / w : 0; });
    var out = raw.map(function (r) { return Math.max(minimum, Math.floor(r)); });
    var sum = function () { return out.reduce(function (a, b) { return a + b; }, 0); };
    while (sum() < total) {
      var best = 0;
      for (var j = 1; j < n; j++) if ((raw[j] - out[j] > raw[best] - out[best]) || (raw[j] - out[j] === raw[best] - out[best] && weights[j] > weights[best])) best = j;
      out[best] += 1;
    }
    while (sum() > total) {
      var c = -1;
      for (var k = 0; k < n; k++) {
        if (out[k] <= minimum) continue;
        if (c === -1 || raw[k] - out[k] < raw[c] - out[c] || (raw[k] - out[k] === raw[c] - out[c] && k > c)) c = k;
      }
      if (c === -1) break;
      out[c] -= 1;
    }
    return out;
  }

  // Timed mock: N questions, time scaled at the default pace.
  function setMockCount(n) {
    mockCount = clampN(n); sliderN = mockCount;
    if (!testTimeOverride) minutes = mockCount * SEC_PER_Q / 60;
    var f = document.getElementById("pt-count-fact");
    if (f) f.textContent = String(mockCount);
    var intro = document.getElementById("pt-start-intro");
    if (intro) intro.textContent = CT.mockIntro(mockCount);
    var tf = document.getElementById("pt-time-fact");
    if (tf) tf.textContent = fmtDur(minutes);
    syncTimePick();
    refreshCountPanel(true);
  }
  function syncTimePick() {
    var fs = document.querySelector(".pt-timepick");
    if (!fs) return;
    var radios = fs.querySelectorAll('input[name="pt-min"]');
    var matched = false;
    radios.forEach(function (r) { if (r.value !== "custom") { r.checked = Number(r.value) === minutes; if (r.checked) matched = true; } });
    var cin = document.getElementById("pt-min-custom"), num = document.getElementById("pt-min-num");
    if (cin) cin.checked = !matched;
    if (num) num.value = matched ? "" : String(Math.round(minutes * 100) / 100);
  }

  function reset() {
    if (MOCK) { renderStart(); return; }
    if (COUNT_ON && !MOCK && !countPanel) {
      var panel = buildCountPanel(false);
      app.parentNode.insertBefore(panel, app);
    }
    if (COUNT_ON && !MOCK) refreshCountPanel(false);
    submitted = false;
    results = null;
    state = Q.map(function (q) {
      return q.type === "order"
        ? { order: q.options.map(function (o) { return o.k; }), touched: false }
        : { picks: [] };
    });
    render();
    if (!silentReset) window.scrollTo(0, 0);
    silentReset = false;
  }

  function answered(i) {
    var q = Q[i], s = state[i];
    return q.type === "order" ? s.touched : s.picks.length > 0;
  }
  function userAnswer(i) {
    var q = Q[i], s = state[i];
    if (q.type === "order") return s.touched ? s.order.slice() : [];
    return s.picks.slice();
  }
  function grade(i) {
    var q = Q[i], u = userAnswer(i);
    if (!u.length) return false;
    if (q.type === "order") return u.join(",") === q.answer.join(",");
    return sameSet(u, q.answer);
  }

  function updateBar() {
    var n = state.filter(function (_, i) { return answered(i); }).length;
    var p = document.getElementById("pt-progress");
    if (p) p.textContent = "已作答 " + n + " / " + Q.length + " 题";
  }

  function render() {
    app.innerHTML = "";
    var summary = el("section", { class: "pt-summary", id: "pt-summary", hidden: "" });
    app.appendChild(summary);
    var list = el("ol", { class: "pt-list" });
    Q.forEach(function (q, i) { list.appendChild(renderQ(q, i)); });
    app.appendChild(list);
    var bar = el("div", { class: "pt-bar" }, [
      el("span", { id: "pt-progress", class: "pt-progress" }),
      el("button", { type: "button", class: "btn", id: "pt-submit", text: "提交测试" })
    ]);
    bar.querySelector("#pt-submit").addEventListener("click", onSubmit);
    app.appendChild(bar);
    updateBar();
  }

  function renderQ(q, i) {
    var li = el("li", { class: "pt-q", id: "q" + i, "data-i": i });
    var head = el("div", { class: "pt-qhead" });
    head.appendChild(el("span", { class: "pt-num", text: COUNT_ON ? CT.qnum(i + 1, Q.length) : "题目 " + q.n }));
    if (q.type === "sata") head.appendChild(el("span", { class: "pt-tag", text: "多选题：选择所有正确答案" }));
    if (q.type === "order") head.appendChild(el("span", { class: "pt-tag", text: "排序题" }));
    if (q.src === "textbook") head.appendChild(el("span", { class: "pt-tag tb", text: "教材 NCLEX 题" }));
    if ((data.id === "exam1" || WEEKLY || MOCK) && q.ch) head.appendChild(el("span", { class: "pt-tag ch", text: "第 " + q.ch + " 章" }));
    li.appendChild(head);
    li.appendChild(el("p", { class: "pt-stem", text: q.stem }));
    if (q.subs && q.subs.length) {
      var ol = el("ol", { class: "pt-subs" });
      q.subs.forEach(function (t, k) { ol.appendChild(el("li", { text: (k + 1) + ". " + t })); });
      li.appendChild(ol);
    }
    var body = el("div", { class: "pt-body" });
    if (q.type === "order") body.appendChild(renderOrder(q, i));
    else q.options.forEach(function (o) { body.appendChild(renderOpt(q, i, o)); });
    li.appendChild(body);
    li.appendChild(el("div", { class: "pt-feedback", hidden: "" }));
    return li;
  }

  function renderOpt(q, i, o) {
    var type = q.type === "sata" ? "checkbox" : "radio";
    var id = "q" + i + "_" + o.k;
    var input = el("input", { type: type, name: "q" + i, id: id, value: o.k });
    input.checked = state[i].picks.indexOf(o.k) !== -1;
    input.addEventListener("change", function () {
      if (submitted) return;
      var s = state[i];
      if (type === "radio") s.picks = [o.k];
      else s.picks = input.checked ? s.picks.concat(o.k) : s.picks.filter(function (x) { return x !== o.k; });
      updateBar();
    });
    var label = el("label", { class: "pt-opt", for: id, "data-k": o.k }, [
      input, el("span", { class: "pt-letter", text: o.k + ")" }), el("span", { class: "pt-text", text: o.t }),
      el("span", { class: "pt-mark" })
    ]);
    return label;
  }

  function renderOrder(q, i) {
    var wrap = el("div", { class: "pt-order" });
    wrap.appendChild(el("p", { class: "pt-hint", text: "使用 ▲ ▼ 排列顺序，第一步放在最上面。" }));
    var ul = el("ol", { class: "pt-ordlist" });
    wrap.appendChild(ul);
    function draw() {
      ul.innerHTML = "";
      state[i].order.forEach(function (k, pos) {
        var up = el("button", { type: "button", class: "pt-move", "aria-label": "上移", text: "▲" });
        var dn = el("button", { type: "button", class: "pt-move", "aria-label": "下移", text: "▼" });
        up.disabled = submitted || pos === 0;
        dn.disabled = submitted || pos === state[i].order.length - 1;
        up.addEventListener("click", function () { move(pos, -1); });
        dn.addEventListener("click", function () { move(pos, 1); });
        ul.appendChild(el("li", { class: "pt-ordrow", "data-k": k }, [
          el("span", { class: "pt-pos", text: String(pos + 1) }),
          el("span", { class: "pt-text", text: k + ") " + optText(q, k) }),
          el("span", { class: "pt-moves" }, [up, dn])
        ]));
      });
    }
    function move(pos, d) {
      var o = state[i].order, j = pos + d;
      if (submitted || j < 0 || j >= o.length) return;
      var t = o[pos]; o[pos] = o[j]; o[j] = t;
      state[i].touched = true;
      draw(); updateBar();
    }
    wrap._draw = draw;
    draw();
    return wrap;
  }

  function onSubmit() {
    var un = state.filter(function (_, i) { return !answered(i); }).length;
    if (un && !window.confirm("还有 " + un + " 道题未作答，将按错误计分。仍要提交吗？")) return;
    finishSubmit(false);
  }

  function finishSubmit(auto) {
    if (submitted) return;
    stopTimer();
    autoSubmitted = !!auto;
    var un = state.filter(function (_, i) { return !answered(i); }).length;
    submitted = true;
    results = Q.map(function (_, i) { return grade(i); });
    var right = results.filter(Boolean).length;
    Q.forEach(function (q, i) { showFeedback(q, i, results[i]); });
    var pct = Math.round(right * 1000 / Q.length) / 10;
    var sum = document.getElementById("pt-summary");
    sum.hidden = false;
    sum.className = "pt-summary " + (pct >= 80 ? "good" : pct >= 60 ? "ok" : "low");
    sum.innerHTML = "";
    sum.appendChild(el("div", { class: "pt-score" }, [
      el("strong", { text: right + " / " + Q.length }),
      el("span", { text: pct + "%" })
    ]));
    var missed = Q.length - right;
    if (autoSubmitted) sum.appendChild(el("p", { class: "pt-timeup", id: "pt-timeup", text: "⏰ 时间到，测试已自动提交。" }));
    sum.appendChild(el("p", { text: "答对 " + right + " 题，答错 " + missed + " 题" + (un ? "（其中 " + un + " 题未作答）" : "") + "。向下滚动查看每道题及其解析。" }));
    if (MOCK) sum.appendChild(chapterBreakdown());
    var actions = el("div", { class: "pt-actions" });
    var only = el("label", { class: "pt-toggle" }, [el("input", { type: "checkbox", id: "pt-only" }), el("span", { text: " 只显示答错的题" })]);
    only.querySelector("input").addEventListener("change", function (e) {
      document.getElementById("pt-app").classList.toggle("only-missed", e.target.checked);
    });
    var retake = el("button", { type: "button", class: "btn secondary", text: MOCK ? "重新测试（新的随机题组）" : "重新作答 / 重置" });
    retake.addEventListener("click", function () {
      document.getElementById("pt-app").classList.remove("only-missed");
      reset();
    });
    actions.appendChild(only); actions.appendChild(retake);
    sum.appendChild(actions);
    var bar = document.querySelector(".pt-bar");
    bar.innerHTML = "";
    var again = el("button", { type: "button", class: "btn secondary", text: MOCK ? "重新测试（新的随机题组）" : "重新作答 / 重置" });
    again.addEventListener("click", function () { app.classList.remove("only-missed"); reset(); });
    bar.appendChild(el("span", { class: "pt-progress" }, [el("span", { class: "pt-scorelbl", text: "得分：" }), el("span", { text: right + " / " + Q.length + " (" + pct + "%)" })]));
    bar.appendChild(again);
    if (MOCK) {
      var used = minutes * 60 - Math.max(0, remainingSec());
      if (autoSubmitted) used = minutes * 60;
      bar.insertBefore(el("span", { class: "pt-timer done", text: "用时 " + fmtTime(used) }), bar.firstChild);
    }
    window.scrollTo(0, 0);
    sum.setAttribute("tabindex", "-1"); sum.focus({ preventScroll: true });
  }

  function showFeedback(q, i, ok) {
    var li = document.getElementById("q" + i);
    li.classList.add(ok ? "is-right" : "is-wrong");
    li.setAttribute("data-result", ok ? "correct" : "incorrect");
    var u = userAnswer(i);
    // per-option marks for MC / SATA
    if (q.type !== "order") {
      li.querySelectorAll("input").forEach(function (inp) { inp.disabled = true; });
      li.querySelectorAll(".pt-opt").forEach(function (lab) {
        var k = lab.getAttribute("data-k");
        var picked = u.indexOf(k) !== -1, key = q.answer.indexOf(k) !== -1;
        var mark = lab.querySelector(".pt-mark");
        if (picked && key) { lab.classList.add("r-right"); mark.textContent = "✓ correct"; }
        else if (picked && !key) { lab.classList.add("r-wrong"); mark.textContent = "✗ 错误选项"; }
        else if (!picked && key) { lab.classList.add("r-missed"); mark.textContent = q.type === "sata" ? "● missed" : "● 正确答案"; }
      });
    } else {
      var wrap = li.querySelector(".pt-order");
      wrap._draw();
      li.querySelectorAll(".pt-ordrow").forEach(function (row, pos) {
        var k = row.getAttribute("data-k");
        row.classList.add(u.length && q.answer[pos] === k ? "r-right" : "r-wrong");
      });
    }
    var fb = li.querySelector(".pt-feedback");
    fb.hidden = false;
    fb.innerHTML = "";
    fb.appendChild(el("p", { class: "pt-verdict " + (ok ? "right" : "wrong"), text: ok ? "✓ 正确" : "✗ 错误" }));
    fb.appendChild(el("p", { html: "<strong>你的答案：</strong> " }, [el("span", { text: fmt(q, u) })]));
    fb.appendChild(el("p", { html: "<strong>正确答案：</strong> " }, [el("span", { text: fmt(q, q.answer) })]));
    fb.appendChild(el("p", { class: "pt-why", html: "<strong>解析：</strong> " + q.why }));
    if (q.note) fb.appendChild(el("p", { class: "pt-note", html: "<strong>核对教材：</strong> " }, [el("span", { text: q.note })]));
    var meta = [];
    if (q.chTitle && (data.id === "exam1" || WEEKLY || MOCK)) meta.push("第 " + q.ch + " 章：" + q.chTitle);
    if (q.topic) meta.push("复习章节：" + q.topic);
    if (meta.length) fb.appendChild(el("p", { class: "pt-meta", text: meta.join(" · ") }));
  }


  /* ---------------- Timed mock exam (data.mode === "mock") ---------------- */
  function rand() {
    if (window.crypto && window.crypto.getRandomValues) {
      var a = new Uint32Array(1); window.crypto.getRandomValues(a); return a[0] / 4294967296;
    }
    return Math.random();
  }
  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rand() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function fmtTime(sec) {
    sec = Math.max(0, Math.ceil(sec));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    var mm = (h ? String(m).padStart(2, "0") : String(m));
    return (h ? h + ":" : "") + mm + ":" + String(s).padStart(2, "0");
  }
  function fmtDur(min) {
    if (min < 1) return Math.round(min * 60) + " seconds";
    if (min === 1) return "1 minute";
    return (Math.round(min * 100) / 100) + " minutes";
  }

  function mockAlloc() {
    var alloc = {};
    if (COUNT_ON && mockCount !== data.count) return scaledMockAlloc(mockCount);
    Object.keys(data.plan).forEach(function (k) { alloc[k] = data.plan[k]; });
    (data.tieGroups || []).forEach(function (g) {
      shuffle(g.chapters).forEach(function (ch, i) { alloc[String(ch)] = g.takes[i]; });
    });
    return alloc;
  }
  // Non-default counts: chapter shares proportional to bank size, keeping the default minimum per chapter
  // when it fits (otherwise at least 1 per chapter when N >= number of chapters).
  function scaledMockAlloc(total) {
    var chs = data.chapters;
    var base = data.id === "midterm-mock" ? 3 : 4;
    var min = base * chs.length <= total ? base : (chs.length <= total ? 1 : 0);
    var shares = largestRemainderMin(chs.map(function (c) { return c.bank; }), total, min);
    var alloc = {};
    chs.forEach(function (c, i) { alloc[String(c.n)] = shares[i]; });
    return alloc;
  }
  function typeQuotas(chInfo, take) {
    var types = ["mc", "sata", "order"].filter(function (t) { return chInfo.types[t] > 0; });
    var q = largestRemainderJS(types.map(function (t) { return chInfo.types[t]; }), take);
    var out = {};
    types.forEach(function (t, i) { out[t] = Math.min(q[i], chInfo.types[t]); });
    return out;
  }
  function largestRemainderJS(weights, total) {
    var n = weights.length, w = weights.reduce(function (a, b) { return a + b; }, 0);
    var raw = weights.map(function (x) { return w ? total * x / w : 0; });
    var out = raw.map(Math.floor);
    while (out.reduce(function (a, b) { return a + b; }, 0) < total) {
      var best = -1, bv = -Infinity;
      for (var j = 0; j < n; j++) { var v = raw[j] - out[j] + rand() * 1e-6; if (v > bv) { bv = v; best = j; } }
      out[best] += 1;
    }
    return out;
  }

  // The bank has only 4 ordering items out of 461, so a chapter's proportional share of ordering
  // (about 0.17) would round to 0 almost every time. Balance across the whole mock instead: the number
  // of ordering items is floor(expected) or ceil(expected), chosen so the average matches the bank's
  // ordering share (about 0.65 per mock). Swaps stay inside the same chapter, so chapter counts hold.
  function balanceOrdering(picked) {
    var poolOrder = data.questions.filter(function (q) { return q.type === "order"; });
    var expected = (COUNT_ON ? mockCount : data.count) * poolOrder.length / data.questions.length;
    var want = Math.floor(expected) + (rand() < expected - Math.floor(expected) ? 1 : 0);
    var have = picked.filter(function (q) { return q.type === "order"; }).length;
    while (have < want) {
      var avail = poolOrder.filter(function (q) { return picked.indexOf(q) === -1 && picked.some(function (p) { return p.ch === q.ch && p.type === "mc"; }); });
      if (!avail.length) break;
      var add = avail[Math.floor(rand() * avail.length)];
      var mcIdx = picked.map(function (p, i) { return p.ch === add.ch && p.type === "mc" ? i : -1; }).filter(function (i) { return i >= 0; });
      picked[mcIdx[Math.floor(rand() * mcIdx.length)]] = add;
      have++;
    }
    while (have > want) {
      var ordIdx = picked.map(function (p, i) { return p.type === "order" ? i : -1; }).filter(function (i) { return i >= 0; });
      var drop = ordIdx[Math.floor(rand() * ordIdx.length)];
      var repl = data.questions.filter(function (q) { return q.ch === picked[drop].ch && q.type === "mc" && picked.indexOf(q) === -1; });
      if (!repl.length) break;
      picked[drop] = repl[Math.floor(rand() * repl.length)];
      have--;
    }
    return picked;
  }

  function drawMock() {
    var alloc = mockAlloc(), picked = [];
    data.chapters.forEach(function (c) {
      var take = alloc[String(c.n)] || 0;
      var quotas = typeQuotas(c, take);
      var chosen = [];
      ["mc", "sata", "order"].forEach(function (t) {
        var items = data.questions.filter(function (q) { return q.ch === c.n && q.type === t; });
        chosen = chosen.concat(shuffle(items).slice(0, quotas[t] || 0));
      });
      if (chosen.length < take) { // safety: fill from the chapter's remaining questions
        var rest = data.questions.filter(function (q) { return q.ch === c.n && chosen.indexOf(q) === -1; });
        chosen = chosen.concat(shuffle(rest).slice(0, take - chosen.length));
      }
      picked = picked.concat(chosen);
    });
    picked = balanceOrdering(picked);
    return shuffle(picked).map(function (q, i) {
      var c = clone(q);
      c.poolN = q.n;
      c.n = i + 1;
      if (c.type !== "order") c.options = shuffle(c.options);
      return c;
    });
  }

  function stopTimer() {
    if (timerId) { clearInterval(timerId); timerId = null; }
  }
  function remainingSec() { return (deadline - Date.now()) / 1000; }
  function tickTimer() {
    var t = document.getElementById("pt-timer");
    if (!t || submitted) { stopTimer(); return; }
    var r = remainingSec();
    t.textContent = fmtTime(r);
    t.classList.toggle("warn", r <= 600 && r > 300);
    t.classList.toggle("danger", r <= 300);
    if (r <= 0) { stopTimer(); finishSubmit(true); }
  }

  function renderStart() {
    stopTimer();
    countPanel = null;
    submitted = false; results = null; Q = []; autoSubmitted = false;
    app.classList.remove("only-missed");
    app.innerHTML = "";
    var card = el("section", { class: "pt-start", id: "pt-start" });
    card.appendChild(el("h2", { text: data.label }));
    var facts = el("ul", { class: "pt-facts" }, [
      el("li", {}, [el("strong", { id: "pt-count-fact", text: String(COUNT_ON ? mockCount : data.count) }), el("span", { text: " questions" })]),
      el("li", {}, [el("strong", { id: "pt-time-fact", text: fmtDur(minutes) }), el("span", { text: " 考试时间" })])
    ]);
    card.appendChild(facts);
    if (COUNT_ON) { sliderN = mockCount; card.appendChild(buildCountPanel(true)); refreshCountPanel(true); }
    card.appendChild(el("p", { id: "pt-start-intro", text: COUNT_ON ? CT.mockIntro(mockCount) : "每次开始都会从共 " + data.questions.length + " 道题的完整题库中随机抽取 " + data.count + " 道题，覆盖考试 1 的全部 13 章。计时到 0:00 时测试会自动提交。" }));
    var fs = el("fieldset", { class: "pt-timepick" });
    fs.appendChild(el("legend", { text: "时间限制" }));
    var presets = [60, 75, 90, 120];
    var isPreset = presets.indexOf(minutes) !== -1;
    presets.forEach(function (m) {
      var id = "pt-min-" + m;
      var inp = el("input", { type: "radio", name: "pt-min", id: id, value: String(m) });
      inp.checked = minutes === m;
      inp.addEventListener("change", function () { if (inp.checked) setMinutes(m); });
      fs.appendChild(el("label", { for: id, class: "pt-timeopt" }, [inp, el("span", { text: m + " min" + (m === data.minutes ? " (default)" : "") })]));
    });
    var cid = "pt-min-custom";
    var cin = el("input", { type: "radio", name: "pt-min", id: cid, value: "custom" });
    cin.checked = !isPreset;
    var num = el("input", { type: "number", id: "pt-min-num", min: "1", max: "300", step: "1", "aria-label": "自定义时间限制（分钟）" });
    if (!isPreset) num.value = String(Math.round(minutes));
    cin.addEventListener("change", function () { if (cin.checked) { if (!num.value) num.value = String(data.minutes); setMinutes(Number(num.value)); num.focus(); } });
    num.addEventListener("input", function () {
      var v = Number(num.value);
      if (v >= 1 && v <= 300) { cin.checked = true; setMinutes(v); }
    });
    fs.appendChild(el("label", { for: cid, class: "pt-timeopt" }, [cin, el("span", { text: "自定义：" }), num, el("span", { text: "min" })]));
    card.appendChild(fs);
    if (COUNT_ON) syncTimePick();
    var start = el("button", { type: "button", class: "btn pt-startbtn", id: "pt-start-btn", text: "开始模拟考试" });
    start.addEventListener("click", startMock);
    card.appendChild(start);
    app.appendChild(card);
    window.scrollTo(0, 0);
  }
  function setMinutes(m) {
    minutes = m;
    var f = document.getElementById("pt-time-fact");
    if (f) f.textContent = fmtDur(minutes);
  }

  function startMock() {
    Q = drawMock();
    submitted = false; results = null; autoSubmitted = false;
    state = Q.map(function (q) {
      return q.type === "order"
        ? { order: q.options.map(function (o) { return o.k; }), touched: false }
        : { picks: [] };
    });
    app.classList.remove("only-missed");
    render();
    deadline = Date.now() + minutes * 60 * 1000;
    var bar = document.querySelector(".pt-bar");
    var timer = el("span", { class: "pt-timer", id: "pt-timer", role: "timer", "aria-label": "剩余时间" });
    bar.insertBefore(timer, bar.firstChild);
    stopTimer();
    timerId = setInterval(tickTimer, 250);
    tickTimer();
    window.scrollTo(0, 0);
  }

  function chapterBreakdown() {
    var by = {};
    Q.forEach(function (q, i) {
      var b = by[q.ch] || (by[q.ch] = { ch: q.ch, title: q.chTitle, n: 0, right: 0 });
      b.n += 1; if (results[i]) b.right += 1;
    });
    var rows = data.chapters.map(function (c) { return by[c.n]; }).filter(Boolean);
    var wrap = el("div", { class: "pt-breakdown", id: "pt-breakdown" });
    wrap.appendChild(el("h3", { text: "各章得分" }));
    var tbl = el("table", { class: "pt-table" });
    tbl.appendChild(el("thead", {}, [el("tr", {}, [
      el("th", { text: "Chapter" }), el("th", { text: "Correct" }), el("th", { text: "Percent" }), el("th", { class: "pt-barcell", text: "" })
    ])]));
    var tb = el("tbody");
    rows.forEach(function (b) {
      var pct = Math.round(b.right * 100 / b.n);
      var lvl = pct >= 80 ? "good" : pct >= 60 ? "ok" : "low";
      var fill = el("span", { class: "pt-fill " + lvl });
      fill.style.width = pct + "%";
      tb.appendChild(el("tr", { "data-ch": b.ch }, [
        el("th", { scope: "row", html: "第 " + b.ch + " 章" + ' <small>' + escapeHtml(b.title) + "</small>" }),
        el("td", { text: b.right + " / " + b.n }),
        el("td", { text: pct + "%" }),
        el("td", { class: "pt-barcell" }, [el("span", { class: "pt-track" }, [fill])])
      ]));
    });
    tbl.appendChild(tb);
    wrap.appendChild(el("div", { class: "pt-tablewrap" }, [tbl]));
    var weak = rows.filter(function (b) { return b.right / b.n < 0.8; })
      .sort(function (a, b) { return (a.right / a.n) - (b.right / b.n) || a.ch - b.ch; }).slice(0, 3);
    if (weak.length) {
      wrap.appendChild(el("p", { class: "pt-weak", text: "优先复习的章节：" + weak.map(function (b) { return "第 " + b.ch + " 章（" + b.right + "/" + b.n + "）"; }).join(", ") + "." }));
    } else {
      wrap.appendChild(el("p", { class: "pt-weak", text: "很好：每一章的正确率都达到 80% 或以上。" }));
    }
    return wrap;
  }
  function escapeHtml(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  window.__pt = {
    get Q() { return Q; },
    grade: function () { return results; },
    mock: MOCK,
    draw: MOCK ? drawMock : null,
    pool: MOCK ? data.questions : null,
    remaining: function () { return MOCK && deadline ? remainingSec() : null; }
  };
  if (WEEKLY && !MOCK) Q = pickSubset(DEFAULT_N, true).map(function (q) { return clone(q); });   // weekly: start with a random draw
  reset();
})();
