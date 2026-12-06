"""One read-only CoinMarketCal usage request; allowlisted diagnosis, no raw response."""
import datetime
import json
import os
from pathlib import Path
import re
import ssl
import time
import urllib.error
import urllib.request

is_ovh = Path("/opt/purama/apps/midas/runtime/.env").is_file()
path = Path("/opt/purama/apps/midas/runtime/.env") if is_ovh else Path.home() / ".env.purama.master"
rows = []
for line in path.read_text().splitlines():
    stripped = line.strip()
    if stripped.startswith("export "):
        stripped = stripped[7:]
    name, separator, value = stripped.partition("=")
    if separator and name.strip() == "COINMARKETCAL_API_KEY":
        rows.append(value.strip())
result = {
    "checked_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    "origin": "OVH" if is_ovh else "MAC",
    "credential_source": "existing_production_vault" if is_ovh else "existing_master_vault",
    "variable": "COINMARKETCAL_API_KEY", "matches": len(rows),
    "method": "GET", "endpoint": "https://api.coinmarketcal.com/v2/usage",
    "writes": 0, "orders": 0, "credential_displayed": False,
}
if len(rows) != 1:
    result["status"] = "MISSING_OR_DUPLICATE_CONFIGURATION"
else:
    value = rows[0]
    quoted = len(value) >= 2 and value[0] in "\"'" and value[-1] == value[0]
    if quoted:
        value = value[1:-1]
    result.update({
        "value_nonempty": bool(value), "dotenv_quotes_removed": quoted,
        "leading_trailing_whitespace": value != value.strip(),
        "documented_v2_prefix": value.startswith("cmc_live_"),
        "linebreak_in_header": "\r" in value or "\n" in value,
    })
    if not value or value != value.strip() or "\r" in value or "\n" in value:
        result["status"] = "INVALID_LOCAL_HEADER_FORMAT"
    else:
        started = time.monotonic()
        # Reject redirects before forwarding any credential to another endpoint.
        class NoRedirect(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, req, fp, code, msg, headers, newurl):
                return None
        opener = urllib.request.build_opener(
            NoRedirect(), urllib.request.HTTPSHandler(context=ssl.create_default_context()))
        request = urllib.request.Request(result["endpoint"], headers={
            "x-api-key": value, "Accept": "application/json", "User-Agent": "MIDAS-ReadOnly-Diagnostic/1.0"})
        try:
            response = opener.open(request, timeout=15)
        except urllib.error.HTTPError as error:
            response = error
        except Exception as error:
            result["status"] = "TRANSPORT_ERROR"
            result["exception_type"] = type(error).__name__
            response = None
        if response is not None:
            with response:
                body = response.read(16385)
                result.update({
                    "http_status": response.code, "tls_verified": True,
                    "response_json": "json" in response.headers.get("Content-Type", "").lower(),
                    "response_truncated": len(body) > 16384,
                    "cloudflare_challenge": response.headers.get("cf-mitigated") == "challenge",
                    "amzn_error_type": response.headers.get("x-amzn-ErrorType", "").split(":")[0]
                        if re.fullmatch(r"[A-Za-z:]{0,100}", response.headers.get("x-amzn-ErrorType", ""))
                        else "REDACTED",
                })
                known = {
                    "Forbidden", "Missing Authentication Token", "Unauthorized", "Invalid API key",
                    "Invalid API Key", "Missing API key", "API key is required", "Invalid api key",
                    "Unknown API key", "API key not found", "Invalid or missing API key",
                    "Missing or invalid API key", "Invalid x-api-key", "API key is invalid",
                }
                try:
                    payload = json.loads(body)
                    result["response_shape"] = "object" if isinstance(payload, dict) else "other_json"
                    if isinstance(payload, dict):
                        messages = [payload.get(k) for k in ("error", "message")]
                        result["provider_message"] = next((m for m in messages if isinstance(m, str) and m in known), "UNCLASSIFIED_REDACTED")
                        result["v2_error_field"] = isinstance(payload.get("error"), str)
                except (ValueError, UnicodeError):
                    result["response_shape"] = "non_json"
                result["status"] = "PASS_AUTHENTICATED_READ" if response.code == 200 else "PROVIDER_REFUSAL"
        result["elapsed_ms"] = round((time.monotonic() - started) * 1000)
print(json.dumps(result, indent=2))
