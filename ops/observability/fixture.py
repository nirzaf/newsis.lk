"""Synthetic data only. Decode with the pinned Loglane processors in verify.ts."""
import gzip
import sys
from pathlib import Path
from test_relay import event, ENV
from relay import config, encode

out = Path(sys.argv[1])
_, meta, _ = config(ENV)
try:
    event("PRIVATE-CANARY")
    raise AssertionError("Unexpected label accepted")
except ValueError:
    pass
for kind, data in encode([event("checkout"),event("exception",500),event("deployment")],meta,1).items():
    (out/(kind+".pb")).write_bytes(gzip.decompress(data))
