"""Read-only bounded Git/import impact evidence; no graph completeness claim."""
import hashlib
import json
import subprocess
from pathlib import Path

root = Path(__file__).resolve().parents[3]
def git(*args):
    result = subprocess.run(['git', '-C', str(root), *args], capture_output=True, text=True)
    if result.returncode not in (0, 1):
        raise RuntimeError(result.stderr)
    return result.stdout
source = 'src/lib/brokers/kraken/readonly-connector.ts'
print(json.dumps({
    'head': git('rev-parse', 'HEAD').strip(),
    'source_sha256': hashlib.sha256((root / source).read_bytes()).hexdigest(),
    'upstream': {'normalizeOrder': ['syncOrders'], 'normalizeTrade': ['syncHistory'],
                 'assertTimestamp': ['syncOrders', 'syncHistory', 'syncPositions']},
    'tracked_references': git('grep', '-n', '-E', 'readonly-connector|KrakenReadonlyConnector', '--', 'src'),
    'calls': git('grep', '-n', '-E', 'normalizeOrder|normalizeTrade|assertTimestamp', '--', source),
    'risk': 'Financial read validation: bounded static surface; dynamic/external callers UNKNOWN. No execution API added.',
    'index': 'Historical private index unavailable; substitute requires explicit T1 validation.',
}, indent=2))
