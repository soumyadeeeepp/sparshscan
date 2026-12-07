// MediaPipe Face Landmarker indices (478-point model).
// "R" / "L" are the PATIENT'S right / left (anatomical), which is how
// MediaPipe labels them on an un-mirrored camera image.
// Verified against FaceLandmarker.FACE_LANDMARKS_* constants and the
// canonical face model (tests/fixtures/canonical_face.json).

export const EYE = {
  R: {
    outer: 33,
    inner: 133,
    // vertical pairs (upper lid, lower lid), outer -> inner
    pairs: [[160, 144], [159, 145], [158, 153]],
    contour: [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7],
    iris: [469, 470, 471, 472],
    irisCenter: 468,
  },
  L: {
    outer: 263,
    inner: 362,
    pairs: [[387, 373], [386, 374], [385, 380]],
    contour: [263, 466, 388, 387, 386, 385, 384, 398, 362, 382, 381, 380, 374, 373, 390, 249],
    iris: [474, 475, 476, 477],
    irisCenter: 473,
  },
};

export const BROW = {
  // outer (temple) -> inner (nose)
  R: { upper: [70, 63, 105, 66, 107], lower: [46, 53, 52, 65, 55], mid: [63, 105, 66] },
  L: { upper: [300, 293, 334, 296, 336], lower: [276, 283, 282, 295, 285], mid: [293, 334, 296] },
};

export const MOUTH = { R: 61, L: 291, upperLip: 13, lowerLip: 14 };
export const NOSE_TIP = 1;
export const NOSE_BRIDGE = 168;
export const FACE_EDGE = { R: 234, L: 454 };
export const CHEEK = { R: 50, L: 280 };

export const DRAW = {
  eyes: [EYE.R.contour, EYE.L.contour],
  brows: [BROW.R.upper, BROW.R.lower, BROW.L.upper, BROW.L.lower],
  lips: [[61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146, 61]],
};
