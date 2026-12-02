"""Rolling retention of the front archive (R2, fronts-archive/).

Everything heavy lives in object storage; the database holds only the settings.
Per category a term's files expire by age:
  model      fields.npz                               60 days
  debug      v/<version>/debug/*.png, compare.png     60 days
  reference  reference.png (DWD chart)                90 days
  geojson    fronts.geojson, reference.geojson       365 days
  stats      index, status, storage, meta, validation  never
On top of that the archive is held below its budget: when it is reached, the
oldest heavy files go first, then those of protected weather regimes. Terms of
the running validation window are never deleted for the budget; if that leaves
the archive too full, new terms are archived in reduced form (fronts and
statistics only, see front_archive.py) until space is free again, and
storage.json says so. Files that belong to no term of the index are orphans and
are removed. The index row of a term records which categories still exist.

Pure: `category`, `term_of`, `plan`, `level`, `growth_per_month`. Run daily with
--cleanup; without it only the usage is measured and the budget enforced.
--selftest runs the same code on test files under their own prefix and proves
that the real archive is left alone.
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
VALIDATION_DAYS = 35           # running 30-day validation plus a margin: never deleted for the budget
RESERVE_TERMS = 8              # room kept free for one archive run (front_archive.py takes at most eight terms)
RESERVE_SHARE = 0.1            # ... but never more than this share of the budget
SELFTEST_ROOT = "fronts-archive-selftest/"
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
    'forced': the budget reached into protected terms, 'protected': terms kept,
    'reserve': bytes kept free below the budget, 'full': nothing deletable is left and the
    archive is still above budget minus reserve}.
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

    # Budget: oldest heavy files first, protected terms after them. The validation window is never touched.
    def total():
        return sum(s for k, s in sizes.items() if k not in delete)

    forced = False
    budget = config["budget_gb"] * GB
    reserve = min(RESERVE_TERMS * sum(heavy_of.values()) / len(heavy_of), RESERVE_SHARE * budget) if heavy_of else 0.0
    target = budget - reserve
    live = sorted({t for t in map(term_of, sizes) if t})
    stages = (lambda t: t not in protected and age_days(t, now) > VALIDATION_DAYS,
              lambda t: t in protected and age_days(t, now) > VALIDATION_DAYS)
    for stage, allowed in enumerate(stages):
        if total() <= target:
            break
        for term in live:
            if not allowed(term):
                continue
            for cat in HEAVY:
                for key in [k for k in sizes if k not in delete and term_of(k) == term and cats[k] == cat]:
                    delete[key] = "budget"
                    forced = forced or stage > 0
            if total() <= target:
                break
    return {"delete": delete, "lapsed": sorted(lapsed), "forced": forced, "reserve": round(reserve), "full": total() > target,
            "protected": sorted(protected - {t for t in protected if not heavy_of.get(t)})}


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
    todo = plan(objects, regimes, cfg, now, by_age=cleanup) if usable else {"delete": {}, "lapsed": [], "forced": False, "protected": [], "reserve": 0, "full": None}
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
    # Too full although everything deletable is gone: new terms are archived in reduced form until space is free.
    # Without readable settings the mode stays as it was.
    if usable:
        mode = "reduced" if total > budget - todo["reserve"] else "full"
        was = report.get("archiving") or {}
        report["archiving"] = {"mode": mode, "since": was.get("since") if was.get("mode") == mode else now.isoformat(timespec="seconds") + "Z",
                               "reserve_bytes": todo["reserve"]}
        if mode == "reduced":
            log("[retention] Limit erreicht und nichts Entbehrliches mehr vorhanden: neue Termine werden reduziert archiviert")
    report.update(generated_at=now.isoformat(timespec="seconds") + "Z", total_bytes=total, by_category=use, history=history,
                  budget_bytes=round(budget), level=level(total, budget), growth_bytes_per_month=growth_per_month(history),
                  cost_usd_per_month=monthly_cost(total, report.get("bucket_bytes")), tariff=TARIFF, config=cfg,
                  protected_terms=todo["protected"])
    put_json(store, f"{PREFIX}/storage.json", report)
    log(f"[retention] Archiv {total / 1e6:.1f} MB von {cfg['budget_gb']} GB ({report['level']})")
    return report


class Sandbox:
    """The same store under another root: the self-test works there and never sees the real archive."""

    def __init__(self, store, root):
        self.store, self.root = store, root

    def get(self, key):
        return self.store.get(self.root + key)

    def list(self, prefix):
        return [(key[len(self.root):], size) for key, size in self.store.list(self.root + prefix)]

    def delete(self, keys):
        self.store.delete([self.root + key for key in keys])

    def put(self, key, body, content_type="application/octet-stream"):
        self.store.put(self.root + key, body, content_type)


def selftest(store, now=None, log=print):
    """Daily cleanup, budget and the refusal without settings on test files of their own.

    Works under SELFTEST_ROOT in the same store with the same list/delete calls as the real
    run, removes its files again and checks that the real archive is byte for byte as before.
    """
    from front_archive import get_json, put_json
    now = now or dt.datetime.now(dt.timezone.utc).replace(tzinfo=None)
    real_before = sorted(store.list(PREFIX + "/"))
    box, quiet, checks = Sandbox(store, SELFTEST_ROOT), (lambda *_: None), []

    def check(name, ok):
        checks.append({"name": name, "ok": bool(ok)})
        log(f"[selftest] {'ok     ' if ok else 'FEHLER '} {name}")

    def term(days=0.0):
        return (now - dt.timedelta(days=days)).strftime("%Y%m%d%H")

    names = {"model": "fields.npz", "reference": "reference.png", "geojson": "v/t/fronts.geojson", "debug": "v/t/debug/1.png",
             "stats": "v/t/validation.json"}

    def fill(t):
        for cat, name in names.items():
            box.put(f"{PREFIX}/{t}/{name}", b"x" * (1000 if cat in HEAVY else 50))
        box.put(f"{PREFIX}/{t}/v/t/compare.png", b"x" * 1000)
        box.put(f"{PREFIX}/{t}/reference.geojson", b"x" * 50)
        box.put(f"{PREFIX}/{t}/meta.json", b"x" * 50)

    def has(t, cat):
        return f"{PREFIX}/{t}/{names[cat]}" in keys

    try:
        store.delete([key for key, _ in store.list(SELFTEST_ROOT)])       # leftovers of a run that was cut off
        a, b, c, g, d, orphan, young = term(400), term(100), term(70), term(50), term(10), term(5), term(1 / 24)
        for t in (a, b, c, g, d, orphan, young):
            fill(t)
        box.put(f"{PREFIX}/stray.txt", b"x")
        put_json(box, f"{PREFIX}/index.json", {"versions": {}, "terms": [
            {"term": t, "regime": {"id": 1}, "model": {}, "results": {}} for t in sorted((a, b, c, g, d))]})

        # 1. The daily (and the manually started) cleanup with the standard periods.
        report = run(box, merge_config(None), cleanup=True, now=now, log=quiet)
        keys = {key for key, _ in box.list(PREFIX + "/")}
        check("über 365 Tage: nur Kennzahlen bleiben", not any(has(a, x) for x in ("model", "debug", "reference", "geojson")) and has(a, "stats"))
        check("100 Tage: Modellfelder, Bilder und Referenzkarte gelöscht, Fronten bleiben",
              not any(has(b, x) for x in ("model", "debug", "reference")) and has(b, "geojson") and has(b, "stats"))
        check("70 Tage: Modellfelder und Bilder gelöscht, Referenzkarte bleibt", not has(c, "model") and not has(c, "debug") and has(c, "reference"))
        check("laufende Prüfung (10 und 50 Tage): alles bleibt", all(has(t, x) for t in (d, g) for x in names))
        check("verwaiste Dateien gelöscht, gerade entstehender Termin bleibt",
              not any(has(orphan, x) for x in names) and f"{PREFIX}/stray.txt" not in keys and all(has(young, x) for x in names))
        rows = {r["term"]: r for r in get_json(box, f"{PREFIX}/index.json")["terms"]}
        check("Index: Einträge zeigen nur auf vorhandene Dateien",
              rows[a]["kept"] == {"model": False, "debug": False, "reference": False, "geojson": False}
              and rows[c]["kept"] == {"model": False, "debug": False, "reference": True, "geojson": True}
              and all(rows[d]["kept"].values()) and len(rows) == 5)
        check("Bericht: Zeitpunkt und Ergebnis der Bereinigung", bool(report["last_cleanup"]["daily"]) and report["last_cleanup"]["deleted"].get("age", {}).get("files", 0) > 0
              and report["last_cleanup"]["deleted"].get("orphan", {}).get("files", 0) > 0 and report["archiving"]["mode"] == "full")

        # 2. Individually configured periods are what counts.
        longer = merge_config({"days": {"model": 120, "debug": 120, "reference": 120, "geojson": 365}})
        box.put(f"{PREFIX}/{c}/fields.npz", b"x" * 1000)
        run(box, longer, cleanup=True, now=now, log=quiet)
        kept_longer = f"{PREFIX}/{c}/fields.npz" in {key for key, _ in box.list(PREFIX + "/")}
        run(box, merge_config(None), cleanup=True, now=now, log=quiet)
        keys = {key for key, _ in box.list(PREFIX + "/")}
        check("eingestellte Frist gilt: 70 Tage alte Modellfelder bleiben bei 120 Tagen, fallen bei 60", kept_longer and not has(c, "model"))

        # 3. Without readable settings nothing is deleted.
        box.put(f"{PREFIX}/{b}/fields.npz", b"x" * 1000)
        run(box, None, cleanup=True, now=now, log=quiet)
        keys = {key for key, _ in box.list(PREFIX + "/")}
        check("Einstellungen nicht lesbar: nichts gelöscht", has(b, "model"))

        # 4. A budget far too small, between two daily runs: old heavy files go, the validation window stays.
        tight = merge_config(None)
        tight["budget_gb"] = 1500 / GB
        report = run(box, tight, cleanup=False, now=now, log=quiet)
        keys = {key for key, _ in box.list(PREFIX + "/")}
        check("Limit: Entbehrliches ausserhalb der laufenden Prüfung gelöscht", not has(c, "reference") and not has(g, "model") and not has(g, "reference") and not has(b, "model"))
        check("Limit: Daten der laufenden Prüfung und Fronten bleiben", all(has(d, x) for x in names) and has(g, "geojson") and has(b, "geojson"))
        check("Limit: Archivierung reduziert und im Bericht gemeldet", report["archiving"]["mode"] == "reduced" and report["level"] == "over")
    except Exception as err:  # noqa: BLE001 - a broken test is a failed test, and the test files still go
        check(f"Selbsttest abgebrochen: {err}", False)
    finally:
        store.delete([key for key, _ in store.list(SELFTEST_ROOT)])
    check("Testdateien wieder entfernt", not store.list(SELFTEST_ROOT))
    check("echtes Archiv unverändert", sorted(store.list(PREFIX + "/")) == real_before)
    return {"at": now.isoformat(timespec="seconds") + "Z", "ok": all(c["ok"] for c in checks), "checks": checks}


def main(argv=None):
    from front_archive import LocalStore, R2Store
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--dir", help="archive in this folder instead of R2 (local work)")
    ap.add_argument("--config-url", help="public address of the editor's retention settings")
    ap.add_argument("--cleanup", action="store_true", help="daily run: expire by age and remove orphans")
    ap.add_argument("--selftest", action="store_true", help="prove deletion on test files of their own; the real archive is not touched")
    a = ap.parse_args(argv)
    store = LocalStore(a.dir) if a.dir else R2Store()
    if a.selftest:
        from front_archive import get_json, put_json
        result = selftest(store)
        report = get_json(store, f"{PREFIX}/storage.json")
        if report is not None:      # shown in the dashboard next to the last cleanup
            report["selftest"] = result
            put_json(store, f"{PREFIX}/storage.json", report)
        print(f"[selftest] {'bestanden' if result['ok'] else 'NICHT bestanden'}: {sum(c['ok'] for c in result['checks'])} von {len(result['checks'])} Prüfungen")
        return 0 if result["ok"] else 1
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
