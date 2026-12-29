"""The word list the page leans on when writing is hard to read: python lexicon.py out.txt

Lowercase words in order, each as how many letters it shares with the one before (a letter, a = 0), the rest, and how
common it is (1 to 4, 1 the most). Common words are SCOWL's sizes 10, 20, and 35; the words of diagrams and software
are listed here.
"""
import json, sys, re
b = "words/package/"; L = {}
def put(w, t):
    w = w.lower()
    if re.fullmatch(r"[a-z]+('[a-z]+)?", w) and len(w) > 1 or w in ("a", "i"): L[w] = min(L.get(w, 9), t)
for size, tier in ((10, 2), (20, 3), (35, 4)):
    for kind in ("english", "american"):
        for w in json.load(open(f"{b}{kind}-words-{size}.json")): put(w, tier)
TOP = """yes no start end stop begin done go back next ok okay error fail failed pass success retry login logout signup signin submit
cancel save load open close edit delete add remove update create new old send receive read write input output process decision data user
users customer order orders payment pay cart checkout ship shipping delivery deliver invoice receipt refund return email message
notify alert log server client browser app api database db cache queue worker job task test tests build deploy release review approve approved reject
rejected merge commit push pull branch code request response route router service gateway auth token session password account profile
settings config file files folder image images video audio text table list item items search filter sort select model train predict
validate valid invalid check parse render page home menu button form plan design draft publish idea research prototype launch
ready wait waiting running paused idle active inactive on off true false if else then loop each while yes maybe hello world hi
website web phone mobile desktop team manager boss sales support marketing finance budget meeting call lunch dinner coffee tea sleep
eat work play study school home shop store buy sell money bank tax taxes house car bus train plane walk run bike rain sun snow
cat dog fish bird tree water fire air earth red green blue yellow black white orange purple pink brown gray grey gold silver
monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december
first second third last left right up down top bottom north south east west big small high low hot cold good bad fast slow
question answer problem solution result results report chart graph map diagram flowchart mermaid sketch draw write name number date time""".split()
TECH = """url uri http https json xml html css sql csv pdf png svg mmd api sdk cli gui ui ux db id ip dns cdn vpn ssl tls ssh ftp smtp jwt oauth sso mfa otp
github gitlab git npm docker kubernetes postgres mysql redis kafka mongodb nginx apache linux macos ios android webhook webhooks backend frontend
microservice middleware localhost repo repos readme regex async await boolean enum struct int str len args params param init auth admin login logout signup
signin username timeout callback endpoint endpoints payload metadata timestamp dataset datasets preprocess dropdown popup navbar sidebar checkbox tooltip
onboarding dashboard analytics chatbot ai ml llm gpu cpu ram ssd usb wifi bluetooth qa ci cd kpi okr crm erp roi faq todo asap eta fyi tbd wip mvp poc
devops saas rollback hotfix autoscale loadbalancer balancer firewall proxy hash encrypt decrypt serialize deserialize upsert dedupe tokenize embeddings embedding
inference classifier uploader downloader scheduler cron daemon mutex semaphore pubsub grpc rest graphql websocket websockets""".split()
for w in TOP: put(w, 1)
for w in TECH: put(w, 2 if w not in L else L[w])
for n in json.load(open("data/names.json")) if len(sys.argv) > 2 else []: [put(w, 2) for w in n.split()]
import numpy as np
for n in np.load("data/things.npz")["names"]: [put(w, min(3, L.get(w, 3))) for w in str(n).replace("-", " ").split()]
W, was, out = sorted(L), "", []
for w in W:
    k = 0
    while k < min(len(w), len(was), 25) and w[k] == was[k]: k += 1
    out.append(chr(97 + k) + w[k:] + str(L[w])); was = w
open(sys.argv[1], "w").write("".join(out)); print(len(W), "words", {t: sum(v == t for v in L.values()) for t in (1, 2, 3, 4)})
