"""Classify each frozen case without changing its SKIPPED execution status.

This is a requirements inventory, not an automatic assertion-equivalence claim.
Rules are explicit and reviewable; ambiguous legacy assertions remain unresolved.
"""
import collections
import hashlib
import json
from pathlib import Path
import re

QA = Path(__file__).resolve().parent
ROOT = Path('/Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012')
OUT = QA / 'authenticated-c6d1764'
SOURCE = ROOT / 'audits/midas-t1-20261012/authenticated-final/public-e2e.json'
SHA = 'c6d17641ab3a8680028c93d9e83613cfe9a3ca65'
data = json.loads(SOURCE.read_text())
rows = []
# Explicitly incompatible assertions identified against middleware + NIYAMA guard.
niyama_lines = {
    'bloc-v7.spec.ts': [17, 46, 60, 76, 111],
    'bloc1.spec.ts': [38],
    'bloc2.spec.ts': [13],
    'bloc3.spec.ts': [32, 45, 59, 75, 95],
    'checkout-redirect.spec.ts': [13, 37, 59, 77],
    'legal-complete.spec.ts': [59],
    'phase14.spec.ts': [96, 111, 116, 121, 137, 143, 150, 158, 169],
    'sim21.spec.ts': [306, 369, 379],
    'verify-buttons.spec.ts': [54, 71],
}
ambiguous_lines = {
    'audit-buttons.spec.ts': [28], 'audit-live.spec.ts': [11, 33, 75, 165],
    'bugfixes.spec.ts': [13, 46, 62], 'full-audit.spec.ts': [8, 139, 166],
    'bloc1.spec.ts': [50, 87],
    'phase14.spec.ts': [14, 19, 55, 60],
    'tutorial-guide.spec.ts': [11, 19, 25, 33, 39],
    'bloc2.spec.ts': [48], 'bloc4.spec.ts': [25, 56, 145],
    'sim21.spec.ts': [46, 187, 196, 217, 318],
}
blocked_public = ['/ecosystem', '/how-it-works', '/partenariat', '/financer']


def visit(suite, ancestors=()):
    for child in suite.get('suites', []):
        visit(child, (*ancestors, child['title']))
    for spec in suite.get('specs', []):
        for test in spec['tests']:
            if test['expectedStatus'] != 'skipped':
                continue
            file, line, title = spec['file'], spec['line'], spec['title']
            category = 'APPLICABLE_REQUIREMENT'
            reason = 'Exigence publique/auth/UX toujours pertinente; ancien corps ignoré, équivalence complète non présumée.'
            evidence = 'NON_EXECUTE_AS_WRITTEN; voir matrice des nouveaux parcours pour couverture partielle'
            if line in niyama_lines.get(file, []):
                category = 'INAPPLICABLE_ASSERTION_NIYAMA'
                reason = 'Attend une offre/connexion/page ou un statut incompatible avec les restrictions actuelles. Tester son refus, sans retirer NIYAMA.'
                evidence = 'src/middleware.ts; scripts/check-niyama-decisions.mjs; suite publique active de refus'
            elif (file == 'audit-100.spec.ts' and line == 149) or (file == 'verify-auth.spec.ts' and line == 21):
                category = 'PROVIDER_NON_EXECUTE'
                reason = 'Bougies fournisseur réelles ou OAuth Google réel non validés par le backend GoTrue local.'
                evidence = 'NON_EXECUTE_PROVIDER; aucun accès externe déclenché'
            elif file.startswith('particles') or file == 'perf.spec.ts' and line == 44 or line in ambiguous_lines.get(file, []) or (
                (file == 'sim21.spec.ts' and line == 24 or file == 'audit-100.spec.ts' and line == 48)
                and any(route in title for route in blocked_public)):
                category = 'LEGACY_ASSERTION_A_RECONCILIER'
                reason = 'Sélecteurs/comptages/agrégats anciens: pas de preuve que toutes les assertions représentent le contrat actuel.'
            if category == 'APPLICABLE_REQUIREMENT' and re.search(r'signout|logout|session', title, re.I):
                evidence = 'tests/authenticated/browser-acceptance.mjs: logout UI réel, API401, refresh400; corps historique toujours SKIPPED'
            rows.append({'file': file, 'line': line, 'title': title, 'suite': list(ancestors),
                         'project': test['projectName'], 'historicalResult': 'SKIPPED',
                         'candidateSha': SHA, 'applicability': category, 'reason': reason,
                         'replacementEvidenceScope': evidence, 'originalTestResult': 'SKIPPED'})


visit(data)
assert len(rows) == 492
summary = {'sha': SHA, 'source': str(SOURCE.relative_to(ROOT)),
           'sourceSha256': hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
           'historicalSkipped': len(rows), 'byApplicability': dict(collections.Counter(row['applicability'] for row in rows)),
           'byFile': dict(collections.Counter(row['file'] for row in rows)),
           'note': '492 instances = 246 cas x 2 projets. Aucun SKIP converti en PASS. Applicabilité ne signifie pas exécution.'}
OUT.mkdir(exist_ok=True)
(OUT / 'historical-skips.json').write_text(json.dumps({'summary': summary, 'cases': rows}, ensure_ascii=False, indent=2) + '\n')
print(json.dumps(summary, ensure_ascii=False, indent=2))
