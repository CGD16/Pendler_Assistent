#!/usr/bin/env python3
"""Hängt eine Versionsnummer an die Dateien der Webseite (app.js?v=...), damit Browser nie alte und neue Dateien mischen.
Vor jedem Commit mit Änderungen in docs/ ausführen. autos_build.py, web_build.sh und proxy_deploy.sh erledigen das selbst."""
import hashlib, re
from pathlib import Path

DOCS = Path(__file__).resolve().parent.parent / 'docs'
NAMEN = ['style.css', 'app.js', 'config.js', 'co2.js', 'oeffis.js', 'worker.js', 'nodes.js', 'autos.json']
VERWEIS = re.compile(r'(["\'](?:\./)?(?:' + '|'.join(map(re.escape, NAMEN)) + r'))(?:\?v=\w+)?(?=["\'])')
texte = {n: VERWEIS.sub(r'\1', (DOCS / n).read_text(encoding='utf-8')) for n in ['index.html', *NAMEN]}
version = hashlib.sha256(''.join(texte.values()).encode()).hexdigest()[:8]
for name, text in texte.items():
    neu = text if name in ('nodes.js', 'autos.json') else VERWEIS.sub(rf'\1?v={version}', text)
    if neu != (DOCS / name).read_text(encoding='utf-8'): (DOCS / name).write_text(neu, encoding='utf-8')
print(f'✅ Webseite Version {version}')
