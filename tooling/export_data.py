"""Export chart-ready data from the frozen CS 506 project. Python 3.10+."""

import argparse
from collections import Counter, defaultdict
import csv
import json
from pathlib import Path


FINAL_CAT = ["SV Pre-Crash Movement", "CP movement", "Speed bin"]
DIRECTION = [
    "SV front", "SV rear", "SV side", "CP front", "CP rear", "CP side",
    "Head-on", "Side impact", "Rear-ended while stopped",
]
FINAL = FINAL_CAT + ["Occupied", "Stopped"] + DIRECTION
WEATHER = [
    "Weather - Clear", "Weather - Cloudy", "Weather - Rain", "Weather - Severe Wind",
    "Weather - Snow", "Weather - Fog/Smoke/Haze Combined",
]
ORIGINAL = ["Roadway Type", "SV Pre-Crash Movement", "SV Precrash Speed (MPH)", "Wet Surface"] + WEATHER
SIMPLE = ["Roadway Type", "SV Pre-Crash Movement", "Speed bin", "Stopped", "Bad weather", "Wet Surface"]
DIRECTION_MOVE = SIMPLE + ["CP movement"] + DIRECTION
CITY_BASE = DIRECTION_MOVE + ["Time of day", "Belt status", "Hour sin", "Hour cos"]
CITY_FEATURES = [
    ("City", "City", ["City"]),
    ("Driver", "Driver / operator type", ["Driver / Operator Type"]),
    ("City + Driver", "City + driver / operator type", ["City", "Driver / Operator Type"]),
]
ENGINEERING = [
    ("Current features", "Early feature set", ORIGINAL),
    ("Simplified (speed bins, stopped, 1 bad-weather flag)", "Simplified features", SIMPLE),
    ("Simplified + direction of impact", "Simplified + impact direction", SIMPLE + DIRECTION),
    ("Simplified + other vehicle's movement", "Simplified + other vehicle's movement", SIMPLE + ["CP movement"]),
    ("Simplified + context (Waymo, driverless, state)", "Simplified + operator context",
     SIMPLE + ["Waymo", "Driverless (remote only)", "State"]),
    ("Direction of impact + other vehicle's movement", "Impact direction + other vehicle's movement", DIRECTION_MOVE),
    ("Direction + movement + number of impact points", "Direction + movement + contact counts",
     DIRECTION_MOVE + ["SV impact points", "CP impact points"]),
    ("Crash With only", "Crash partner only", ["Crash With"]),
    ("Direction + movement + Crash With", "Direction + movement + crash partner", DIRECTION_MOVE + ["Crash With"]),
    ("Time of day", "Time of day only", ["Time of day"]),
    ("Seat-belt status", "Seat-belt status only", ["Passenger belt status"]),
    ("Time of day + seat-belt status", "Time of day + seat-belt status", ["Time of day", "Passenger belt status"]),
    ("Direction + movement + time + belt status", "Direction + movement + time + seat belt",
     DIRECTION_MOVE + ["Time of day", "Passenger belt status"]),
    ("Direction + movement + Crash With + time + belt status", "Direction + movement + time + seat belt + partner",
     DIRECTION_MOVE + ["Time of day", "Passenger belt status", "Crash With"]),
]
EXTENSIONS = [
    ("Add time of day", "Final features + time of day", ["Time of day"]),
    ("Add seat-belt status", "Final features + seat-belt status", ["Passenger belt status"]),
    ("Add time of day + seat-belt status", "Final features + time + seat belt", ["Time of day", "Passenger belt status"]),
    ("Add narrative text before contact", "Final features + pre-contact narrative", ["Narrative before contact"]),
]
PARTNER = ("without Crash With", "with Crash With")


def read(project, relative):
    with (project / "results" / relative).open(encoding="utf-8-sig", newline="") as source:
        return list(csv.DictReader(source))


def metric(row, model, names, series=None, sample="2026 test"):
    result = {"model": model, "sample": sample, **{key: float(row[column]) for key, column in names.items() if row.get(column)}}
    if series:
        result["run"] = series
    return result


def matrix(row, prefix=""):
    return {kind.lower(): int(row[prefix + kind]) for kind in ("TP", "FP", "FN", "TN")}


def make_catalog(project):
    catalog = {}
    models = []
    scenarios = {}
    combined = {"Crash With only": "engineering-8", "New, no Crash With": "engineering-6", "New + Crash With": "engineering-9"}

    def config(key, family, name, columns, note=None):
        assert len(set(columns)) == len(columns), key
        entry = {"id": key, "family": family, "name": name, "fields": columns, "metrics": []}
        if note:
            entry["note"] = note
        catalog[key] = entry
        return entry

    for enabled in (False, True):
        suffix = "with" if enabled else "without"
        name = f"Final features, {suffix} crash partner"
        fields = FINAL + (["Crash With group"] if enabled else [])
        config(f"final-{suffix}", "Final model", name, fields)
        original_name = f"Original features, {suffix} crash partner"
        config(f"original-{suffix}", "Original model", original_name,
               ORIGINAL + ["Model Year", "Vehicle Age"] + (["Crash With"] if enabled else []))
        core_key = "Original + Crash With" if enabled else "Original, no Crash With"
        combined[core_key] = f"original-{suffix}"

    ap_keys = {"ap": "PR-AUC", "low": "PR-AUC 95% low", "high": "PR-AUC 95% high",
               "validation": "val PR-AUC", "roc": "ROC-AUC"}
    for row in read(project, "models/ensemble_model_results.csv"):
        partner = row["features"] == PARTNER[1]
        key = "final-with" if partner else "final-without"
        is_ensemble = row["model"].startswith("Ensemble")
        result = metric(row, "Ensemble" if is_ensemble else row["model"], ap_keys)
        catalog[key]["metrics"].append(result)
        record = {**result, "partner": partner, "matrix": matrix(row)}
        models.append(record)
        if is_ensemble:
            scenarios[key] = {"name": catalog[key]["name"] + " · Ensemble", "ap": result["ap"],
                              "matrix": record["matrix"], "published": True}

    feature_rows = defaultdict(list)
    for row in read(project, "feature_experiments/feature_set_results.csv"):
        feature_rows[row["feature set"]].append(row)
    for index, (label, name, fields) in enumerate(ENGINEERING, 1):
        entry = config(f"engineering-{index}", "Feature engineering", name, fields)
        entry["metrics"] = [metric(row, row["model"], ap_keys, "Feature experiment") for row in feature_rows.pop(label)]
    assert not feature_rows, "New feature-experiment configurations require catalog entries"

    core_keys = {"ap": "test PR-AUC (average precision)", "low": "test PR-AUC 95% low",
                 "high": "test PR-AUC 95% high", "validation": "val PR-AUC", "roc": "test ROC-AUC"}
    source_metrics = {"core": {}, "city": {}}
    for row in read(project, "injury_models/model_results.csv"):
        if row["config"] == "Any":
            continue
        entry = catalog[combined[row["config"]]]
        record = metric(row, row["model"], core_keys, "Core injury models")
        entry["metrics"].append(record)
        source_metrics["core"][(row["config"], row["model"])] = (entry["name"], record["ap"], matrix(row, "test "))

    city_map = {}
    for index, (label, name, fields) in enumerate(CITY_FEATURES, 1):
        for enabled in (False, True):
            suffix = "with" if enabled else "without"
            config_name = f"Dir + move + time + belt + {label}" + (" + Crash With" if enabled else "")
            key = f"city-{index}-{suffix}"
            city_map[config_name] = key
            config(key, "City / Driver", f"{name}, {suffix} crash partner",
                   CITY_BASE + fields + (["Crash With"] if enabled else []),
                   "Common inputs include four six-hour periods and two cyclic hour fields.")
    city_keys = {"ap": "test AP (2026)", "low": "test AP 95% low", "high": "test AP 95% high",
                 "validation": "val AP (2025)", "roc": "test ROC-AUC"}
    for row in read(project, "city_driver_experiments/model_results.csv"):
        entry = catalog[city_map[row["config"]]]
        record = metric(row, row["model"], city_keys)
        entry["metrics"].append(record)
        source_metrics["city"][(row["config"], row["model"])] = (entry["name"], record["ap"], matrix(row, "test "))

    extensions = {(row["idea"], row["features"]): row for row in read(project, "models/model_idea_comparison.csv")}
    years = {"v2024": "PR-AUC 2024", "validation": "PR-AUC 2025", "ap": "PR-AUC 2026 (test)"}
    for index, (label, name, extra) in enumerate(EXTENSIONS, 1):
        for enabled in (False, True):
            suffix = "with" if enabled else "without"
            note = "The narrative is scored by a separate text model before ranks are combined." if index == 4 else None
            entry = config(f"extension-{index}-{suffix}", "Ensemble extensions", f"{name}, {suffix} crash partner",
                           FINAL + (["Crash With group"] if enabled else []) + extra, note)
            entry["metrics"] = [metric(extensions[(label, PARTNER[enabled])], "Ensemble extension", years)]

    test_source = read(project, "models/lv2_ads_model_results.csv")
    test_classes = read(project, "models/lv2_ads_test_classification_reports.csv")
    validation_source = read(project, "models/lv2_ads_validation_comparison.csv")
    classifier = []
    for enabled in (False, True):
        suffix = "with" if enabled else "without"
        entry = config(f"classifier-{suffix}", "Report classifier", f"ADS vs. Level 2, {suffix} crash partner",
                       ORIGINAL + (["Crash With"] if enabled else []))
        label = PARTNER[enabled]
        validation = [metric(row, row["model"], {"f1": "validation macro-F1"}, sample="Validation")
                      for row in validation_source if row["feature configuration"] == label]
        row = next(row for row in test_source if row["feature configuration"] == label)
        test = metric(row, row["selected model"], {**ap_keys, "f1": "test macro-F1"}, sample="Test")
        classes = [{key: (row[key] if key == "class" else float(row[key]))
                    for key in ("class", "precision", "recall", "f1-score", "support")}
                   for row in test_classes if row["feature configuration"] == label and row["class"] in ("ADS", "Level2")]
        entry["metrics"] = validation + [test]
        classifier.append({"partner": enabled, "validation": validation, "test": test, "classes": classes})

    add_scenarios(project, "city_driver_experiments/predictions.csv", "city", source_metrics["city"], scenarios)
    add_scenarios(project, "injury_models/predictions.csv", "core", source_metrics["core"], scenarios)
    assert len(catalog) == 34 and len(models) == 8
    assert all(entry["metrics"] for entry in catalog.values())
    return list(catalog.values()), models, scenarios, classifier


def add_scenarios(project, filename, source, metrics, output):
    rows = defaultdict(list)
    for row in read(project, filename):
        key = (row["config"], row["model"])
        if row["split"] == "test" and key in metrics:
            rows[key].append((float(row["score"]), int(row["Injury"]), float(row["cutoff"])))
    assert set(rows) == set(metrics), filename
    for index, (key, result) in enumerate(metrics.items(), 1):
        name, ap, reported = result
        scores = rows[key]
        cutoff = scores[0][2]
        assert len(scores) == 850 and sum(actual for _, actual, _ in scores) == 79, key
        assert all(current == cutoff for _, _, current in scores), key
        counts = Counter(("t" if (score >= cutoff) == bool(actual) else "f") + ("p" if score >= cutoff else "n")
                         for score, actual, _ in scores)
        assert dict(counts) == reported, (key, counts, reported)
        bins = defaultdict(lambda: [0, 0])
        for score, actual, _ in scores:
            bins[score][0 if actual else 1] += 1
        output[f"{source}-{index}"] = {
            "name": f"{name} · {key[1]}", "source": source, "ap": ap, "cutoff": cutoff, "matrix": reported,
            "bins": [[score, *bins[score]] for score in sorted(bins, reverse=True)],
        }


def make_eda(project):
    groups = defaultdict(list)
    for row in read(project, "injury_rates/injury_rates.csv"):
        groups[row["condition"]].append({"name": row["value"], "rate": float(row["injury_rate"]), "n": int(row["crashes"])})
    groups["Occupancy × crash partner"] = [
        {"name": row["Crash With group"], "group": row["Occupied"], "rate": float(row["mean"]), "n": int(row["size"])}
        for row in read(project, "injury_rates/injury_by_partner_and_occupancy.csv")
    ]
    for label, file, column in [
        ("Incident year", "injury_rate_by_incident_year.csv", "incident_year"),
        ("Vehicle model year", "injury_rate_by_model_year.csv", "model_year_group"),
        ("Operator over time", "injury_rate_waymo_vs_all_by_year.csv", "incident_year"),
    ]:
        groups[label] = [
            {"name": row[column], "rate": float(row["injury_rate_pct"]) / 100,
             "lo": float(row["ci95_low_pct"]) / 100, "hi": float(row["ci95_high_pct"]) / 100,
             "n": int(row["known_injury"]), "note": row.get("note", ""), "group": row.get("group", "")}
            for row in read(project, f"time_trends/{file}") if row["injury_rate_pct"] and row[column] != "All"
        ]
    for label, file in [("Monthly crash counts", "monthly_crash_counts.csv"), ("Monthly report counts", "monthly_report_counts.csv")]:
        groups[label] = [
            {"name": row["month"], "ads": int(row["ADS"]), "level2": int(row["Level 2 ADAS"]),
             "partial": row["possibly_incomplete"] == "True"}
            for row in read(project, f"time_trends/{file}")
        ]
    return dict(groups)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project", type=Path, help="Frozen team repository checkout")
    parser.add_argument("--output", type=Path, default=Path(__file__).resolve().parents[1] / "data" / "results.json")
    args = parser.parse_args()
    catalog, models, scenarios, classifier = make_catalog(args.project)
    payload = {
        "catalog": catalog, "models": models, "thresholds": scenarios, "classifier": classifier,
        "eda": make_eda(args.project), "test": {"n": 850, "positives": 79},
        "attribution": "https://github.com/Justin0136/CS506-Project",
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(payload, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print(f"Exported {len(catalog)} feature configurations, {len(models)} final model results, "
          f"and {sum('bins' in scenario for scenario in scenarios.values())} threshold curves.")


if __name__ == "__main__":
    main()
