"""Download the photos of the MEEI Facial Palsy Photo and Video Standard Set.

Greene JJ et al. The spectrum of facial palsy: The MEEI facial palsy photo and video
standard set. Laryngoscope 2020;130:32-37. doi:10.1002/lary.27986
Public folder shared by the Sir Charles Bell Society. The photos are NOT part of this
repository; they are downloaded to data/meei/ (git ignores data/).

    pip install gdown
    python tools/meei/download.py
"""
import json, os, sys, time
import gdown

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'data', 'meei')
URL = 'https://drive.google.com/drive/folders/1fSWluSuOJ5_SwiLfOr1yK63NSzy-95uZ'
files = gdown.download_folder(URL, skip_download=True, quiet=True, output=OUT)
want = [f for f in files if f.path.lower().endswith(('.jpg', '.jpeg', '.png', '.xlsx'))]  # skip the videos
print(f'{len(want)} photos to fetch into {OUT}')
for n, f in enumerate(want, 1):
    if os.path.exists(f.local_path) and os.path.getsize(f.local_path) > 0:
        continue
    os.makedirs(os.path.dirname(f.local_path), exist_ok=True)
    for _ in range(3):
        try:
            gdown.download(id=f.id, output=f.local_path, quiet=True)
            break
        except Exception:
            time.sleep(2)
    if n % 50 == 0:
        print(n, 'done')
print('done')
