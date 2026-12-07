<p align="center">
  <img src="docs/banner.svg" alt="SparshScan: leprosy early warning from the face, eyes and a few questions" width="100%">
</p>

<p align="center">
  <a href="https://github.com/soumyadeeeepp"><img alt="Made by Soumyadeep Ghosh" src="https://img.shields.io/badge/made%20by-Soumyadeep%20Ghosh-0f766e?style=for-the-badge&logo=github"></a>
  <img alt="Built with Claude" src="https://img.shields.io/badge/built%20with-Claude-D97757?style=for-the-badge&logo=claude&logoColor=white">
</p>

<p align="center">
  <img alt="Runs on the device" src="https://img.shields.io/badge/runs-on%20the%20device-0f766e">
  <img alt="Works offline" src="https://img.shields.io/badge/works-offline-0f766e">
  <img alt="English and Hindi" src="https://img.shields.io/badge/language-English%20%7C%20%E0%A4%B9%E0%A4%BF%E0%A4%82%E0%A4%A6%E0%A5%80-0f766e">
  <img alt="MediaPipe Face Landmarker" src="https://img.shields.io/badge/face%20model-MediaPipe%20Face%20Landmarker-4285F4">
  <img alt="45 unit tests" src="https://img.shields.io/badge/unit%20tests-45%20passing-2ea043">
  <img alt="Failure Lab 12 of 12" src="https://img.shields.io/badge/Failure%20Lab-12%2F12%20checks-2ea043">
  <img alt="No install" src="https://img.shields.io/badge/install-none%20(static%20web%20app)-555">
  <img alt="MIT license" src="https://img.shields.io/badge/license-MIT-555">
</p>

# SparshScan 👁️

**Early warning screening for leprosy from the face, eyes and a few simple questions, using just a phone camera.**

> ⚠️ SparshScan is a personal project and a screening aid. It is **not a diagnosis** and has not been clinically validated. Every positive result must be confirmed by a doctor.

Existing leprosy AI tools look only at **skin patches**. SparshScan also checks the **face and eyes**, where leprosy damages nerves and can lead to blindness. Clinicians already look for these signs, yet they are easy to miss in the field:

| Sign | What the camera does |
|---|---|
| **Eye not closing fully** (lagophthalmos) | Asks the person to close their eyes gently, then tightly, and checks whether the **white of the eye is still visible**, plus eyelid geometry and an AI "eye closed" score |
| **Weakness on one side of the face** (facial nerve) | Compares left vs right movement during a smile and an eyebrow raise |
| **Loss of the outer eyebrows** (madarosis) | Measures hair density in the outer third of each eyebrow compared with the inner third |

**Two ways to scan:**
* **Live video** (best): a 40-second guided scan with voice instructions. Works on GitHub Pages or `localhost`.
* **5 photos**: one photo per step, taken by a helper or as a selfie. Works anywhere a live camera is blocked, including when the app runs as a Claude artifact page. Photos are analysed in memory and never stored.

It then asks guided questions built around the **WHO cardinal signs**, including a cotton-wisp **touch test** on skin patches. It also asks about things that cause false alarms (threaded eyebrows, past Bell's palsy) and gives a **Low / Medium / High** result with clear next steps in **English or Hindi**, with voice instructions.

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
| **Failure Lab** | 12 things that go wrong in the field (threaded eyebrows, old Bell's palsy, a shy smile, side light, no camera, no internet, a model that says "fine"…). Each card runs a live check against the real code |
| **Learning Lab** | Add simulated healthy people, confirmed patients and unconfirmed scans, and watch the limits move and the honest (leave-one-out) accuracy change. Unconfirmed scans are ignored |
| **Follow-ups** | Every real Medium or High result, with its deadline, overdue count and "mark visited" |
| **History** | Saved scans (numbers only), confirmed results, accuracy, export and import |
| **About** | How it works, design pillars (privacy, access, offline, human oversight, honest learning, safety) and limitations |

<p align="center"><img src="docs/screenshots/web-home.png" alt="Home screen" width="49%"> <img src="docs/screenshots/web-demo.png" alt="Demo patients" width="49%"></p>
<p align="center"><img src="docs/screenshots/web-behind-the-scan.png" alt="Behind the scan: measurements, rules, decision, owner and deadline" width="49%"> <img src="docs/screenshots/web-failure-lab.png" alt="Failure Lab: 12 of 12 checks pass" width="49%"></p>
<p align="center"><img src="docs/screenshots/web-learning-lab.png" alt="Learning Lab" width="60%"></p>

All faces in the screenshots are synthetic, rendered from MediaPipe's canonical 3D face model. They are not real people.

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

**On phones: GitHub Pages (free HTTPS)**
1. Push this repo to GitHub.
2. Go to Settings → Pages → Source: *Deploy from a branch* → `main` / `/ (root)`.
3. Open `https://<your-username>.github.io/<repo-name>/` on any phone.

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
npm test                         # 45 unit tests (Node 18+, no dependencies)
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
docs/                       testing protocol, data sources, banner, screenshots
demo/                       synthetic demo faces + measurements recorded with the same model
tools/fetch_vendor.sh       optional: download MediaPipe for offline use
vendor/, models/            (after fetch_vendor.sh) MediaPipe Tasks Vision 1.2.3 + face_landmarker.task (Apache 2.0)
                            (hosts that cannot serve .task files can use a base64 copy:
                             base64 -w0 models/face_landmarker.task > models/face_landmarker.task.b64.txt)
tests/                      unit tests, browser test, synthetic faces
```

## Data sources

See [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md). In short: as of December 2026 there is **no public dataset of face or eye photos of leprosy patients**. Existing public leprosy AI work covers skin lesions only, so SparshScan learns the face signs from your own confirmed scans.

## Limitations

* Starting thresholds are educated guesses, checked on synthetic faces only, until real confirmed scans are added.
* Very small eyelid gaps (about 1–2 mm) may be missed. The landmark model tends to "see" a closed eye, which is why SparshScan relies mainly on the visible white of the eye.
* Lighting, glasses, heavy makeup, headscarves over the forehead and threaded eyebrows can affect the measurements. The app checks lighting and head position and asks about eyebrow shaping.
* With few people, accuracy numbers are very uncertain. Report them with the counts, e.g. "8/9".
* Real clinical use would need ethics approval and a proper validation study.

## Credits

**Soumyadeep Ghosh** created SparshScan. He is an engineering student at SRM KTR and the founder of Manual Solutions, from Kolkata, West Bengal.

He built it together with **Claude**, an AI assistant made by Anthropic. Soumyadeep chose the problem, directed the project and runs the testing with real people; Claude helped with the research, design and code.

<p>
  <a href="https://github.com/soumyadeeeepp"><img src="https://img.shields.io/badge/GitHub-soumyadeeeepp-181717?style=for-the-badge&logo=github&logoColor=white" alt="GitHub"></a>
  <a href="https://www.linkedin.com/in/soumyadeep-ghosh-209221429"><img src="https://img.shields.io/badge/LinkedIn-Connect-0A66C2?style=for-the-badge&logo=linkedin&logoColor=white" alt="LinkedIn"></a>
  <a href="mailto:soumyadeep.swapna@gmail.com"><img src="https://img.shields.io/badge/Email-Say%20hi-EA4335?style=for-the-badge&logo=gmail&logoColor=white" alt="Email"></a>
</p>

## License

MIT © 2026 Soumyadeep Ghosh for SparshScan's own code (see [LICENSE](LICENSE)). MediaPipe files in `vendor/` and `models/`, and `tests/synthetic/canonical_face_model.obj`, are © Google, Apache License 2.0 (see `vendor/mediapipe/LICENSE`).
