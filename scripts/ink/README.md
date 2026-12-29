# The ink networks

Four small networks read ink on the Draw page. This folder holds their arithmetic, `net.as.ts`, which `build.sh`
compiles to `public/ink/net.v1.wasm`, and the scripts that made their data and trained them. `src/ink/` runs them.

| File in `public/ink/` | What it does |
| --- | --- |
| `sorter.v1.bin` | Says of each stroke whether it is an outline, a line, writing, or part of a drawing of a thing |
| `doodle.v1.bin` | The same, for a sheet of doodles and words with no diagram on it |
| `letters.v1.bin` | Reads a row of writing: how likely each letter is, at each step along it |
| `things.v1.bin` | Names a drawing as one of 335 things |
| `words.v1.txt` | 39,293 words, with how common each is, for the search that turns letters into names |

Each network takes strokes, not pictures. The dense layers are kept as whole numbers from -127 to 127.

## Data

All three sets of drawings are used under the
[Creative Commons Attribution 4.0 International license](https://creativecommons.org/licenses/by/4.0/).

- **The Didi dataset**, by Google LLC: [google-research/didi_dataset](https://github.com/google-research/google-research/tree/master/didi_dataset).
  Flowcharts with their names written in, from the `train` split. The `test` split is used only to score.
- **Quick, Draw!**, by Google LLC: [googlecreativelab/quickdraw-dataset](https://github.com/googlecreativelab/quickdraw-dataset).
  The simplified drawings.
- **UJI Pen Characters, version 2**, by F. Prat, M. J. Castro, D. Llorens, A. Marzal, and J. M. Vilar:
  [UCI Machine Learning Repository](https://archive.ics.uci.edu/dataset/177/uji+pen+characters+version+2). Single
  letters by 60 writers.

The changes from the datasets: ink is scaled and its points are thinned; letters are set side by side to write words;
and drawings of things are placed in flowcharts.

The word list is made from **SCOWL**, by Kevin Atkinson, through the npm package `wordlist-english`. Its notice is
`SCOWL-COPYRIGHT.txt`, here and beside the list.

## Making them again

It needs Python with NumPy and PyTorch on a Mac with Apple silicon, or a change of `mps` to another device. Put the
sets in `raw/didi/`, `raw/qd/`, and `raw/uji/`, and the package in `words/package/`, then:

```sh
python prep_didi.py raw/didi/text.ndjson data/didi0.jsonl       # names, shapes, and lines told apart
python prep_uji.py raw/uji/ujipenchars2.txt data/uji.json
python prep_things.py raw/qd data/things.npz
python lexicon.py ../../public/ink/words.v1.txt

python train_things.py data/things.npz things.pt 10             # things

python bank_uji.py                                              # writing: first on words made of UJI's letters
python compose.py data/bank_uji.pkl data/c1.npz 90000 1
python didi_words.py
python train_words.py w1.pt 5 data/c1.npz data/dw 1
python bank_didi.py w1.pt data/bank_didi.pkl                    # then on words made of Didi's letters too
python bank_all.py data/bank_uji.pkl data/bank_didi.pkl data/bank_all.pkl
python compose.py data/bank_all.pkl data/c2.npz 130000 21
python compose.py data/bank_all.pkl data/c3.npz 130000 22
python train_words.py w2.pt 5 data/c2.npz,data/c3.npz data/dw 4 --from w1.pt

node gen_plain.ts                                               # the two sorters: whole flowcharts, 14,000 a file
python prep_sort.py data/s1.npz 14000 1                         # and the same for s2, s3, and s4
python prep_sort.py data/s_test.npz 4000 99 test
python prep_lone.py data/lone1.npz 9000 1                       # and pages with little on them
python prep_lone.py data/lone2.npz 9000 2
python prep_lone.py data/lone_test.npz 1500 99 test
python train_sort.py sort.pt 5000                               # the one for diagrams
python train_sort.py doodle.pt 3000 sort.pt data/lone1.npz,data/lone2.npz

python export.py sort.pt ../../public/ink/sorter.v1.bin         # and the same for the other two
```

`didi_words.py` keeps 24 names out of training altogether (`data/held.json`, a list of names to hold out), to see how
well new names are read. `named_cases.py` makes `test/didi/named.json.gz`, and `scripts/measure-named.ts` scores the
whole reader on it.
