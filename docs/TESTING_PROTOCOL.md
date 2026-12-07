# Testing protocol for SparshScan

This protocol is for a **small, supervised trial** (for example before a hackathon demo): a few leprosy patients, healthy volunteers and yourself. It is not a clinical study. Publishing results, or any real clinical use, needs approval from an institutional ethics committee.

## 1. Before you start

**Permission and consent**
- Contact patients **only through their treating doctor or the nearest leprosy (NLEP) centre**, and test with the doctor's agreement.
- Explain in the person's language: it is a student project, it is **not a diagnosis**, no photos or videos are saved, only numbers are kept on the phone, and they can stop at any time.
- Get **written consent** (a signed or thumb-printed sheet is enough for a student trial). For anyone under 18, get a parent or guardian's consent **and** the child's own agreement.
- Leprosy still carries stigma. Test in private, never say "leprosy" loudly in front of others, and never share who took part.

**Identity**
- Use **participant codes** (P01, P02, H01, …). Never type names into the app.
- If you need to link a code to a person (e.g. to add the doctor's result later), keep that list **on paper**, stored separately, and destroy it after the trial.

**Never upload data exports** (`sparshscan-data-*.json` / `.csv`) to GitHub or share them in groups. They contain health information. Only `model/model.json` (numbers only) goes to GitHub.

## 2. Who to test

| Group | Aim (minimum for the hackathon → better) | Confirmed result to enter |
|---|---|---|
| Healthy volunteers (friends, family, yourself) | 10 → 30+ | *Healthy, no leprosy* |
| Leprosy patients (under or after treatment) | 3 → 15+ | *Leprosy (confirmed by a doctor)* |
| Look-alike conditions: past Bell's palsy, threaded or plucked eyebrows, eye surgery | a few | *Other face condition* (palsy etc.) or *Healthy* (eyebrow shaping) |

Include different ages, both sexes and different skin tones. Patients **with and without** eye or face involvement are both useful.

## 3. Setup (the same for everyone)

- Even light from the front: face a window or a lamp. Avoid light from one side and direct sunlight.
- Phone at **eye level**, about an arm's length away, ideally on a stand or held by a helper (use the back camera).
- Remove glasses. Pull hair off the forehead and eyebrows. No cap.
- Turn on **voice instructions** (the person cannot read the screen with their eyes closed). For Hindi voice on Android, install the Hindi voice in *Settings → Text-to-speech → Google* if the phone reads Hindi badly.

## 4. For each person (~3 minutes)

1. **Start screening** → consent tick boxes → participant code, age, sex.
2. **Face scan**: wait until the box says *Good. Hold still*, then press **Start scan** and let the voice guide the person through the 5 steps.
3. **Questions**: answer honestly. For skin patches, do the **cotton touch test**: the person closes their eyes, you touch the patch lightly with a wisp of cotton and then normal skin, and ask if they felt it.
4. **Result**: show and explain it gently.
5. **Confirmed result** (this teaches the app):
   - Status: from the doctor for patients; *Healthy* for volunteers with no leprosy history.
   - Confirmed by: Doctor / Health worker / Self-reported.
   - **Signs confirmed by examination**. Do this by eye, without looking at the app's result first:
     - *Eye does not close fully*: ask the person to close their eyes gently as if sleeping and shine a torch from the side. Is any white of the eye or any gap visible? (Doctors record this as lagophthalmos, in mm.)
     - *Facial weakness on one side*: is the smile or the eyebrow raise clearly weaker on one side?
     - *Outer eyebrow loss*: is the outer part of the eyebrow thin or missing (and not because of threading)?
   - Press **Save**. The app retrains immediately.

If you only learn the diagnosis later, open **History & learning → Confirm result** for that scan.

## 5. Extra checks worth doing

- **Repeatability**: scan yourself 5 times in a row. In *Measurements (for testing)* the numbers should stay close. If they jump around, improve the lighting and distance.
- **Bad conditions**: try side lighting, glasses and a dark room. The app should warn you or ask you to repeat, not give a confident wrong answer.

## 6. Reading the results

Open **History & learning**:
- **Honest accuracy** uses *leave-one-out* testing: each person is predicted by a model that was trained without them.
  - *Sensitivity* = how many confirmed leprosy patients were flagged (Medium or High).
  - *Specificity* = how many people without leprosy were correctly given Low.
- **Each face sign** compares the app with the examiner's findings from step 5.
- **Learned limits** shows how each threshold moved from its starting value.

**Report numbers with counts and honestly**, e.g. *"In our pilot, 7 of 8 patients were flagged (sensitivity 88%) and 18 of 20 healthy volunteers were cleared (specificity 90%). This is a very small sample."* Never claim clinical accuracy from a pilot.

## 7. Combining phones and publishing the model

1. On every phone: **Export data (private backup)** → copy the files to `private-data/` on your laptop.
2. `node tools/train_model.mjs private-data/*.json`. This prints the combined honest accuracy and writes `model/model.json`.
3. Commit **only** `model/model.json`.

## 8. After the trial

- Delete the data on the phones (**History & learning → Delete all scans**) once you have your private backup, and destroy any paper list linking codes to names.
- Thank the participants and the health centre, and share what you learned with them.
