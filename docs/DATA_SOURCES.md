# Data sources reviewed (December 2026)

We searched GitHub, Kaggle, Hugging Face and the research literature for data to train SparshScan's face and eye checks.

| Source | What it contains | Used? | Why |
|---|---|---|---|
| [microsoft/leprosy-skin-lesion-ai-analysis](https://github.com/microsoft/leprosy-skin-lesion-ai-analysis) (AI4Leprosy) | Code to predict leprosy from **skin lesion photos** + clinical data | No | The repo has code only, no images. It covers skin lesions, not faces or eyes. |
| [dotlab-brazil/leprosy-dataset](https://github.com/dotlab-brazil/leprosy-dataset) + [Mendeley data](https://data.mendeley.com/datasets/hjgfjkj3tv/1) | Clinical examination records of leprosy patients, including **eye closure with and without force**, eyelid strength and corneal sensation, per side. No photos. | Indirectly | It confirms that clinicians test exactly what SparshScan's gentle/tight eye-closure steps imitate. The data must be downloaded manually from Mendeley. `tools/brazil_dataset_summary.py` turns it into prevalence figures for the pitch. It has patients only (no healthy controls), so it cannot set specificity. |
| [mateusmrsimoes/lsq-ml-prediction](https://github.com/mateusmrsimoes/lsq-ml-prediction) | ML on answers to the Leprosy Suspicion Questionnaire | Idea only | Shows that symptom questionnaires carry signal. SparshScan's questions follow the WHO cardinal signs. |
| Kaggle: CO2Wounds-V2 and skin-disease datasets | Photos of chronic **wounds** of leprosy patients; general skin-disease photos with a leprosy class | No | Not faces or eyes; licences include non-commercial terms. |
| Hugging Face "Leprosy Detection" (YOLOv5) and GitHub "Skin-Disease-Detector" (YOLOv8) | Skin image classifiers | No | Skin only. The YOLOv8 repo has no licence, so it cannot be reused. |
| Knoedler et al., *Sci Rep* 2023, "Diagnosing lagophthalmos using artificial intelligence" | CNN for incomplete eye closure in plastic-surgery patients (not leprosy) | Idea only | Supports that eye closure can be judged from images. No public data. |

**Conclusion:** no public dataset of **face or eye images of leprosy patients** was found. SparshScan therefore:
1. Starts from expert rules and thresholds (`js/config.js`).
2. Checks its measurement pipeline on **synthetic faces** rendered from MediaPipe's canonical face mesh (`tests/synthetic/`).
3. **Learns from confirmed scans** collected with consent during your own testing (`js/learner.js`, `docs/TESTING_PROTOCOL.md`).

If you collect real data, consider partnering with a leprosy hospital or the NLEP programme to build a proper, consented and ethically approved face/eye dataset. That would be a genuinely new contribution.
