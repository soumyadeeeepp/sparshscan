"""Summarise the public Brazilian leprosy clinical dataset (eye and face signs).

Dataset: "Clinical Evaluation Dataset - Leprosy", Mendeley Data
         https://data.mendeley.com/datasets/hjgfjkj3tv/1
Code/dictionary: https://github.com/dotlab-brazil/leprosy-dataset

It has NO photos. It records the clinical eye/face examination of leprosy
patients (e.g. "can close eyes without force" right/left), which is the
same examination SparshScan's gentle/tight eye-closure steps imitate.
Use it to quote real numbers in your pitch ("X% of patients had eyelid
closure problems") and to sanity-check the starting weights.

1. Download the dataset from Mendeley (button "Download All") and unzip it
   into private-data/brazil/  (it is ignored by git).
2. python tools/brazil_dataset_summary.py private-data/brazil

Only the Python standard library is needed. The script finds the tables by
their column names, so the exact file names do not matter.
"""
import csv
import glob
import os
import sys
from collections import defaultdict

TRUE = {'true', 't', '1', 'sim', 's', 'yes', 'y', 'verdadeiro'}
FALSE = {'false', 'f', '0', 'nao', 'não', 'n', 'no', 'falso'}

FACE_SIGNS = {
    # column: (description, value that means the problem is present)
    'olhos_fecha_sem_forca': ('Cannot fully close eyes gently (lagophthalmos)', False),
    'olhos_fecha_com_forca': ('Cannot fully close eyes even with force', False),
    'olhos_dim_forca_palpebra': ('Reduced eyelid muscle strength', True),
    'olhos_dim_sensi_cornea': ('Reduced corneal sensation', True),
    'olhos_triquiase': ('Trichiasis (eyelashes turned in)', True),
    'olhos_ectropico': ('Ectropion (lower lid turned out)', True),
    'olhos_opacidade_cornea': ('Corneal opacity', True),
    'nariz_ressecamento': ('Nasal dryness', True),
    'nariz_ferida': ('Nasal wounds', True),
    'nariz_perfuracao': ('Nasal septum perforation', True),
}


def parse_bool(v):
    s = str(v).strip().lower()
    if s in TRUE:
        return True
    if s in FALSE:
        return False
    return None


def read_tables(folder):
    tables = []
    for path in glob.glob(os.path.join(folder, '**', '*.csv'), recursive=True):
        for enc in ('utf-8-sig', 'latin-1'):
            try:
                with open(path, newline='', encoding=enc) as fh:
                    sample = fh.read(4096)
                    fh.seek(0)
                    dialect = csv.Sniffer().sniff(sample, delimiters=',;\t')
                    rows = list(csv.DictReader(fh, dialect=dialect))
                tables.append((path, [{k.strip().lower(): v for k, v in r.items() if k} for r in rows]))
                break
            except (UnicodeDecodeError, csv.Error):
                continue
    return tables


def summarise(folder):
    tables = read_tables(folder)
    face = next(((p, rows) for p, rows in tables if rows and 'olhos_fecha_sem_forca' in rows[0]), None)
    if not face:
        print('Could not find the face table (a CSV with the column olhos_fecha_sem_forca).')
        return 1
    path, rows = face
    # first evaluation per patient, both sides combined
    first_date = {}
    for r in rows:
        pid = r.get('id_ficha')
        d = r.get('data_avaliacao', '')
        if pid and (pid not in first_date or d < first_date[pid]):
            first_date[pid] = d
    per_patient = defaultdict(lambda: defaultdict(set))
    raw = defaultdict(lambda: defaultdict(int))
    for r in rows:
        pid = r.get('id_ficha')
        if not pid or r.get('data_avaliacao', '') != first_date[pid]:
            continue
        for col in FACE_SIGNS:
            if col in r:
                raw[col][str(r[col]).strip()] += 1
                b = parse_bool(r[col])
                if b is not None:
                    per_patient[pid][col].add(b)
    n = len(per_patient)
    print(f'Face table: {path}')
    print(f'Patients with a first face/eye evaluation: {n}\n')
    print(f'{"Sign":52s} {"patients":>9s} {"%":>6s}  (of those examined)')
    for col, (desc, bad) in FACE_SIGNS.items():
        examined = [pid for pid in per_patient if per_patient[pid][col]]
        present = [pid for pid in examined if bad in per_patient[pid][col]]
        if examined:
            print(f'{desc:52s} {len(present):4d}/{len(examined):<4d} {100 * len(present) / len(examined):5.1f}%')
    print('\nRaw values seen (check that True/False mean what this script assumes):')
    for col, counts in raw.items():
        print(f'  {col}: {dict(counts)}')
    return 0


if __name__ == '__main__':
    if len(sys.argv) != 2:
        print(__doc__)
        sys.exit(2)
    sys.exit(summarise(sys.argv[1]))
