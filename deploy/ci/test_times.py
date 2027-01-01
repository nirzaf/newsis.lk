"""Print only file names and timings from Vitest and Playwright, never test data."""

import json
import os
from pathlib import Path
import re
import sys


def timings(report):
    for suite in report.get("testResults", []):
        for test in suite["assertionResults"]:
            yield suite["name"], test.get("duration") or 0
    for suite in report.get("suites", []):
        yield from timings(suite)
    for spec in report.get("specs", []):
        for test in spec["tests"]:
            for result in test["results"]:
                yield spec["file"], result["duration"]


if __name__ == "__main__":
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as out:
        print("### Slowest individual tests per file (seconds)\n", file=out)
        for arg in sys.argv[1:]:
            files = {}
            for path, ms in timings(json.loads(Path(arg).read_text())):
                name = re.sub("[^A-Za-z0-9._-]", "_", Path(path).name)
                files[name] = max(ms, files.get(name, 0))
            print(f"**{Path(arg).stem}**\n", file=out)
            for name in sorted(files, key=files.get, reverse=True)[:10]:
                print(f"- {name} · {files[name] / 1000:.2f}", file=out)
            print(file=out)
