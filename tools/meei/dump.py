"""Run the face model (same .task file as the app) on the MEEI photos, resized to
phone-camera size (480 px wide). Writes landmarks, blendshapes and raw pixels to
data/meei_dump/. Run tools/meei/download.py first.
"""
# Runs MediaPipe Face Landmarker (same .task model as the app) on MEEI photos,
# resized to phone-camera size, and saves landmarks, blendshapes and raw RGBA.
import sys, json, os, glob, numpy as np, mediapipe as mp  # pip install mediapipe numpy pillow
from PIL import Image, ImageOps
from mediapipe.tasks import python as mpp
from mediapipe.tasks.python import vision
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
det = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(
    base_options=mpp.BaseOptions(model_asset_path=os.path.join(ROOT, 'models', 'face_landmarker.task')),
    output_face_blendshapes=True, num_faces=1))
SRC = os.path.join(ROOT, 'data', 'meei'); OUT = os.path.join(ROOT, 'data', 'meei_dump'); os.makedirs(OUT, exist_ok=True); W = 480
done = 0
import re
def find_photos(d):
    # prefer a 'redo' subfolder (re-taken photos); accept .JPG and name typos
    for cand in [os.path.join(d, 'redo'), d]:
        if not os.path.isdir(cand): continue
        got = {}
        for f in os.listdir(cand):
            m = re.search(r'_(\d)\.jpe?g$', f, re.I)
            if m: got[int(m.group(1))] = os.path.join(cand, f)
        if len(got) == 8: return got
    return None
for d in sorted(glob.glob(f'{SRC}/*/*/*') + glob.glob(f'{SRC}/Normals/*')):
    if not os.path.isdir(d) or os.path.basename(d) == 'redo': continue
    name = os.path.basename(d)
    if os.path.exists(f'{OUT}/{name}.json'): continue
    photos = find_photos(d)
    if not photos: continue
    if not all(os.path.exists(p) and os.path.getsize(p) > 1000 for p in photos.values()): continue
    meta = {}
    for i, p in photos.items():
        im = ImageOps.exif_transpose(Image.open(p)).convert('RGB'); im = im.resize((W, round(im.height * W / im.width)), Image.LANCZOS)
        arr = np.array(im.convert('RGBA')); arr.tofile(f'{OUT}/{name}_{i}.rgba')
        r = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.array(im)))
        meta[i] = {'w': arr.shape[1], 'h': arr.shape[0],
                   'lms': [{'x': q.x, 'y': q.y} for q in r.face_landmarks[0]] if r.face_landmarks else None,
                   'bs': [{'categoryName': c.category_name, 'score': c.score} for c in r.face_blendshapes[0]] if r.face_blendshapes else []}
    json.dump({'name': name, 'dir': d, 'files': photos, 'photos': meta}, open(f'{OUT}/{name}.json', 'w'))
    done += 1
print('dumped', done, 'total', len(glob.glob(f'{OUT}/*.json')))
