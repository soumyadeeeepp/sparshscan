<p align="center">
  <img src="docs/banner.svg" alt="SparshScan: leprosy early warning from the face, eyes and a few questions" width="100%">
</p>

<p align="center">
  <img alt="Runs on the device" src="https://img.shields.io/badge/runs-on%20the%20device-0f766e">
  <img alt="Works offline" src="https://img.shields.io/badge/works-offline-0f766e">
  <img alt="English and Hindi" src="https://img.shields.io/badge/language-English%20%7C%20%E0%A4%B9%E0%A4%BF%E0%A4%82%E0%A4%A6%E0%A5%80-0f766e">
  <img alt="MediaPipe Face Landmarker" src="https://img.shields.io/badge/face%20model-MediaPipe%20Face%20Landmarker-4285F4">
  <img alt="47 unit tests" src="https://img.shields.io/badge/unit%20tests-47%20passing-2ea043">
  <img alt="Failure Lab 13 of 13" src="https://img.shields.io/badge/Failure%20Lab-13%2F13%20checks-2ea043">
  <img alt="No install" src="https://img.shields.io/badge/install-none%20(static%20web%20app)-555">
  <img alt="MIT license" src="https://img.shields.io/badge/license-MIT-555">
</p>

# SparshScan 👁️

**Early warning screening for leprosy from the face, eyes and a few simple questions, using just a phone camera.**

<p align="center"><a href="https://soumyadeeeepp.github.io/sparshscan/"><img src="https://img.shields.io/badge/Open%20the%20live%20website-0F766E?style=for-the-badge" alt="Open the live website"></a></p>

**Live website:** https://soumyadeeeepp.github.io/sparshscan/ (open it on a phone, allow the camera, and follow the voice instructions in English or Hindi).

> ⚠️ SparshScan is a personal project and a screening aid. It is **not a diagnosis** and has not been clinically validated. Every positive result must be confirmed by a doctor.

Existing leprosy AI tools look only at **skin patches**. SparshScan also checks the **face and eyes**, where leprosy damages nerves and can lead to blindness. Clinicians already look for these signs, yet they are easy to miss in the field:

| Sign | What the camera does |
|---|---|
| **Eye not closing fully** (lagophthalmos) | Asks the person to close their eyes gently, then tightly, and measures how far each eyelid stays open, the difference between the two eyes, and an AI "eye closed" score |
| **Weakness on one side of the face** (facial nerve) | Compares left vs right movement during a smile and an eyebrow raise; both must be weaker on the same side, or one very uneven |
| **Loss of the outer eyebrows** (madarosis) | Asked as a question (thinning on its own, not from shaping). The camera reading of eyebrow density is shown but not scored: it could not tell healthy eyebrows apart (see *Accuracy on real faces*) |

**Two ways to scan:**
* **Live video** (best): a 40-second guided scan with voice instructions. Works on GitHub Pages or `localhost`.
* **5 photos**: one photo per step, taken by a helper or as a selfie. Works anywhere a live camera is blocked, including when the app runs as a Claude artifact page. Photos are analysed in memory and never stored.

It then asks guided questions built around the **WHO cardinal signs**, including a cotton-wisp **touch test** on skin patches. It also asks about things that cause false alarms (past Bell's palsy) and gives a **Low / Medium / High** result with clear next steps in **English or Hindi**, with voice instructions.

### It learns from every confirmed scan
* Each scan is stored **on the device as numbers only**. No photo or video is ever saved or sent.
* When a scan gets a **confirmed result** (doctor-confirmed leprosy, healthy, or another face condition), the app **retrains automatically**.
* It **never** learns from unconfirmed scans. If it did, it would learn from its own guesses.
* It starts from expert medical rules and trusts the data more as confirmed scans add up. The learned model can only **raise** a warning above the rules, never hide one.
* It reports **honest accuracy** (leave-one-out: each person is predicted by a model that never saw them).

## Inside the app

| Section | What it shows |
|---|---|
| **Screen** | The real screening: consent, a 40-second guided face scan (or 5 photos), questions, then Low / Medium / High with a next step, an owner and a deadline |
| **Demo patients** | Four fictional people with synthetic faces. Press *Run the scan* and the real pipeline measures each face live, then **Behind the scan** shows every measurement against its limit, every rule that fired with its points, the learned model, the decision, the referral and an audit trail |
| **Failure Lab** | 13 things that go wrong in the field (thin eyebrows, bright eyelids, old Bell's palsy, a shy smile, side light, no camera, no internet, a model that says "fine"…). Each card runs a live check against the real code |
| **Learning Lab** | Add simulated healthy people, confirmed patients and unconfirmed scans, and watch the limits move and the honest (leave-one-out) accuracy change. Unconfirmed scans are ignored |
| **Follow-ups** | Every real Medium or High result, with its deadline, overdue count and "mark visited" |
| **History** | Saved scans (numbers only), confirmed results, accuracy, export and import |
| **About** | How it works, design pillars (privacy, access, offline, human oversight, honest learning, safety) and limitations |

<p align="center"><img src="docs/screenshots/web-home.png" alt="Home screen" width="49%"> <img src="docs/screenshots/web-demo.png" alt="Demo patients" width="49%"></p>
<p align="center"><img src="docs/screenshots/web-behind-the-scan.png" alt="Behind the scan: measurements, rules, decision, owner and deadline" width="49%"> <img src="docs/screenshots/web-failure-lab.png" alt="Failure Lab: 13 of 13 checks pass" width="49%"></p>
<p align="center"><img src="docs/screenshots/web-learning-lab.png" alt="Learning Lab" width="60%"></p>

All faces in the screenshots are synthetic, rendered from MediaPipe's canonical 3D face model. They are not real people.

## How to test someone

1. Open the live website on a phone and tap **Start screening**. Read the consent to the person and enter a code such as **P01**. Never type a name.
2. Hold the phone at arm's length at eye level, with the person facing a window or a light. The guided scan asks them to keep their eyes open, close them gently, squeeze them shut, raise their eyebrows and smile. If the camera cannot open, use **5 photos** instead.
3. Answer the questions together, including the cotton touch test on any skin patch.
4. The result is **Low**, **Medium** or **High**, with a next step, an owner and a deadline.
5. When a doctor confirms the result, open **History → Add confirmed result**. The app learns only from confirmed results.
6. After the session, **History → Export data** saves a backup on your phone. Keep that file private and never add it to this repo.

Everything runs in the browser on the phone: there is no server and no account. Photos and video are never saved or sent; a saved scan holds only numbers and the code you typed, on that phone only.

## Screenshots

Run `python tests/e2e_browser.py --shots` to save phone-size screenshots of every screen to `docs/screenshots/`.

## How it works

```mermaid
flowchart LR
  A[Camera] --> B[MediaPipe Face Landmarker<br/>478 points + 52 expressions<br/>on the device]
  B --> C[5-step scan<br/>open · close gently · squeeze<br/>raise brows · smile]
  C --> D[Measurements<br/>eye white visible, eye closure,<br/>left/right movement, eyebrow density]
  Q[Questions<br/>WHO cardinal signs + touch test] --> E
  D --> E[Expert rules + learned model]
  E --> F[Low / Medium / High<br/>+ reasons + next steps]
  F -->|confirmed result| G[(Scans on device<br/>numbers only)]
  G -->|retrain| E
```

* **Face landmarks**: [MediaPipe Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) (Apache 2.0). By default it loads from jsDelivr and Google's model storage. Run `tools/fetch_vendor.sh` once to keep copies in `vendor/` and `models/` so the app works **without internet**.
* **Measurements**: `js/metrics.js` and `js/features.js`. They are robust to head movement and distance because every movement is measured in a face-aligned frame (unit = eye-to-eye distance).
* **Detectors and rules**: `js/scoring.js`.
* **Learning**: `js/learner.js`. Two things are learned:
  1. **Sign thresholds.** They start at the values in `js/config.js` and move towards the data with shrinkage (8 confirmed scans move a threshold halfway). With healthy volunteers only, the app uses the healthy 95th percentile. With patients too, it uses the best split between the groups.
  2. **A logistic regression** over the face measurements and answers, with a Gaussian prior centred on the expert rule weights, so a handful of scans cannot make it do anything extreme. It switches on after 10 confirmed scans with at least 3 of each kind.

## Run it

It is a static web app: no build step and no server code.

**On a laptop**
```bash
python3 -m http.server 8000
# open http://localhost:8000
```
(The camera only works on `http://localhost` or `https://`. Opening `index.html` as a file will not work.)

**On phones**
Open https://soumyadeeeepp.github.io/sparshscan/. It is served by GitHub Pages from this repo (Settings → Pages → *Deploy from a branch* → `main` / `/ (root)`), so every change pushed to `main` goes live in a minute or two.

## Testing with real people

Read **[docs/TESTING_PROTOCOL.md](docs/TESTING_PROTOCOL.md)** first. It covers consent, setup, how to record the confirmed result and how to report accuracy honestly.

After testing on one or more phones:
```bash
# on each phone: History & learning → Export data (private backup)
# put the files in private-data/  (git ignores this folder)
node tools/train_model.mjs private-data/*.json     # trains + prints honest accuracy
git add model/model.json && git commit -m "Update trained model"   # numbers only, no patient data
```
Every phone that opens the app then starts from the improved model.

## Tests

```bash
npm test                         # 47 unit tests (Node 18+, no dependencies)
pip install playwright && python -m playwright install chromium
python tests/synthetic/make_assets.py   # creates the synthetic test faces
python tests/e2e_browser.py      # full browser test with the real MediaPipe model
```
Create the test faces first with `python tests/synthetic/make_assets.py` (needs `numpy` and `pillow`). The browser test feeds the app these **synthetic faces** (rendered from MediaPipe's canonical face mesh by `tests/synthetic/render_face.py`) for a healthy face, an eye that does not close, one-sided facial weakness and outer eyebrow loss. It checks that each one is detected through the real camera pipeline, then runs the Demo patients, Failure Lab, Learning Lab and Follow-ups.

## Project structure

```
index.html, css/            app shell and styles
js/app.js                   screens and flow
js/views.js                 Demo patients, Failure Lab, Learning Lab, Follow-ups, About
js/record.js                the saved record (numbers only) + follow-up
js/scan.js, js/camera.js    camera + MediaPipe + 5-step scan protocol (video and photo mode)
js/platform.js              downloads, dialogs and photo loading (works inside Claude artifacts too)
js/metrics.js               pure measurement functions
js/features.js              per-step summaries -> features
js/scoring.js               sign detectors + expert rules
js/learner.js               on-device learning + honest evaluation
js/store.js                 local storage, export/import, CSV
js/i18n.js                  English + Hindi
js/config.js                starting thresholds and settings
model/model.json            shared starting model (numbers only)
tools/train_model.mjs       train the shared model from data exports
tools/brazil_dataset_summary.py   summarise the public Brazilian clinical dataset
tools/meei/                 download, measure and score the MEEI facial palsy photos (accuracy table above)
docs/                       testing protocol, data sources, banner, screenshots
demo/                       synthetic demo faces + measurements recorded with the same model
tools/fetch_vendor.sh       optional: download MediaPipe for offline use
vendor/, models/            (after fetch_vendor.sh) MediaPipe Tasks Vision 1.2.3 + face_landmarker.task (Apache 2.0)
                            (hosts that cannot serve .task files can use a base64 copy:
                             base64 -w0 models/face_landmarker.task > models/face_landmarker.task.b64.txt)
tests/                      unit tests, browser test, synthetic faces
```

## Accuracy on real faces (v1.1)

There is no public face dataset of leprosy patients, so the face checks were tuned on the closest public data: the **MEEI Facial Palsy Photo and Video Standard Set** (Greene et al., *Laryngoscope* 2020), 60 people photographed doing the same movements SparshScan asks for: 10 healthy and 50 with facial nerve palsy (the same nerve leprosy damages in the face). Every photo was run through SparshScan's own code at phone-camera size, and gentle eye closure was graded by eye for every person.

| On the 60 MEEI faces | v1.0 (before) | v1.1 (now) |
|---|---|---|
| Healthy people flagged Medium/High | **6 / 10** | **0 / 10** |
| Eyes that do not close, detected | 12 / 15 | **14 / 15** |
| Fully closed eyes wrongly flagged | 15 / 42 | **0 / 42** |
| Complete, severe or moderate facial palsy flagged | 15 / 15 | 14 / 15 |
| Frames usable in very dim light (photos at 30% brightness) | 49 / 300 | **299 / 300** |

What changed: the white-of-the-eye and eyebrow-density readings, which depend on pixels, misread real skin (closed eyelids looked "white", naturally thin eyebrows looked "lost"), so they no longer raise a flag on their own; eye closure now uses the difference between the two eyes; facial weakness needs the smile and eyebrow on the same side; and poor light no longer blocks the scan, which caused repeated "retry" requests on phones.

Mild and near-normal palsies are mostly not flagged (2 / 10); version 1.0 flagged them only through the faulty eye reading that also flagged 6 of 10 healthy people. These are studio photos of facial palsy, not phone videos of leprosy, and 10 healthy people is a small number, so treat the figures as a sanity check, not a validation. To reproduce them: `python tools/meei/download.py`, `python tools/meei/dump.py`, `node tools/meei/eval.mjs` (the photos are downloaded to `data/`, which git ignores).

## Data sources

See [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md). In short: as of December 2026 there is **no public dataset of face or eye photos of leprosy patients**. Existing public leprosy AI work covers skin lesions only. SparshScan's face checks are tuned on a public facial palsy dataset (above) and then learn from your own confirmed scans.

## Limitations

* The limits were tuned on studio photos of 60 people with and without facial palsy, not on phone videos of people with leprosy. Confirmed scans from your own testing will tune them further.
* Very small eyelid gaps (about 1 mm) may be missed: 1 of the 15 open eyes in the MEEI set was missed.
* Glasses, heavy makeup and headscarves over the forehead can affect the measurements. The app checks head position, and poor light only switches off the pixel-based readings.
* With few people, accuracy numbers are very uncertain. Report them with the counts, e.g. "8/9".
* Real clinical use would need ethics approval and a proper validation study.

## Credits

Made by [Soumyadeep Ghosh](https://github.com/soumyadeeeepp) with Claude (Anthropic).

## License

MIT © 2026 Soumyadeep Ghosh for SparshScan's own code (see [LICENSE](LICENSE)). MediaPipe files in `vendor/` and `models/`, and `tests/synthetic/canonical_face_model.obj`, are © Google, Apache License 2.0 (see `vendor/mediapipe/LICENSE`).
