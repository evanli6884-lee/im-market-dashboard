"use strict";

const openvlabTable = (() => {
  let data, rendered, selected;
  const rightFields = ["last", "bid", "ask", "iv", "volume", "open_interest"];
  const number = (value, digits = 1) => value == null ? "—" : value.toLocaleString("zh-CN", {
    minimumFractionDigits: digits, maximumFractionDigits: digits
  });
  const at = value => value ? value.slice(0, 10) + " " + value.slice(11, 19) : "—";
  const el = id => document.getElementById(id);

  function fresh(ts, maxAge = 10 * 60_000) {
    const age = Date.now() - Date.parse(ts);
    return age >= -90_000 && age <= maxAge;
  }

  function officialSurface(snapshot) {
    return (snapshot.option_table?.expiries ?? []).filter(item => fresh(item.volatility?.fetched_at))
      .map(item => ({
        expiry: item.expiry,
        atm: item.volatility.atm_iv / 100,
        put_skew: item.volatility.put_iv == null ? null : (item.volatility.put_iv - item.volatility.atm_iv) / 100,
        call_skew: item.volatility.call_iv == null ? null : (item.volatility.call_iv - item.volatility.atm_iv) / 100,
        rr: item.volatility.risk_reversal == null ? null : item.volatility.risk_reversal / 100
      }));
  }

  function makeCell(text, tag = "td") {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  }

  function volatilityGrid(expiries) {
    const rows = expiries.filter(item => item.volatility).map(item => {
      const info = item.volatility;
      const delta = info.atm_iv != null && info.atm_iv_yday != null
        ? info.atm_iv - info.atm_iv_yday : null;
      const row = document.createElement("tr");
      const values = [
        item.expiry,
        info.atm_iv == null ? "—" : number(info.atm_iv, 2) + "%",
        delta == null ? "—" : (delta > 0 ? "+" : "") + number(delta, 2) + " pp",
        number(info.skew, 2),
        info.risk_reversal == null ? "—" : number(info.risk_reversal, 2) + " pp",
        info.asof.length === 10 ? info.asof : at(info.asof),
        at(info.fetched_at) + (fresh(info.fetched_at) ? "" : " · 较早")
      ];
      row.append(...values.map(value => makeCell(value)));
      if (delta) row.children[2].className = delta > 0 ? "up" : "down";
      return row;
    });
    el("ov-vol-body").replaceChildren(...rows);
    el("ov-vol-panel").hidden = !rows.length;
  }

  function formatQuote(side, field) {
    const value = side?.[field];
    if (value == null || (["last", "bid", "ask", "iv"].includes(field) && value <= 0)) return "—";
    if (field === "iv") return number(value, 2) + "%";
    return number(value, field === "volume" || field === "open_interest" ? 0 : 1);
  }

  function renderQuotes() {
    const month = data?.expiries?.find(item => item.exp === selected);
    const body = el("ov-quote-body");
    const scroll = el("ov-chain-scroll");
    el("ov-range").disabled = !month?.forward;
    el("ov-light-link").hidden = !month;
    if (!month) {
      body.replaceChildren();
      scroll.hidden = true;
      return;
    }
    el("ov-light-link").href = "https://www.openvlab.cn/chart/light/IM" + month.exp;
    const nearest = month.forward == null ? -1 : month.rows.reduce((best, row, index) =>
      Math.abs(row.strike - month.forward) < Math.abs(month.rows[best].strike - month.forward) ? index : best, 0);
    const trimmed = el("ov-range").value === "near" && nearest >= 0;
    const rows = trimmed ? month.rows.slice(Math.max(0, nearest - 5), nearest + 6) : month.rows;
    body.replaceChildren(...rows.map(item => {
      const row = document.createElement("tr");
      if (month.rows[nearest] === item) row.classList.add("ov-atm");
      row.append(...rightFields.slice().reverse().map(field => makeCell(formatQuote(item.call, field))));
      const strike = makeCell(number(item.strike, 0), "th");
      strike.scope = "row";
      row.append(strike, ...rightFields.map(field => makeCell(formatQuote(item.put, field))));
      return row;
    }));
    scroll.hidden = false;
  }

  function updateStatus() {
    const month = data?.expiries?.find(item => item.exp === selected);
    const note = [];
    if (month) {
      note.push("报价 " + at(month.asof) + " 北京时间");
      if (!fresh(month.asof)) note.push("保留上次快照");
      if (month.forward != null) note.push("远期 " + number(month.forward));
      note.push(el("ov-quote-body").rows.length + " / " + month.rows.length + " 档");
    }
    if (data?.note) note.push(data.note);
    el("ov-quote-note").textContent = note.length ? note.join(" · ") : "等待 OpenVLab 行情";
  }

  function update(snapshot) {
    data = snapshot.option_table;
    const panel = el("ov-panel");
    panel.hidden = !data;
    const gexLink = el("ov-gex-link");
    const symbol = snapshot.main?.symbol;
    gexLink.href = /^IM[0-9]{4}$/.test(symbol || "")
      ? "https://www.openvlab.cn/gex/lens/" + symbol
      : "https://www.openvlab.cn/volatility/analysis/IM";
    if (!data) {
      rendered = undefined;
      return;
    }
    const expiries = data.expiries ?? [];
    const selector = el("ov-expiry");
    const signature = expiries.map(x => x.exp + ":" + x.asof + ":" + x.volatility?.fetched_at).join("|");
    if (rendered !== signature) {
      rendered = signature;
      if (!expiries.some(item => item.exp === selected)) selected = expiries[0]?.exp;
      const options = expiries.map(item => new Option(item.expiry, item.exp));
      selector.replaceChildren(...options);
      selector.disabled = !options.length;
      if (selected) selector.value = selected;
      volatilityGrid(expiries);
      renderQuotes();
    }
    updateStatus();
  }

  el("ov-expiry").addEventListener("change", event => {
    selected = event.target.value;
    el("ov-chain-scroll").scrollTop = 0;
    renderQuotes();
    updateStatus();
  });
  el("ov-range").addEventListener("change", () => {
    el("ov-chain-scroll").scrollTop = 0;
    renderQuotes();
    updateStatus();
  });
  return {update, officialSurface};
})();
