"""Fit a local CPU genre/subgenre classifier from approved audio-feature examples.

Corpus JSON fields: labels, features, rightsCleared:true, and tracks containing
label, group, approved:true, split=train|holdout, and a map of numeric features.
A group is an independent artist/production family and may not cross splits.
No downloads, media ingestion, model inference service, or automatic promotion.
"""
import argparse
import json
import os
import re
import sys

import numpy as np

try:
    from .music_intelligence_vnext import FEATURES, _local
except ImportError:
    from music_intelligence_vnext import FEATURES, _local

label_re = re.compile(r"[A-Za-z0-9 &/\-]{1,50}\Z")
group_re = re.compile(r"[a-zA-Z0-9_-]{1,80}\Z")


def fit(corpus, revision):
    if not isinstance(corpus,dict) or corpus.get("rightsCleared") is not True or not isinstance(revision,str) or not group_re.fullmatch(revision):
        raise ValueError("Use only a reviewed, rights-cleared corpus and safe revision")
    labels, features, tracks = [corpus[k] for k in ("labels","features","tracks")]
    if (not isinstance(labels,list) or not 2 <= len(labels) <= 30 or
        any(not isinstance(l,str) or not l.strip() or not label_re.fullmatch(l) for l in labels) or len(set(labels))!=len(labels) or
        not isinstance(features,list) or not features or any(f not in FEATURES for f in features) or len(set(features))!=len(features) or
        not isinstance(tracks,list) or len(tracks)>8000):
        raise ValueError("Invalid labels, audio features or dataset size")
    rows={k:[] for k in ("train","holdout")}
    groups={}
    identities=set()
    for t in tracks:
        split=t["split"]
        group=t["group"]
        track=t["trackFingerprint"]
        if (t.get("approved") is not True or split not in rows or t.get("label") not in labels or
            not isinstance(group,str) or not group_re.fullmatch(group) or
            not isinstance(track,str) or not re.fullmatch(r"[a-f0-9]{64}",track) or track in identities):
            raise ValueError("Invalid approval, label, unique fingerprint or group")
        if group in groups and groups[group]!=split:
            raise ValueError("Artist or production group crosses holdout boundary")
        groups[group]=split;identities.add(track)
        vals=[t["features"][k] for k in features]
        if any(type(v) not in (float,int) or not np.isfinite(v) or abs(v)>100000 for v in vals):
            raise ValueError("Out-of-bounds extracted feature")
        rows[split].append((vals,labels.index(t["label"]),group))
    def arrays(split,n,artists):
        part=rows[split]
        for k in range(len(labels)):
            subset=[x for x in part if x[1]==k]
            if len(subset)<n or len(set(x[2] for x in subset))<artists:
                raise ValueError("Each class needs enough tracks and distinct groups in both splits")
        return np.asarray([x[0] for x in part]),np.array([x[1] for x in part])
    train,y=arrays("train",10,3)
    held,z=arrays("holdout",5,2)
    center=np.mean(train,axis=0)
    scale=np.maximum(np.std(train,axis=0),1e-6)
    a=(train-center)/scale
    b=(held-center)/scale
    true=np.eye(len(labels))[y]
    weights=np.zeros((len(labels),len(features)))
    bias=np.zeros(len(labels))
    def distribution(x):
        logit=x@weights.T+bias
        p=np.exp(np.clip(logit-logit.max(axis=1,keepdims=True),-745,0))
        return p/p.sum(axis=1,keepdims=True)
    for _ in range(700):
        error=(distribution(a)-true)
        weights-=.06*((error.T@a)/len(a)+.015*weights)
        bias-=.06*np.mean(error,axis=0)
    pred=np.argmax(distribution(b),axis=1)
    f1=[]
    for k in range(len(labels)):
        tp=np.sum((pred==k)&(z==k))
        f1.append(float(2*tp/max(1,int(np.sum(pred==k)+np.sum(z==k)))))
    macro=float(np.mean(f1))
    if macro < .50:
        raise ValueError("Held-out macro F1 below .50; no local model exported")
    return {"schemaVersion":1,"revision":revision,"labels":labels,"features":features,
            "weights":weights.tolist(),"bias":bias.tolist(),"mean":center.tolist(),"scale":scale.tolist(),
            "evaluation":{"heldOutMacroF1":round(macro,4),"holdoutCount":len(z),"trainCount":len(y),"groupSeparated":True,
                          "perClassF1":dict(zip(labels,[round(x,4) for x in f1])),"trainingMethod":"cpu-l2-multinomial"}}


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--manifest",required=True)
    p.add_argument("--revision",required=True)
    p.add_argument("--output",required=True)
    a=p.parse_args()
    try:
        with _local(a.manifest,16*1024**2) as f:
            corpus=json.load(f)
        model=fit(corpus,a.revision)
        fd=os.open(a.output,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
        with os.fdopen(fd,"w",encoding="utf-8") as out:
            json.dump(model,out,indent=2,allow_nan=False)
        print("Candidate written; promotion still requires an operator review.")
    except (OSError,ValueError,ArithmeticError,KeyError,TypeError,RecursionError):
        p.exit(2,"No model exported: verify the private dataset, holdout quality, and destination.\n")


if __name__=="__main__":
    main()
