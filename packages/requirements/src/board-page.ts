import type { Board } from "./board";

/*
 * The requirement board as one HTML file (TASK-086): opens from disk with no network, no
 * server and no outside script or font. The data rides in a JSON script tag with every `<`
 * escaped, and the page script only ever sets text, so markup inside a requirement stays text.
 */

export function renderBoardPage(board: Board): string {
  const data = JSON.stringify(board).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>需求看板</title>
<style>${STYLE}</style>
</head>
<body>
<header class="top">
  <div>
    <h1>需求看板</h1>
    <p class="meta" id="meta"></p>
  </div>
  <p class="total"><b id="total"></b><span>条需求</span></p>
</header>
<main>
  <section aria-label="按状态" class="chips" id="status-chips"></section>
  <section aria-label="各模块进度" class="modules" id="modules"></section>
  <section aria-label="筛选" class="filters">
    <div class="seg" id="module-filter" role="group" aria-label="模块"></div>
    <div class="seg" id="kind-filter" role="group" aria-label="类型"></div>
    <input id="query" type="search" placeholder="搜编号、标题、原话、任务号" aria-label="搜索">
  </section>
  <p class="count" id="count" aria-live="polite"></p>
  <table class="list">
    <colgroup><col class="c-id"><col><col class="c-status"><col class="c-tasks"><col class="c-origin"></colgroup>
    <thead><tr><th>编号</th><th>需求</th><th>状态</th><th>任务</th><th>来源</th></tr></thead>
    <tbody id="rows"></tbody>
  </table>
</main>
<script type="application/json" id="board-data">${data}</script>
<script>${SCRIPT}</script>
</body>
</html>
`;
}

const STYLE = `
:root {
  --paper: #f7f5f0; --surface: #fff; --ink: #24272e; --soft: #6b6f78; --line: #e3e0d9;
  --accent: #b23a2f; --radius: 10px;
  --s-已实现: #2f7d5b; --s-降级实现: #8a7a2a; --s-进行中: #2f62a8; --s-未开始: #9a9ea6;
  --s-待确认: #c27c0e; --s-未完成: #b23a2f; --s-已移交: #6b5aa6; --s-已撤回: #c9c4ba; --s-其他: #b8bcc4;
  font-family: "Noto Sans SC", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
  color: var(--ink); background: var(--paper);
}
* { box-sizing: border-box; }
body { margin: 0 auto; max-width: 1200px; padding: 32px 24px 64px; }
.top { display: flex; justify-content: space-between; align-items: end; gap: 16px; border-bottom: 2px solid var(--ink); padding-bottom: 16px; }
h1 { margin: 0; font-size: 2.25rem; letter-spacing: -0.01em; }
.meta { margin: 4px 0 0; color: var(--soft); font-size: 0.875rem; }
.meta code { font-family: Consolas, monospace; background: var(--surface); padding: 1px 6px; border-radius: 4px; }
.total { margin: 0; display: flex; align-items: baseline; gap: 6px; color: var(--soft); }
.total b { font-size: 3rem; color: var(--ink); line-height: 1; }
main { display: grid; gap: 20px; margin-top: 20px; }
.chips { display: flex; flex-wrap: wrap; gap: 8px; }
.chip { display: inline-flex; align-items: center; gap: 8px; padding: 6px 12px; border: 1px solid var(--line); border-radius: 999px; background: var(--surface); color: var(--ink); font: inherit; font-size: 0.875rem; cursor: pointer; }
.chip b { font-variant-numeric: tabular-nums; }
.chip[aria-pressed="true"] { border-color: var(--ink); box-shadow: inset 0 0 0 1px var(--ink); }
.dot { width: 10px; height: 10px; border-radius: 50%; flex: none; }
.modules { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; }
.module { padding: 14px 16px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); display: grid; gap: 8px; }
.module h2 { margin: 0; font-size: 0.95rem; }
.module p { margin: 0; color: var(--soft); font-size: 0.8125rem; }
.bar { display: flex; height: 8px; border-radius: 999px; overflow: hidden; background: var(--line); }
.bar span { display: block; height: 100%; }
.filters { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; }
.seg { display: inline-flex; flex-wrap: wrap; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; background: var(--surface); }
.seg button { border: 0; border-right: 1px solid var(--line); background: none; padding: 7px 12px; font: inherit; font-size: 0.875rem; color: var(--ink); cursor: pointer; }
.seg button:last-child { border-right: 0; }
.seg button[aria-pressed="true"] { background: var(--ink); color: var(--surface); }
#query { flex: 1; min-width: 200px; padding: 8px 12px; border: 1px solid var(--line); border-radius: 8px; font: inherit; background: var(--surface); }
button:focus-visible, input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.count { margin: 0; color: var(--soft); font-size: 0.875rem; }
.list { width: 100%; table-layout: fixed; border-collapse: separate; border-spacing: 0; background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); overflow: hidden; }
.list th { text-align: left; font-size: 0.8125rem; color: var(--soft); font-weight: 600; padding: 10px 12px; border-bottom: 1px solid var(--line); background: #fbfaf7; }
.list td { padding: 10px 12px; border-bottom: 1px solid var(--line); vertical-align: top; font-size: 0.9rem; overflow-wrap: anywhere; }
.c-id { width: 112px; } .c-status { width: 180px; } .c-tasks { width: 190px; } .c-origin { width: 150px; }
.tasks { font-family: Consolas, monospace; font-size: 0.8125rem; line-height: 1.6; }
.row { cursor: pointer; }
.row:hover td { background: #fbfaf7; }
.row[data-open="true"] td { background: #f3f1ea; }
.id { font-family: Consolas, monospace; font-size: 0.8125rem; white-space: nowrap; }
.toggle { border: 0; padding: 0; background: none; color: var(--ink); font: inherit; cursor: pointer; text-decoration: underline; text-decoration-color: var(--line); text-underline-offset: 3px; }
.toggle:hover { text-decoration-color: currentColor; }
.status { display: inline-flex; align-items: baseline; gap: 6px; }
.status .dot { transform: translateY(1px); }
.muted { color: var(--soft); }
.detail td { background: #fdfcf9; padding: 16px 20px 20px; }
.detail-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(320px, 100%), 1fr)); gap: 16px 28px; }
.detail h3 { margin: 0 0 6px; font-size: 0.8125rem; color: var(--soft); font-weight: 600; letter-spacing: 0.04em; }
.detail .text { margin: 0; white-space: pre-wrap; line-height: 1.65; font-size: 0.875rem; }
.detail .wide { grid-column: 1 / -1; }
.links { display: flex; flex-wrap: wrap; gap: 6px; }
.link { border: 1px solid var(--line); border-radius: 6px; background: var(--surface); padding: 2px 8px; font: inherit; font-size: 0.8125rem; color: var(--ink); cursor: pointer; }
.link:hover { border-color: var(--ink); }
.history { width: 100%; border-collapse: collapse; font-size: 0.8125rem; }
.history th, .history td { border-bottom: 1px solid var(--line); padding: 6px 8px; text-align: left; vertical-align: top; }
.history th { color: var(--soft); font-weight: 600; }
.empty td { text-align: center; color: var(--soft); padding: 32px; }
@media (max-width: 720px) {
  body { padding: 20px 16px 48px; }
  .list th:nth-child(4), .list td:nth-child(4), .list th:nth-child(5), .list td:nth-child(5) { display: none; }
  .c-tasks, .c-origin { width: 0; visibility: collapse; }
  .c-status { width: 120px; }
}
`;

const SCRIPT = `
(function () {
  var board = JSON.parse(document.getElementById("board-data").textContent);
  var GROUPS = ["已实现", "降级实现", "进行中", "未开始", "待确认", "未完成", "已移交", "已撤回", "其他"];
  var KINDS = [["all", "全部"], ["original", "原始"], ["derived", "衍生"], ["table", "旧表"]];
  var state = { module: "all", kind: "all", groups: [], query: "", open: fromHash() };
  // The address may carry anything after #; a bad one just opens nothing.
  function fromHash() {
    try { return decodeURIComponent(location.hash.slice(1)); } catch (e) { return ""; }
  }
  function rowOf(id) {
    return Array.prototype.find.call(document.querySelectorAll("tr.row"), function (r) { return r.dataset.id === id; });
  }
  var tasks = {};
  board.tasks.forEach(function (t) { tasks[t.id] = t; });
  var moduleTitle = {};
  board.modules.forEach(function (m) { moduleTitle[m.key] = m.title; });

  function el(tag, props) {
    var node = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      if (k === "text") node.textContent = props[k];
      else if (k === "on") Object.keys(props.on).forEach(function (e) { node.addEventListener(e, props.on[e]); });
      else node.setAttribute(k, props[k]);
    });
    for (var i = 2; i < arguments.length; i++) if (arguments[i]) node.append(arguments[i]);
    return node;
  }
  function color(group) { return "var(--s-" + group + ")"; }
  function dot(group) { return el("span", { class: "dot", style: "background:" + color(group), "aria-hidden": "true" }); }
  function count(items, group) { return items.filter(function (i) { return i.group === group; }).length; }

  function matches(item) {
    if (state.module !== "all" && item.module !== state.module) return false;
    if (state.kind !== "all" && item.kind !== state.kind) return false;
    if (state.groups.length && state.groups.indexOf(item.group) < 0) return false;
    var q = state.query.trim().toLowerCase();
    if (!q) return true;
    return [item.id, item.title, item.description, item.quote, item.acceptance, item.note, item.tasks.join(" ")]
      .join("\\n").toLowerCase().indexOf(q) >= 0;
  }

  function renderHead() {
    var meta = document.getElementById("meta");
    meta.replaceChildren("生成于 " + board.generatedAt + " · 需求改了以后重新运行 ", el("code", { text: "pnpm req:board" }));
    document.getElementById("total").textContent = board.items.length;
    var chips = GROUPS.filter(function (g) { return count(board.items, g) > 0; }).map(function (g) {
      return el("button", {
        type: "button", class: "chip", "aria-pressed": String(state.groups.indexOf(g) >= 0),
        on: { click: function () {
          var at = state.groups.indexOf(g);
          if (at >= 0) state.groups.splice(at, 1); else state.groups.push(g);
          render();
        } },
      }, dot(g), el("span", { text: g }), el("b", { text: String(count(board.items, g)) }));
    });
    document.getElementById("status-chips").replaceChildren.apply(document.getElementById("status-chips"), chips);
    var cards = board.modules.map(function (m) {
      var mine = board.items.filter(function (i) { return i.module === m.key; });
      var bar = el("div", { class: "bar", role: "img", "aria-label": GROUPS.map(function (g) { return g + " " + count(mine, g); }).join("，") });
      GROUPS.forEach(function (g) {
        var n = count(mine, g);
        if (n) bar.append(el("span", { style: "width:" + (100 * n / mine.length) + "%;background:" + color(g) }));
      });
      var done = count(mine, "已实现") + count(mine, "降级实现");
      return el("article", { class: "module" }, el("h2", { text: m.title }),
        mine.length ? bar : null,
        el("p", { text: mine.length ? "已实现 " + done + " / 共 " + mine.length + " 条" : "还没有需求" }));
    });
    document.getElementById("modules").replaceChildren.apply(document.getElementById("modules"), cards);
  }

  function segment(id, options, key) {
    var box = document.getElementById(id);
    box.replaceChildren.apply(box, options.map(function (o) {
      return el("button", { type: "button", "aria-pressed": String(state[key] === o[0]),
        on: { click: function () { state[key] = o[0]; render(); } }, text: o[1] });
    }));
  }

  function jump(id) {
    state.module = "all"; state.kind = "all"; state.groups = []; state.query = "";
    document.getElementById("query").value = "";
    state.open = id; history.replaceState(null, "", "#" + encodeURIComponent(id));
    render();
    var row = rowOf(id);
    if (row) row.scrollIntoView({ block: "center" });
  }

  function linkList(ids, describe) {
    if (!ids.length) return el("p", { class: "text muted", text: "无" });
    var box = el("div", { class: "links" });
    ids.forEach(function (id) {
      var known = board.items.some(function (i) { return i.id === id; });
      box.append(known
        ? el("button", { type: "button", class: "link", text: id, on: { click: function () { jump(id); } } })
        : el("span", { class: "link", text: describe ? describe(id) : id }));
    });
    return box;
  }

  function block(title, content, wide) {
    if (!content) return null;
    return el("div", { class: wide ? "wide" : "" }, el("h3", { text: title }), content);
  }
  function text(value) { return value ? el("p", { class: "text", text: value }) : null; }

  function detail(item) {
    var changes = null;
    if (item.changes.length) {
      changes = el("table", { class: "history" },
        el("thead", {}, el("tr", {}, el("th", { text: "日期" }), el("th", { text: "改了什么" }), el("th", { text: "原话或依据" }), el("th", { text: "提出人" }))));
      var body = el("tbody");
      item.changes.forEach(function (c) {
        body.append(el("tr", {}, el("td", { text: c.date }), el("td", { text: c.what }), el("td", { text: c.basis }), el("td", { text: c.by })));
      });
      changes.append(body);
    }
    var taskBox = el("div", { class: "links" });
    item.tasks.forEach(function (id) {
      var t = tasks[id];
      taskBox.append(el("span", { class: "link", title: t ? t.title : "", text: t ? id + " · " + t.status : id }));
    });
    var grid = el("div", { class: "detail-grid" },
      block("描述", text(item.description), true),
      block("说明", text(item.note), true),
      block("验收标准", text(item.acceptance), true),
      block("原话", text(item.quote), true),
      block("变更历史", changes, true),
      block("上级需求", linkList(item.parents)),
      block("下级需求", linkList(item.children)),
      block("任务", item.tasks.length ? taskBox : el("p", { class: "text muted", text: "无" })),
      block("ADR", item.adr.length ? el("p", { class: "text", text: item.adr.join("、") }) : null),
      block("文件", el("p", { class: "text muted", text: item.file })));
    return el("tr", { class: "detail" }, el("td", { colspan: "5" }, grid));
  }

  function renderRows() {
    var shown = board.items.filter(matches);
    document.getElementById("count").textContent = shown.length === board.items.length
      ? "全部 " + shown.length + " 条，点一行看详情"
      : "筛出 " + shown.length + " 条（共 " + board.items.length + " 条）";
    var rows = [];
    shown.forEach(function (item) {
      var open = state.open === item.id;
      // The whole row answers a click; the button in it is the keyboard's way in.
      rows.push(el("tr", { class: "row", "data-id": item.id, "data-open": String(open),
        on: { click: function () { toggle(item.id); } } },
        el("td", { class: "id" }, el("button", { type: "button", class: "toggle", "aria-expanded": String(open), text: item.id })),
        el("td", {}, el("div", { text: item.title }), el("div", { class: "muted", text: moduleTitle[item.module] })),
        el("td", {}, el("span", { class: "status" }, dot(item.group), el("span", { text: item.status || "—" }))),
        el("td", { class: "tasks", text: item.tasks.join("、") || "—" }),
        el("td", { class: "muted", text: item.kind === "table" ? "旧表" : item.origin })));
      if (open) rows.push(detail(item));
    });
    if (!rows.length) rows.push(el("tr", { class: "empty" }, el("td", { colspan: "5", text: "没有符合条件的需求" })));
    var body = document.getElementById("rows");
    body.replaceChildren.apply(body, rows);
  }

  function toggle(id) {
    state.open = state.open === id ? "" : id;
    history.replaceState(null, "", state.open ? "#" + encodeURIComponent(state.open) : location.pathname + location.search);
    renderRows();
    var row = rowOf(id);
    if (row) row.querySelector(".toggle").focus();
  }

  function render() {
    renderHead();
    segment("module-filter", [["all", "全部模块"]].concat(board.modules.map(function (m) { return [m.key, m.title]; })), "module");
    segment("kind-filter", KINDS, "kind");
    renderRows();
  }

  document.getElementById("query").addEventListener("input", function (e) { state.query = e.target.value; renderRows(); });
  render();
  if (state.open) jump(state.open);
})();
`;
