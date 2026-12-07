"""Render a synthetic face from MediaPipe's canonical face mesh (no real person)."""
import sys, os, math, json
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OBJ = os.path.join(os.path.dirname(__file__), 'canonical_face_model.obj')
V0, F = [], []
for line in open(OBJ):
    p = line.split()
    if not p: continue
    if p[0] == 'v': V0.append([float(x) for x in p[1:4]])
    elif p[0] == 'f': F.append([int(x.split('/')[0]) - 1 for x in p[1:4]])
V0 = np.array(V0); F = np.array(F)

R_EYE = [33,246,161,160,159,158,157,173,133,155,154,153,145,144,163,7]
L_EYE = [263,466,388,387,386,385,384,398,362,382,381,380,374,373,390,249]
R_BROW_U = [70,63,105,66,107]; R_BROW_L = [46,53,52,65,55]
L_BROW_U = [300,293,334,296,336]; L_BROW_L = [276,283,282,295,285]
LIPS_OUT = [61,185,40,39,37,0,267,269,270,409,291,375,321,405,314,17,84,181,91,146]
LIPS_IN = [78,191,80,81,82,13,312,311,310,415,308,324,318,402,317,14,87,178,88,95]

def deform(V, smile=0.0, smileL=None, brows=0.0, browsL=None):
    V = V.copy()
    sR = smile; sL = smile if smileL is None else smileL
    bR = brows; bL = brows if browsL is None else browsL
    for corner, s, sx in [(61, sR, -1), (291, sL, 1)]:
        c = V0[corner]
        d = np.linalg.norm(V0[:, :2] - c[:2], axis=1)
        w = np.exp(-(d / 1.2) ** 2)
        V[:, 0] += sx * 0.55 * s * w
        V[:, 1] += 0.75 * s * w
    for brow, b in [(R_BROW_U + R_BROW_L, bR), (L_BROW_U + L_BROW_L, bL)]:
        c = V0[brow].mean(axis=0)
        d = np.linalg.norm(V0[:, :2] - c[:2], axis=1)
        w = np.exp(-(d / 1.8) ** 2)
        w[V0[:, 1] < c[1] - 0.9] *= 0.15   # keep eyes mostly in place
        V[:, 1] += 0.7 * b * w
    return V

def render(path, W=640, H=480, s=21.0, eyes=('open','open'), smile=0.0, smileL=None, brows=0.0, browsL=None,
           skin=(196, 146, 112), brow_loss=(0.0, 0.0), dx=0, dy=0):
    V = deform(V0, smile, smileL, brows, browsL)
    cx, cy = W / 2 + dx, H / 2 + 10 + dy
    P = np.stack([cx + V[:, 0] * s, cy - V[:, 1] * s], axis=1)
    img = Image.new('RGB', (W, H), (88, 104, 112))
    d = ImageDraw.Draw(img)
    # hair / head silhouette behind the face
    d.ellipse([cx - 9.6 * s, cy - 11.5 * s, cx + 9.6 * s, cy + 8.5 * s], fill=(28, 22, 20))
    d.ellipse([cx - 4.5 * s, cy + 6.5 * s, cx + 4.5 * s, cy + 16 * s], fill=tuple(int(c * 0.8) for c in skin))  # neck
    light = np.array([0.15, 0.35, 1.0]); light /= np.linalg.norm(light)
    order = np.argsort(V[F].mean(axis=1)[:, 2])
    for i in order:
        a, b, c = V[F[i]]
        n = np.cross(b - a, c - a); nn = np.linalg.norm(n)
        if nn == 0: continue
        n /= nn
        if n[2] < 0: n = -n
        k = 0.38 + 0.62 * max(0.0, float(n @ light))
        col = tuple(int(min(255, ch * k)) for ch in skin)
        d.polygon([tuple(P[j]) for j in F[i]], fill=col)
    def poly(idx): return [tuple(P[i]) for i in idx]
    # eyes
    for side, contour, state in [('R', R_EYE, eyes[0]), ('L', L_EYE, eyes[1])]:
        pts = P[contour]
        w = np.linalg.norm(P[contour[0]] - P[contour[8]])
        if state == 'open' or (isinstance(state, float) and state < 1):
            frac = 1.0 if state == 'open' else 1.0 - state   # visible fraction of the opening
            upper = contour[:9]; lower = [contour[0]] + contour[9:][::-1] + [contour[8]]
            lowP = {i: P[i] for i in contour}
            # move upper lid down towards lower lid
            pairs = {246:7,161:163,160:144,159:145,158:153,157:154,173:155}
            Q = {i: P[i].copy() for i in contour}
            for u, l in pairs.items():
                Q[u] = P[l] + (P[u] - P[l]) * frac
            opening = [tuple(Q[i]) for i in contour]
            mask = Image.new('L', (W, H), 0); ImageDraw.Draw(mask).polygon(opening, fill=255)
            eye = Image.new('RGB', (W, H), (236, 234, 228))
            ed = ImageDraw.Draw(eye)
            ctr = (P[contour[4]] + P[contour[12]]) / 2
            r = 0.21 * w
            ed.ellipse([ctr[0]-r, ctr[1]-r, ctr[0]+r, ctr[1]+r], fill=(78, 52, 36))
            ed.ellipse([ctr[0]-0.42*r, ctr[1]-0.42*r, ctr[0]+0.42*r, ctr[1]+0.42*r], fill=(12, 10, 10))
            ed.ellipse([ctr[0]+0.2*r, ctr[1]-0.5*r, ctr[0]+0.45*r, ctr[1]-0.25*r], fill=(250, 250, 250))
            img.paste(eye, (0, 0), mask)
            d.line(opening[:9], fill=(30, 22, 20), width=3)
            d.line(opening[8:] + [opening[0]], fill=(120, 80, 70), width=1)
        else:  # closed: lid line
            low = [contour[0]] + contour[9:][::-1] + [contour[8]]
            d.line([tuple(P[i]) for i in low], fill=(55, 38, 32), width=3)
    # eyebrows (with optional loss of the outer part)
    for U, L, loss in [(R_BROW_U, R_BROW_L, brow_loss[0]), (L_BROW_U, L_BROW_L, brow_loss[1])]:
        U2, L2 = list(U), list(L)
        pu = [P[i] for i in U2]; pl = [P[i] for i in L2]
        if loss > 0:
            t = loss * 4  # cut this many segments from the outer end
            k = int(math.floor(t)); f = t - k
            def cut(pts):
                a = pts[k] + (pts[min(k+1, 4)] - pts[k]) * f
                return [a] + pts[k+1:]
            pu, pl = cut(pu), cut(pl)
        d.polygon([tuple(p) for p in pu + pl[::-1]], fill=(38, 28, 24))
    # lips
    d.polygon(poly(LIPS_OUT), fill=(152, 78, 72))
    if smile > 0.3 or (smileL or 0) > 0.3:
        d.polygon(poly(LIPS_IN), fill=(245, 242, 235))
    else:
        d.line(poly(LIPS_IN[:11]), fill=(90, 40, 40), width=2)
    # nostrils
    for i in (64, 294):
        x, y = P[i]; d.ellipse([x-0.25*s, y-0.12*s, x+0.25*s, y+0.12*s], fill=(70, 45, 38))
    img = img.filter(ImageFilter.GaussianBlur(0.8))
    img.save(path)

if __name__ == '__main__':
    render(sys.argv[1] if len(sys.argv) > 1 else 'neutral.png')
