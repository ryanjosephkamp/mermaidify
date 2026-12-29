"""Both sets of letters in one bank, Didi's counted twice: python bank_all.py data/bank_uji.pkl data/bank_didi.pkl data/bank_all.pkl"""
import pickle, sys
uji, didi = (pickle.load(open(f, "rb")) for f in sys.argv[1:3]); out = dict(didi); out.update({f"{w}#2": v for w, v in didi.items()}); out.update(uji)
pickle.dump(out, open(sys.argv[3], "wb")); print(len(out), "writers")
