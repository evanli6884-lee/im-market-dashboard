"use strict";

const decisionLog = (() => {
  const pane = document.getElementById("decision-scroll");
  const log = document.getElementById("decision-entries");
  const hint = document.getElementById("decision-empty");
  const more = document.getElementById("decision-more");
  const entries = new Map();
  const payloads = new WeakMap();
  let next = null;
  let limit = 30;
  let revision;
  let pending = false;
  let paged = false;

  const minute = entry => entry.asof.slice(0, 16);
  const directions = /^(上涨|下跌)(增仓|减仓)$/;
  const periodLabel = label => directions.test(label) ? "近 5 分钟 · " + label : label;
  const windows = [["5", "近 5 分钟"], ["15", "近 15 分钟"], ["60", "近 60 分钟"],
    ["open", "开盘首根以来"], ["high", "日高以来"]];

  function showContext(context) {
    const section = document.getElementById("judgment-context");
    section.hidden = !context?.end;
    if (section.hidden) return;
    const last = document.getElementById("judgment-context-at");
    last.dateTime = context.end;
    last.textContent = "截至 " + clock(context.end);
    const rows = windows.map(([key, label]) => {
      const item = context.windows[key];
      const move = item?.price_pct, change = item?.oi_delta;
      const direction = move == null || change == null ? "—"
        : (move > 0 ? "上涨" : move < 0 ? "下跌" : "价平") + (change > 0 ? "增仓" : change < 0 ? "减仓" : "仓平");
      const digits = Math.abs(move) > 0 && Math.abs(move) < .01 ? 3 : 2;
      return [label, [signed(move, "%", digits), move], [signed(change, " 手", 0), change], direction];
    });
    table("judgment-windows", rows, 4);
    [...document.getElementById("judgment-windows").rows].forEach((row, i) => {
      const [key] = windows[i];
      const item = context.windows[key];
      if (!item) return;
      const start = clock(item.start);
      row.title = start + "–" + clock(context.end) + (item.oi_pct == null ? "" : " · 持仓 " + signed(item.oi_pct, "%"));
      row.cells[0].append(" ", Object.assign(document.createElement("small"), {textContent: start}));
    });
  }

  function build(entry, open) {
    const row = document.createElement("details");
    row.dataset.minute = minute(entry);
    payloads.set(row, JSON.stringify(entry));
    row.open = open;
    const header = document.createElement("summary");
    const time = document.createElement("time");
    time.dateTime = entry.asof;
    time.textContent = entry.asof.slice(5, 10) + " " + entry.asof.slice(11, 16);
    const label = document.createElement("strong");
    label.textContent = periodLabel(entry.label);
    const contract = document.createElement("span");
    contract.textContent = entry.symbol;
    header.append(time, label, contract);
    row.append(header);
    const detail = document.createElement("ul");
    const messages = [...(entry.events ?? []).map(event => event[1]), ...(entry.signals ?? []),
      ...(entry.risks ?? []), ...(entry.watch ? [entry.watch] : [])];
    for (const message of messages) {
      const item = document.createElement("li");
      item.textContent = message;
      detail.append(item);
    }
    if (messages.length) row.append(detail);
    return row;
  }

  function render(keepingPosition = false) {
    const oldTop = pane.scrollTop;
    const existing = new Map([...log.children].map(row => [row.dataset.minute, row]));
    const anchor = oldTop > 0 && [...log.children].find(row => row.getBoundingClientRect().bottom > pane.getBoundingClientRect().top);
    const anchorTop = anchor && anchor.getBoundingClientRect().top;
    const previousFirst = log.firstElementChild;
    const ordered = [...entries.values()].sort((a, b) => b.asof.localeCompare(a.asof));
    const rows = ordered.slice(0, limit).map((entry, i) => {
      const prior = existing.get(minute(entry));
      if (prior && payloads.get(prior) === JSON.stringify(entry)) return prior;
      return build(entry, prior?.open ?? (i === 0 && oldTop === 0));
    });
    if (oldTop === 0 && previousFirst && rows[0]?.dataset.minute !== previousFirst.dataset.minute) {
      const old = rows.find(row => row.dataset.minute === previousFirst.dataset.minute);
      if (old) old.open = false;
    }
    rows.forEach((row, i) => {
      if (log.children[i] !== row) log.insertBefore(row, log.children[i] ?? null);
    });
    while (log.children.length > rows.length) log.lastElementChild.remove();
    if (keepingPosition && anchor) {
      const updated = rows.find(row => row.dataset.minute === anchor.dataset.minute);
      if (updated) pane.scrollTop += updated.getBoundingClientRect().top - anchorTop;
    }
    hint.hidden = Boolean(entries.size);
    more.hidden = entries.size <= limit && !next;
    more.disabled = pending;
  }

  async function request(before, key) {
    if (pending) return;
    pending = true;
    more.disabled = true;
    try {
      const query = new URLSearchParams(before ? {before} : {v: key});
      const response = await fetch("./decision-history.json?" + query, {cache: "no-store"});
      if (!response.ok) throw new Error("判断记录暂不可用");
      const result = await response.json();
      for (const row of result.entries) {
        const prior = entries.get(minute(row));
        if (!prior || row.asof >= prior.asof) entries.set(minute(row), row);
      }
      if (before) {
        next = result.next;
        paged = true;
        limit += 30;
      } else {
        revision = key;
        if (!paged) next = result.next;
      }
      hint.textContent = "暂无判断记录";
      render(!before);
    } catch {
      if (!entries.size) hint.textContent = "判断记录暂未载入";
    } finally {
      pending = false;
      more.disabled = false;
    }
  }

  function loadOlder() {
    if (pending || more.hidden) return;
    if (entries.size > limit) {
      limit += 30;
      render();
    } else if (next) request(next);
  }

  more.addEventListener("click", loadOlder);
  pane.addEventListener("scroll", () => {
    if (pane.scrollTop > 0 && pane.scrollHeight - pane.clientHeight - pane.scrollTop < 35) loadOlder();
  });
  return {periodLabel, showContext,
    update(view) {
      const section = document.getElementById("decision-history");
      section.hidden = view.mode === "demo";
      const key = view.asof + "/" + Object.keys(view.gex).length;
      if (!section.hidden && key !== revision) request(null, key);
    }
  };
})();
