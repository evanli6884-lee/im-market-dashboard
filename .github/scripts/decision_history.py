"""Carry forward only decisions already computed from public snapshot fields."""
from datetime import datetime, timedelta
import json
import os
from pathlib import Path
from time import sleep
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

PUBLIC_SITE = "https://evanli6884-lee.github.io/im-market-dashboard"


def read_published(filename):
    revision = os.environ["GITHUB_RUN_ID"]
    request = Request(f"{PUBLIC_SITE}/{filename}?run={revision}", headers={"Cache-Control": "no-cache"})
    for attempt in range(3):
        try:
            with urlopen(request, timeout=12) as reply:
                return json.load(reply)
        except HTTPError as error:
            if error.code == 404:
                return None
            if attempt == 2:
                raise
        except (OSError, URLError):
            if attempt == 2:
                raise
        sleep(2)


def append_decision(entries, snapshot):
    asof = datetime.fromisoformat(snapshot["asof"])
    if entries and datetime.fromisoformat(entries[0]["asof"]) > asof:
        raise ValueError("A newer public market snapshot has already been published")
    earliest = asof - timedelta(days=45)
    history = [entry for entry in entries
               if earliest <= datetime.fromisoformat(entry["asof"]) < asof]
    state = snapshot["state"]
    if state.get("code"):
        entry = {"asof": snapshot["asof"], "symbol": snapshot["main"]["symbol"],
                 **{key: state[key] for key in ("label", "confidence", "signals", "risks", "watch", "events")
                    if key in state}}
        history.insert(0, entry)
    return history


if __name__ == "__main__":
    site = Path("site")
    snapshot = json.loads((site / "snapshot.json").read_text())
    previous = read_published("decision-history.json")
    if previous is None:
        prior = read_published("snapshot.json")
        entries = append_decision([], prior) if prior else []
    else:
        entries = previous["entries"]
    history = append_decision(entries, snapshot)
    (site / "decision-history.json").write_text(
        json.dumps({"entries": history, "next": None}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
