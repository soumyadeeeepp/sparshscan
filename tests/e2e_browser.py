"""End-to-end test in a real browser (headless Chromium + Playwright).

The camera is replaced by a canvas that shows SYNTHETIC faces rendered from
MediaPipe's canonical face mesh (tests/assets/*.png, made by
tests/synthetic/render_face.py). No real person's face is used.

The real app, the real MediaPipe model and the real scan protocol run; the
test only swaps the picture when the app asks for the next step.

    pip install playwright && python -m playwright install chromium
    python tests/e2e_browser.py            # add --shots to save screenshots
"""
import functools
import http.server
import json
import os
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8765
SHOTS = '--shots' in sys.argv
SHOT_DIR = os.path.join(ROOT, 'docs', 'screenshots')

INIT = r"""
(() => {
  localStorage.setItem('sparshscan.settings.v1', JSON.stringify({ voice: false, lang: 'en', saveScans: true }));
  const imgs = {};
  window.__faceMap = { baseline: 'open.png', gentle: 'gentle.png', tight: 'tight.png', brows: 'brows.png', smile: 'smile.png' };
  let current = 'open.png';
  const load = (n) => imgs[n] || (imgs[n] = Object.assign(new Image(), { src: 'tests/assets/' + n }));
  Object.values(window.__faceMap).forEach(load);
  const canvas = document.createElement('canvas'); // offscreen 'camera'
  canvas.width = 640; canvas.height = 480;
  const ctx = canvas.getContext('2d');
  setInterval(() => {
    const im = load(current);
    if (im.complete && im.naturalWidth) ctx.drawImage(im, 0, 0, 640, 480);
  }, 33);
  navigator.mediaDevices.getUserMedia = async () => canvas.captureStream(30);
  window.__setFaces = (m) => { window.__faceMap = { ...window.__faceMap, ...m }; Object.values(window.__faceMap).forEach(load); current = window.__faceMap.baseline; };
  document.addEventListener('DOMContentLoaded', () => {
    new MutationObserver(() => {
      const el = document.getElementById('instruction');
      if (el && el.dataset.step && window.__faceMap[el.dataset.step]) current = window.__faceMap[el.dataset.step];
    }).observe(document.body, { subtree: true, attributes: true, childList: true, characterData: true });
  });
})();
"""


def serve():
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a, **k):
            pass

    handler = functools.partial(Quiet, directory=ROOT)
    httpd = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def shot(page, name):
    if SHOTS:
        os.makedirs(SHOT_DIR, exist_ok=True)
        page.screenshot(path=os.path.join(SHOT_DIR, f'{name}.png'), full_page=True)


def answer_all(page, answers):
    """answers: dict question-id -> option value; unanswered -> 'no'."""
    for _ in range(20):
        if page.locator('#result').is_visible():
            return
        btns = page.locator('#questions [data-action="answer"]')
        btns.first.wait_for(state='visible', timeout=10000)
        qid = btns.first.get_attribute('data-q')
        val = answers.get(qid, 'no')
        page.click(f'#questions [data-action="answer"][data-q="{qid}"][data-v="{val}"]')
        page.wait_for_timeout(60)
    raise AssertionError('questionnaire did not finish')


def start_screening(page, code):
    page.click('#home [data-action="start"]')
    page.fill('#c-code', code)
    page.fill('#c-age', '34')
    page.check('#c-consent')
    page.click('[data-action="consent-continue"]')
    page.wait_for_selector('#btn-scan:not([disabled])', timeout=90000)


def run_scan(page, faces):
    page.evaluate('m => window.__setFaces(m)', faces)
    page.wait_for_timeout(1500)
    page.click('#btn-scan')
    page.wait_for_selector('#questions:not([hidden])', timeout=180000)


def findings(page):
    return [li.inner_text() for li in page.locator('#result .findings li').all()]


def main():
    httpd = serve()
    errors = []
    results = {}
    with sync_playwright() as p:
        browser = p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])
        ctx = browser.new_context(viewport={'width': 430, 'height': 900}, device_scale_factor=1)
        ctx.add_init_script(INIT)
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
        page.on('console', lambda m: errors.append(f'console.{m.type}: {m.text}') if m.type == 'error' else None)
        page.on('dialog', lambda d: d.accept())
        page.goto(f'http://127.0.0.1:{PORT}/index.html')
        page.wait_for_selector('#home h1')
        shot(page, '01-home')

        # consent is required
        page.click('#home [data-action="start"]')
        page.click('[data-action="consent-continue"]')
        assert page.locator('#c-error').is_visible(), 'consent error not shown'
        page.click('#consent [data-action="home"]')

        scenarios = [
            ('healthy', {}, {}, []),
            ('lagophthalmos', {'gentle': 'lago_gentle.png', 'tight': 'lago_tight.png'}, {}, ['Eye not closing fully']),
            ('palsy', {'brows': 'palsy_brows.png', 'smile': 'palsy_smile.png'}, {}, ['Weaker facial movement on one side (left side)']),
            ('madarosis', {'baseline': 'madarosis_open.png'}, {'eyebrowLoss': 'yes'}, ['Outer eyebrows thinning or falling out']),
            # thin-looking eyebrows on camera alone must not raise a flag (MEEI: healthy faces read as thin too)
            ('thinbrows', {'baseline': 'madarosis_open.png'}, {}, []),
        ]
        for i, (name, faces, answers, expect) in enumerate(scenarios):
            start_screening(page, f'T{i + 1:02d}')
            if i == 0:
                page.wait_for_timeout(1200)
                shot(page, '02-scan')
            run_scan(page, {'baseline': 'open.png', 'gentle': 'gentle.png', 'tight': 'tight.png', 'brows': 'brows.png', 'smile': 'smile.png', **faces})
            answer_all(page, answers)
            page.wait_for_selector('#result .level')
            level = page.locator('#result .level').get_attribute('class').split()[-1]
            f = findings(page)
            results[name] = {'level': level, 'findings': f}
            feats = page.evaluate("() => { const r = JSON.parse(localStorage.getItem('sparshscan.records.v1')); return r[r.length - 1].features; }")
            results[name]['features'] = {k: feats.get(k) for k in ('scleraWorst', 'closeGentleWorst', 'blinkScoreMin', 'smileAsym', 'browAsym', 'browOIMin')}
            for e in expect:
                assert any(e in x for x in f), f'{name}: expected finding "{e}", got {f}; features {results[name]["features"]}'
            if name in ('lagophthalmos', 'palsy', 'madarosis'):
                assert level == 'medium', f'{name}: expected medium, got {level}'
            if name == 'thinbrows':
                assert level == 'low', f'thin brows on camera alone got {level}: {f}'
            if name == 'healthy':
                assert level == 'low', f'healthy got {level}: {f}'
                page.click('#result details summary')
                shot(page, '03-result-healthy')
                page.check('#label-card input[name="lab-status"][value="healthy"]')
                page.check('#label-card input[name="lab-source"][value="health_worker"]')
                page.click('#label-card [data-action="save-label"]')
                page.wait_for_selector('#toast:not([hidden])')
                results['toast'] = page.inner_text('#toast')
            if name == 'lagophthalmos':
                assert 'right side' in ' '.join(f), f'side wrong: {f}'
                assert page.locator('#result > .note.danger, #result .level ~ .note.danger').count() >= 1 and 'eye' in page.inner_text('#result').lower(), 'urgent eye warning missing'
                assert page.locator('#result .next-step .note.danger').count() == 1, 'eye check in next step missing'
                nxt = page.inner_text('#result .next-step')
                assert 'within 3 days' in nxt and 'Owner: health worker' in nxt, f'next step: {nxt}'
                shot(page, '04-result-lagophthalmos')
            page.click('#result [data-action="home"]')

        # photo mode (used inside Claude artifacts and when the camera cannot open)
        start_screening(page, 'PH1')
        page.click('[data-action="photo-mode"]')
        photos = {'baseline': 'open.png', 'gentle': 'lago_gentle.png', 'tight': 'lago_tight.png', 'brows': 'palsy_brows.png', 'smile': 'palsy_smile.png'}
        for k, (step, img) in enumerate(photos.items()):
            page.wait_for_selector(f'#scan .instruction[data-step="{step}"]', timeout=30000)
            page.set_input_files('#photo-input', os.path.join(ROOT, 'tests', 'assets', img))
            if k == 0:
                page.wait_for_selector('#photo-msg.good', timeout=60000)
                shot(page, '07-photo-mode')
        page.wait_for_selector('#questions:not([hidden])', timeout=60000)
        answer_all(page, {})
        f = findings(page)
        results['photo_mode'] = {'level': page.locator('#result .level').get_attribute('class').split()[-1], 'findings': f}
        assert any('Eye not closing fully' in x and '(right side)' in x for x in f), f'photo mode lagophthalmos: {f}'
        assert any('Weaker facial movement on one side (left side)' in x for x in f), f'photo mode palsy: {f}'
        page.click('#result [data-action="home"]')

        # questions-only screening with a WHO cardinal sign
        page.click('#home [data-action="start"]')
        page.check('#c-consent')
        page.click('[data-action="consent-continue"]')
        page.click('#btn-skip')
        answer_all(page, {'patch': 'yes', 'patchSensation': 'none'})
        lvl = page.locator('#result .level').get_attribute('class').split()[-1]
        assert lvl == 'high', f'cardinal sign should be high, got {lvl}'
        results['cardinal'] = {'level': lvl, 'findings': findings(page)}
        page.click('#result [data-action="home"]')

        # history + learning with injected confirmed scans (numbers only)
        page.click('#nav [data-view="history"]')
        assert page.locator('#history .rec').count() == 7, 'expected 7 saved scans'
        page.evaluate("""() => {
          const recs = JSON.parse(localStorage.getItem('sparshscan.records.v1'));
          let s = 7; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
          for (let i = 0; i < 16; i++) recs.push({ id: 'h' + i, createdAt: '2026-12-07T09:00:00Z', faceScanned: true,
            features: { scleraWorst: 0.02 * rnd(), closeGentleWorst: 0.15 + 0.1 * rnd(), smileAsym: 0.15 * rnd(), browOIMin: 0.6 + 0.3 * rnd(), browRefOk: true },
            answers: { patch: 'no' }, result: { level: 'low' }, label: { status: 'healthy', signs: {} } });
          for (let i = 0; i < 8; i++) recs.push({ id: 'p' + i, createdAt: '2026-12-07T09:00:00Z', faceScanned: true,
            features: { scleraWorst: 0.2 + 0.2 * rnd(), closeGentleWorst: 0.2, smileAsym: 0.2, browOIMin: 0.3, browRefOk: true },
            answers: { patch: 'yes', patchSensation: i % 2 ? 'reduced' : 'normal', numbness: 'yes' }, result: { level: 'medium' },
            label: { status: 'leprosy', signs: { lagophthalmos: true } } });
          localStorage.setItem('sparshscan.records.v1', JSON.stringify(recs));
        }""")
        page.reload()
        page.wait_for_selector('#home h1')
        page.click('#nav [data-view="history"]')
        txt = page.inner_text('#history')
        assert 'The learned model is active.' in txt, 'model should be active'
        assert 'Sensitivity' in txt and 'Specificity' in txt, 'accuracy missing'
        results['history_eval'] = [l for l in txt.splitlines() if 'Sensitivity' in l or 'Specificity' in l]
        page.click('#history details summary')
        shot(page, '05-history')

        # label an existing scan through the modal
        page.locator('#history [data-action="hist-label"]').nth(1).click()
        page.check('#modal input[name="lab-status"][value="leprosy"]')
        page.select_option('#modal select[name="sign-lagophthalmos"]', 'yes')
        page.click('#modal [data-action="save-label"]')
        page.wait_for_selector('#modal', state='hidden')

        # exports
        with page.expect_download() as d:
            page.click('[data-action="export-csv"]')
        csv = open(d.value.path(), encoding='utf-8').read()
        assert csv.startswith('id,createdAt,code') and csv.count('\n') >= 30 and ',photo,' in csv, 'csv export'
        with page.expect_download() as d:
            page.click('[data-action="export-model"]')
        mdl = json.load(open(d.value.path(), encoding='utf-8'))
        assert mdl['format'] == 'sparshscan-model' and mdl['trainedOn']['labelled'] >= 25
        assert 'records' not in mdl, 'model must not contain patient records'
        results['model_trainedOn'] = mdl['trainedOn']

        # ---- prototype views ----
        # Demo patients: the real pipeline on synthetic faces, with the decision panel
        page.click('#nav [data-view="demo"]')
        expected = {'kavita': 'low', 'ramesh': 'high', 'salma': 'medium', 'bhola': 'high'}
        demo = {}
        for pid, lvl in expected.items():
            page.click(f'#demo [data-action="demo-pick"][data-id="{pid}"]')
            page.click('#demo [data-action="demo-run"]')
            page.wait_for_selector('#demo-behind .level', timeout=120000)
            cls = page.get_attribute('#demo-behind .level', 'class')
            assert lvl in cls.split(), f'demo {pid}: expected {lvl}, got {cls}'
            status = page.inner_text('#demo-status')
            demo[pid] = {'level': lvl, 'live': 'live' in status.lower()}
            if pid == 'ramesh':
                page.click('#demo-behind details summary')
                shot(page, '11-demo-behind-the-scan')
        assert 'Owner: health worker' in page.inner_text('#demo-behind'), 'referral owner missing'
        results['demo'] = demo

        # Failure Lab: every live check must pass
        page.click('#nav [data-view="lab"]')
        page.wait_for_function("() => /checks pass/.test(document.querySelector('#lab-summary')?.textContent || '')", timeout=30000)
        summary = page.inner_text('#lab-summary')
        fails = [c.inner_text().split('\n')[0] for c in page.locator('#lab .lab-card.bad').all()]
        assert summary.startswith('13 of 13'), f'failure lab: {summary} {fails}'
        results['failure_lab'] = summary
        page.set_viewport_size({'width': 1100, 'height': 900})
        shot(page, '12-failure-lab')
        page.set_viewport_size({'width': 430, 'height': 900})

        # Learning Lab: simulated data, real learning code
        page.click('#nav [data-view="learn"]')
        assert 'not active yet' in page.inner_text('#learn')
        for kind in ['healthy', 'patients', 'unconfirmed', 'healthy', 'patients']:
            page.click(f'#learn [data-action="ll-add"][data-kind="{kind}"]')
        txt = page.inner_text('#learn')
        assert 'The learned model is active.' in txt and '5 unconfirmed (ignored)' in txt, 'learning lab'
        assert page.locator('#learn svg.chart polyline').count() == 2, 'learning chart'
        results['learning_lab'] = [l for l in txt.splitlines() if 'confirmed scans' in l or 'Sensitivity' in l or 'Specificity' in l]
        shot(page, '13-learning-lab')

        # Follow-ups: real Medium/High screenings with owner and deadline
        page.click('#nav [data-view="follow"]')
        txt = page.inner_text('#follow')
        assert 'open' in txt and 'Due' in txt, 'follow-ups missing'
        before = page.locator('#follow [data-action="fu-visited"]').count()
        page.locator('#follow [data-action="fu-visited"]').first.click()
        assert page.locator('#follow [data-action="fu-visited"]').count() == before - 1, 'mark visited'
        results['follow_ups'] = page.inner_text('#follow .lab-summary')
        shot(page, '14-follow-ups')

        # About
        page.click('#nav [data-view="about"]')
        txt = page.inner_text('#about')
        assert 'Privacy & consent' in txt and 'Limitations' in txt, 'about page'

        # Hindi
        page.click('#hdr-lang')
        page.click('#nav [data-view="home"]')
        assert 'जाँच शुरू करें' in page.inner_text('#home'), 'Hindi home missing'
        shot(page, '06-home-hindi')
        browser.close()
    httpd.shutdown()

    print(json.dumps(results, indent=1, ensure_ascii=False))
    bad = [e for e in errors if 'favicon' not in e and 'INFO:' not in e]
    if bad:
        print('\nBROWSER ERRORS:\n' + '\n'.join(bad))
        sys.exit(1)
    print('\nE2E OK')


if __name__ == '__main__':
    main()
