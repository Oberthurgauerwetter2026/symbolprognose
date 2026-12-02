"""Rolling retention of the front archive (R2, fronts-archive/).

Everything heavy lives in object storage; the database holds only the settings.
Per category a term's files expire by age:
  model      fields.npz                               60 days
  debug      v/<version>/debug/*.png, compare.png     60 days
  reference  reference.png (DWD chart)                90 days
  geojson    fronts.geojson, reference.geojson       365 days
  stats      index, status, storage, meta, validation  never
On top of that the archive never stays above its budget: when it is exceeded,
the oldest heavy files go first. Terms of protected weather regimes are exempt
up to their own limit, and the terms of the running validation window are the
last to be touched. Files that belong to no term of the index are orphans and
are removed. The index row of a term records which categories still exist.

Pure: `category`, `term_of`, `plan`, `level`, `growth_per_month`. Run daily with
--cleanup; without it only the usage is measured and the budget enforced.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
import urllib.error
import urllib.request

PREFIX = "fronts-archive"
HEAVY = ("debug", "model", "reference")     # order in which the budget frees space
CATEGORIES = ("model", "debug", "reference", "geojson", "stats")
DEFAULTS = {
    "days": {"model": 60, "debug": 60, "reference": 90, "geojson": 365},
    "budget_gb": 3.0,          # whole archive
    "protected_gb": 0.5,       # share of it that protected regimes may hold beyond their age
    "protected_regimes": [],   # regime ids kept on request
}
VALIDATION_DAYS = 35           # running 30-day validation plus a margin: touched last
ORPHAN_GRACE_H = 48            # a term being written right now is not an orphan yet
GB = 1024 ** 3
# Cloudflare R2 standard storage (developers.cloudflare.com/r2/pricing, read 2 Dec 2026).
TARIFF = {"usd_per_gb_month": 0.015, "free_gb": 10.0, "source": "Cloudflare R2 Standard"}
HISTORY_DAYS = 400


def term_of(key):
    """Term (YYYYMMDDHH) a key belongs to, or None for files of the archive itself."""
    part = key[len(PREFIX) + 1:].split("/")[0] if key.startswith(PREFIX + "/") else ""
    return part if len(part) == 10 and part.isdigit() else None


def category(key):
    rel = key[len(PREFIX) + 1:] if key.startswith(PREFIX + "/") else None
    if rel in ("index.json", "status.json", "storage.json"):
        return "stats"
    if rel is None or term_of(key) is None:
        return "other"
    name = rel.split("/", 1)[1] if "/" in rel else ""
    if name == "fields.npz":
        return "model"
    if name == "reference.png":
        return "reference"
    if name == "reference.geojson":
        return "geojson"
    if name == "meta.json":
        return "stats"
    parts = name.split("/")
    if len(parts) >= 3 and parts[0] == "v":
        if parts[2] == "fronts.geojson":
            return "geojson"
        if parts[2] == "validation.json":
            return "stats"
        if parts[2] == "compare.png" or (parts[2] == "debug" and len(parts) == 4 and parts[3].endswith(".png")):
            return "debug"
    return "other"


def age_days(term, now):
    return (now - dt.datetime.strptime(term, "%Y%m%d%H")).total_seconds() / 86400


def merge_config(raw):
    """Settings from the editor over the defaults; anything unusable falls back."""
    cfg = json.loads(json.dumps(DEFAULTS))
    if not isinstance(raw, dict):
        return cfg
    for cat, low in (("model", VALIDATION_DAYS), ("debug", VALIDATION_DAYS), ("reference", VALIDATION_DAYS), ("geojson", 90)):
        v = (raw.get("days") or {}).get(cat)
        if isinstance(v, (int, float)) and low <= v <= 3650:
            cfg["days"][cat] = int(v)
    for key, low, high in (("budget_gb", 0.5, 50.0), ("protected_gb", 0.0, 50.0)):
        v = raw.get(key)
        if isinstance(v, (int, float)) and low <= v <= high:
            cfg[key] = float(v)
    cfg["protected_gb"] = min(cfg["protected_gb"], cfg["budget_gb"])
    cfg["protected_regimes"] = sorted({int(v) for v in raw.get("protected_regimes") or [] if isinstance(v, int)})
    return cfg


def plan(objects, regimes, config, now, by_age=True):
    """What to delete. objects: [(key, size)], regimes: {term: regime id or None} of the index.

    Returns {'delete': {key: reason}, 'lapsed': terms whose protection did not fit its limit,
    'forced': the budget reached into protected or validation terms, 'protected': terms kept}.
    """
    delete, sizes, cats = {}, {}, {}
    for key, size in objects:
        sizes[key], cats[key] = size, category(key)
        term = term_of(key)
        if cats[key] == "other" or (term is not None and term not in regimes and age_days(term, now) * 24 > ORPHAN_GRACE_H):
            delete[key] = "orphan"

    # Protection: newest protected terms first, until their limit is used up.
    wanted = sorted((t for t, r in regimes.items() if r in config["protected_regimes"]), reverse=True)
    heavy_of = {}
    for key in sizes:
        if key not in delete and cats[key] in HEAVY:
            heavy_of[term_of(key)] = heavy_of.get(term_of(key), 0) + sizes[key]
    protected, lapsed, used = set(), [], 0
    for term in wanted:
        if used + heavy_of.get(term, 0) <= config["protected_gb"] * GB:
            protected.add(term)
            used += heavy_of.get(term, 0)
        else:
            lapsed.append(term)

    if by_age:
        for key in sizes:
            term, cat = term_of(key), cats[key]
            if key in delete or term is None or term in protected or cat not in config["days"]:
                continue
            if age_days(term, now) > config["days"][cat]:
                delete[key] = "age"

    # Budget: oldest heavy files first; validation window and protected terms only as a last resort.
    def total():
        return sum(s for k, s in sizes.items() if k not in delete)

    forced = False
    budget = config["budget_gb"] * GB
    live = sorted({t for t in map(term_of, sizes) if t})
    stages = (lambda t: t not in protected and age_days(t, now) > VALIDATION_DAYS,
              lambda t: t in protected,
              lambda t: True)
    for stage, allowed in enumerate(stages):
        if total() <= budget:
            break
        for term in live:
            if not allowed(term):
                continue
            for cat in HEAVY:
                for key in [k for k in sizes if k not in delete and term_of(k) == term and cats[k] == cat]:
                    delete[key] = "budget"
                    forced = forced or stage > 0
            if total() <= budget:
                break
    return {"delete": delete, "lapsed": sorted(lapsed), "forced": forced, "protected": sorted(protected - {t for t in protected if not heavy_of.get(t)})}


def usage(objects):
    out = {c: {"files": 0, "bytes": 0} for c in CATEGORIES}
    for key, size in objects:
        cat = category(key)
        cat = cat if cat in out else "stats"
        out[cat]["files"] += 1
        out[cat]["bytes"] += size
    return out


def level(total, budget):
    share = total / budget if budget else 0.0
    return "over" if share > 1 else "warn90" if share >= 0.9 else "warn80" if share >= 0.8 else "ok"


def growth_per_month(history):
    """Bytes per 30 days from the first and last daily total (None below three days of history)."""
    if len(history) < 2:
        return None
    first, last = history[0], history[-1]
    days = (dt.date.fromisoformat(last["day"]) - dt.date.fromisoformat(first["day"])).days
    return None if days < 3 else round((last["bytes"] - first["bytes"]) / days * 30)


def monthly_cost(archive_bytes, bucket_bytes):
    """Share of the R2 bill the archive causes: only storage above the free allowance costs."""
    if bucket_bytes is None:
        return None
    over = max(0.0, bucket_bytes / 1e9 - TARIFF["free_gb"])
    caused = min(over, archive_bytes / 1e9)
    return round(caused * TARIFF["usd_per_gb_month"], 4)


def load_config(url):
    """Settings from the editor. No route yet (404): defaults. Unreachable: None, and nothing is deleted by age."""
    if not url:
        return merge_config(None)
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "front-archive-retention"})
        with urllib.request.urlopen(req, timeout=30) as res:
            return merge_config(json.loads(res.read()))
    except urllib.error.HTTPError as err:
        return merge_config(None) if err.code == 404 else None
    except (OSError, ValueError):
        return None


def run(store, config, cleanup, now=None, bucket_bytes=None, log=print):
    from front_archive import get_json, put_json
    now = now or dt.datetime.now(dt.timezone.utc).replace(tzinfo=None)
    index = get_json(store, f"{PREFIX}/index.json")
    report = get_json(store, f"{PREFIX}/storage.json") or {"history": [], "last_cleanup": None}
    objects = store.list(PREFIX + "/")
    if index is None:
        log("[retention] kein Index: nichts wird gelöscht")
        return None
    usable = config is not None
    cfg = config or merge_config(None)
    regimes = {r["term"]: (r.get("regime") or {}).get("id") for r in index["terms"]}
    # Without readable settings nothing expires by age and no protection may lapse: only measure.
    todo = plan(objects, regimes, cfg, now, by_age=cleanup) if usable else {"delete": {}, "lapsed": [], "forced": False, "protected": []}
    if not cleanup:      # between the daily runs only the budget acts
        todo["delete"] = {k: why for k, why in todo["delete"].items() if why == "budget"}
    sizes = dict(objects)
    if todo["delete"]:
        store.delete(todo["delete"])
        log(f"[retention] {len(todo['delete'])} Dateien gelöscht, {sum(sizes[k] for k in todo['delete']) / 1e6:.1f} MB")
    left = [(k, s) for k, s in objects if k not in todo["delete"]]

    # The index says per term which categories still exist; a row never points at a deleted file.
    present = {}
    for key, _ in left:
        if term_of(key):
            present.setdefault(term_of(key), set()).add(category(key))
    changed = False
    for row in index["terms"]:
        kept = {c: c in present.get(row["term"], set()) for c in ("model", "debug", "reference", "geojson")}
        guard = row["term"] in todo["protected"]
        if row.get("kept") != kept or bool(row.get("protected")) != guard:
            row["kept"], row["protected"], changed = kept, guard, True
    if changed:
        put_json(store, f"{PREFIX}/index.json", index)
        left = store.list(PREFIX + "/")      # the index itself changed size

    use = usage(left)
    total = sum(c["bytes"] for c in use.values())
    day = now.date().isoformat()
    history = [h for h in report.get("history", []) if h["day"] != day][-HISTORY_DAYS:] + [{"day": day, "bytes": total}]
    if cleanup or todo["delete"]:
        by_reason = {}
        for key, why in todo["delete"].items():
            item = by_reason.setdefault(why, {"files": 0, "bytes": 0})
            item["files"] += 1
            item["bytes"] += sizes[key]
        last = {"at": now.isoformat(timespec="seconds") + "Z", "daily": bool(cleanup), "settings_read": usable,
                "deleted": by_reason, "forced": todo["forced"], "lapsed_protection": todo["lapsed"]}
        if cleanup or not report.get("last_cleanup"):
            report["last_cleanup"] = last
        else:
            report["last_budget_action"] = last
    if bucket_bytes is not None:
        report["bucket_bytes"] = bucket_bytes
    budget = cfg["budget_gb"] * GB
    report.update(generated_at=now.isoformat(timespec="seconds") + "Z", total_bytes=total, by_category=use, history=history,
                  budget_bytes=round(budget), level=level(total, budget), growth_bytes_per_month=growth_per_month(history),
                  cost_usd_per_month=monthly_cost(total, report.get("bucket_bytes")), tariff=TARIFF, config=cfg,
                  protected_terms=todo["protected"])
    put_json(store, f"{PREFIX}/storage.json", report)
    log(f"[retention] Archiv {total / 1e6:.1f} MB von {cfg['budget_gb']} GB ({report['level']})")
    return report


def main(argv=None):
    from front_archive import LocalStore, R2Store
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--dir", help="archive in this folder instead of R2 (local work)")
    ap.add_argument("--config-url", help="public address of the editor's retention settings")
    ap.add_argument("--cleanup", action="store_true", help="daily run: expire by age and remove orphans")
    a = ap.parse_args(argv)
    store = LocalStore(a.dir) if a.dir else R2Store()
    bucket = None
    if a.cleanup and not a.dir:      # whole bucket once a day: the free allowance is shared with the other products
        bucket = sum(size for _, size in store.list(""))
    config = load_config(a.config_url)
    if config is None:
        print("[retention] Einstellungen nicht lesbar: nur Verbrauch gemessen, nichts gelöscht", file=sys.stderr)
    run(store, config, a.cleanup, bucket_bytes=bucket)
    return 0


if __name__ == "__main__":
    sys.exit(main())
