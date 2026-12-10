"use strict";

const openvlabVolatility = (() => {
  let rendered;
  const el = id => document.getElementById(id);
  const formatTime = value => value ? value.slice(0, 10) + " " + value.slice(11, 19) : "—";

  function recent(ts) {
    const age = Date.now() - Date.parse(ts);
    return age >= -90_000 && age <= 10 * 60_000;
  }

  function officialSurface(snapshot) {
    return (snapshot.option_table?.expiries ?? []).filter(item => recent(item.volatility?.fetched_at))
      .map(item => ({
        expiry: item.expiry,
        atm: item.volatility.atm_iv / 100,
        put_skew: item.volatility.put_iv == null ? null : (item.volatility.put_iv - item.volatility.atm_iv) / 100,
        call_skew: item.volatility.call_iv == null ? null : (item.volatility.call_iv - item.volatility.atm_iv) / 100,
        rr: item.volatility.risk_reversal == null ? null : item.volatility.risk_reversal / 100
      }));
  }

  function renderSummary(expiries) {
    const rows = expiries.filter(item => item.volatility).map(item => {
      const info = item.volatility;
      const delta = info.atm_iv != null && info.atm_iv_yday != null ? info.atm_iv - info.atm_iv_yday : null;
      const row = document.createElement("tr");
      const values = [
        item.expiry, info.atm_iv == null ? "—" : fixed(info.atm_iv, 2) + "%",
        signed(delta, " pp"), fixed(info.skew, 2), signed(info.risk_reversal, " pp"),
        info.asof.length === 10 ? info.asof : formatTime(info.asof),
        formatTime(info.fetched_at) + (recent(info.fetched_at) ? "" : " · 较早")
      ];
      for (const value of values) {
        const cell = document.createElement("td");
        cell.textContent = value;
        row.append(cell);
      }
      if (delta) row.children[2].className = delta > 0 ? "up" : "down";
      return row;
    });
    el("ov-vol-body").replaceChildren(...rows);
  }

  function update(snapshot) {
    const symbol = snapshot.main?.symbol;
    el("ov-gex-link").href = /^IM[0-9]{4}$/.test(symbol || "")
      ? "https://www.openvlab.cn/gex/lens/" + symbol
      : "https://www.openvlab.cn/volatility/analysis/IM";
    const expiries = (snapshot.option_table?.expiries ?? []).filter(item => item.volatility);
    el("ov-panel").hidden = !expiries.length;
    const signature = expiries.map(row => row.exp + ":" + row.volatility.fetched_at).join("|");
    if (rendered !== signature) {
      rendered = signature;
      renderSummary(expiries);
    }
  }
  return {update, officialSurface};
})();
