"""Shared helpers for the data pipeline: paths and config loading."""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONFIG_PATH = ROOT / "config.json"
RAW_DIR = ROOT / "data" / "raw"
PROCESSED_DIR = ROOT / "data" / "processed"
WEB_DATA_DIR = ROOT / "web" / "public" / "data"


def load_config() -> dict:
    with open(CONFIG_PATH, encoding="utf-8") as f:
        return json.load(f)


def bbox_tuple(cfg: dict) -> tuple[float, float, float, float]:
    """Return (west, south, east, north), the order osmnx 2.x expects."""
    b = cfg["bbox"]
    return (b["west"], b["south"], b["east"], b["north"])


def ensure_dirs() -> None:
    for d in (RAW_DIR, RAW_DIR / "osm", RAW_DIR / "gee", PROCESSED_DIR, WEB_DATA_DIR):
        d.mkdir(parents=True, exist_ok=True)
