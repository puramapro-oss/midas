#!/usr/bin/env python3
"""Bounded, credential-free qualification of the BEA's linked public JSON feed."""
import datetime
import hashlib
import json
import pathlib
import ssl
import time
import urllib.request

URL = "https://apps.bea.gov/API/signup/release_dates.json"
DIRECTORY = pathlib.Path(__file__).resolve().parent
LIMIT = 256 * 1024


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, new_url):
        raise RuntimeError("UNEXPECTED_REDIRECT")


opener = urllib.request.build_opener(
    NoRedirect(), urllib.request.HTTPSHandler(context=ssl.create_default_context())
)
request = urllib.request.Request(
    URL,
    headers={
        "User-Agent": "MIDAS-calendar-qualification/1.0",
        "Accept": "application/json",
    },
)
started = time.monotonic()
with opener.open(request, timeout=20) as response:
    body = response.read(LIMIT + 1)
    if len(body) > LIMIT:
        raise RuntimeError("RESPONSE_TOO_LARGE")
    if response.status != 200 or response.headers.get_content_type() != "application/json":
        raise RuntimeError("UNEXPECTED_RESPONSE")
    rows = json.loads(body)
    if not isinstance(rows, dict) or not rows:
        raise RuntimeError("INVALID_ROOT")
    parsed = []
    for title, item in rows.items():
        if title == "file_last_updated" and isinstance(item, str):
            continue
        if not isinstance(title, str) or not isinstance(item, dict):
            raise RuntimeError("INVALID_RELEASE")
        dates = item.get("release_dates")
        if not isinstance(dates, list):
            raise RuntimeError("INVALID_DATES")
        for date in dates:
            if not isinstance(date, str):
                raise RuntimeError("INVALID_TIMESTAMP")
            moment = datetime.datetime.fromisoformat(date)
            if moment.tzinfo is None:
                raise RuntimeError("NAIVE_TIMESTAMP")
            parsed.append((title, date, moment))
    now = datetime.datetime.now(datetime.timezone.utc)
    unique = sorted(set((title, date) for title, date, _ in parsed))
    upcoming = sorted(
        [
            {"title": title, "release_at": date}
            for title, date in unique
            if datetime.datetime.fromisoformat(date) >= now
        ],
        key=lambda entry: (entry["release_at"], entry["title"]),
    )
    metadata = {
        "observed_at": now.isoformat(),
        "request_url": URL,
        "method": "GET",
        "authentication": "none",
        "tls_verification": True,
        "redirects_allowed": False,
        "http_status": response.status,
        "content_type": response.headers.get("Content-Type"),
        "last_modified": response.headers.get("Last-Modified"),
        "date": response.headers.get("Date"),
        "cache_control": response.headers.get("Cache-Control"),
        "etag": response.headers.get("ETag"),
        "latency_ms": round((time.monotonic() - started) * 1000),
        "payload_bytes": len(body),
        "payload_sha256": hashlib.sha256(body).hexdigest(),
        "series_count": len(rows) - int("file_last_updated" in rows),
        "file_last_updated_opaque": rows.get("file_last_updated"),
        "event_count": len(parsed),
        "unique_event_count": len(unique),
        "duplicate_count": len(parsed) - len(unique),
        "upcoming_count": len(upcoming),
        "range_start": min(moment for _, _, moment in parsed).isoformat(),
        "range_end": max(moment for _, _, moment in parsed).isoformat(),
        "first_upcoming": upcoming[:6],
        "coverage": "BEA US releases only; not a complete global or crypto calendar",
        "license_url": "https://www.bea.gov/help/faq/147",
        "discovery_url": "https://www.bea.gov/news/schedule/icalendar",
    }
    (DIRECTORY / "bea-release-dates.public.json").write_bytes(body)
    (DIRECTORY / "bea-http-evidence.json").write_text(
        json.dumps(metadata, indent=2, ensure_ascii=False) + "\n"
    )
    print(json.dumps(metadata, indent=2, ensure_ascii=False))
