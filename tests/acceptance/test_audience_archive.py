"""Keep the user's original audience catalog while allowing new options.

The fixture was read from the dist/ directory in 看台竞技场-最终版.zip.
A build must never regenerate this fixture from the candidate it is testing.
"""
import ast
import hashlib
import json
from pathlib import Path
import re

DIST = Path(__file__).resolve().parents[2] / 'dist'
REFERENCE = Path(__file__).with_name('audience-original.json')


def read_catalog(dist):
    def text(name):
        return (dist / name).read_text(encoding='utf-8')

    def digest(path):
        return hashlib.sha256(path.read_bytes()).hexdigest()

    html = text('index.html')
    app = text('app.js')
    # Read only literal strings. No code from the supplied archive is run.
    phrase_list = re.search(r'const\s+phrases\s*=\s*(\[.*?\])\s*;', app, re.S)
    phrases = ast.literal_eval(phrase_list[1])
    assert all(isinstance(s, str) for s in phrases)
    audio = {}
    for key, label, name in re.findall(
        r"\[\s*'([^']+)'\s*,\s*\{\s*(?:label\s*:\s*'([^']*)'\s*,\s*)?"
        r"file\s*:\s*'([\w.-]+\.mp3)'\s*\}\s*\]", app
    ):
        assert key not in audio, key
        audio[key] = dict(label=label or key, file=name,
                          sha256=digest(dist / 'assets/voices' / name))
    controls = {}
    for key in ('gender', 'hair', 'hat', 'outfit', 'glasses', 'paint', 'tone', 'clipSlot'):
        section = re.search(r'<select\b[^>]*\bid="' + key + r'"[^>]*>(.*?)</select>', html, re.S)
        assert section, key
        controls[key] = [v or label for v, label in re.findall(
            r'<option\b(?:[^>]*?\bvalue="([^"]*)")?[^>]*>([^<]+)</option>', section[1])]
    controls['style'] = re.findall(r'data-style="([^"]+)"', html)
    props = re.findall(r"\[\s*'([a-z]+)'\s*,\s*'([^']+)'\s*,", text('throwables.mjs'))
    return {
        'phrases': phrases,
        'audio': audio,
        'controls': controls,
        'throwables': dict(props),
        'highlights': re.findall(r'"bvid"\s*:\s*"(BV[A-Za-z0-9]{10})"', text('venue-highlights.js')),
        'crests': {p.name: digest(p) for p in sorted((dist / 'assets/crests').glob('*.png'))},
    }


def catalogs():
    return json.loads(REFERENCE.read_text(encoding='utf-8')), read_catalog(DIST)


def test_original_phrases_keep_their_exact_recordings():
    original, current = catalogs()
    assert len(original['phrases']) == 77 and len(original['audio']) == 22
    assert not set(original['phrases']).difference(current['phrases'])
    for key, clip in original['audio'].items():
        assert key in current['phrases'], key
        assert current['audio'].get(key) == clip, key


def test_original_wardrobe_props_and_saved_slots_are_present():
    original, current = catalogs()
    assert sum(map(len, original['controls'].values())) == 33 + 2
    assert len(original['throwables']) == 12
    for key, choices in original['controls'].items():
        assert not set(choices).difference(current['controls'][key]), key
    for key, name in original['throwables'].items():
        assert current['throwables'].get(key) == name, key


def test_original_highlights_and_uniform_badges_are_present():
    original, current = catalogs()
    assert len(set(original['highlights'])) == 18
    assert not set(original['highlights']).difference(current['highlights'])
    assert len(original['crests']) == 105
    for name, sha256 in original['crests'].items():
        assert current['crests'].get(name) == sha256, name
