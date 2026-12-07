"""Re-create the synthetic test faces in tests/assets/ (used by tests/e2e_browser.py).

    pip install numpy pillow
    python tests/synthetic/make_assets.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from render_face import render  # noqa: E402

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'assets')
os.makedirs(OUT, exist_ok=True)
FACES = {
    'open.png': {},
    'gentle.png': {'eyes': ('closed', 'closed')},
    'tight.png': {'eyes': ('closed', 'closed')},
    'brows.png': {'brows': 1.0},
    'smile.png': {'smile': 1.0},
    # right eye does not close fully: about 60% of the opening stays visible on
    # gentle closure, in the range of real cases in the MEEI set (the face model
    # reads thinner painted gaps as closed)
    'lago_gentle.png': {'eyes': (0.4, 'closed')},
    'lago_tight.png': {'eyes': (0.5, 'closed')},
    'palsy_brows.png': {'brows': 1.0, 'browsL': 0.1},  # left side weak
    'palsy_smile.png': {'smile': 1.0, 'smileL': 0.15},
    'madarosis_open.png': {'brow_loss': (0.45, 0.45)},  # outer eyebrows missing
}
for name, kw in FACES.items():
    render(os.path.join(OUT, name), **kw)
    print('wrote', os.path.join('tests', 'assets', name))
