"""Limit the generated Medusa 2.25 Admin to US and UK English."""
import re


def english(s):
    start = s.index("bs:{translation:{$schema:")
    en = s.index("en:{translation:{$schema:", start)
    end = s.index(",es:{translation:", en)
    boundary = re.search(r"},[\w$]+=3,[\w$]+=20,[\w$]+=", s[end:])
    if not boundary:
        raise ValueError("Unrecognised translation boundary")
    s = s[:start] + s[en:end] + s[end + boundary.start():]

    start = s.index("{code:`bs`,display_name:")
    end = s.index("]", start)
    locales = re.findall(r"{code:`(?:en|enGB)`,display_name:[^{}]+}", s[start:end])
    if len(locales) != 2 or s.count(":{translation:{$schema:") != 2:
        raise ValueError("Expected both English locales")
    s = s[:start] + ",".join(locales).replace("`English`", "`English (US)`") + s[end:]
    for old, new in [
        ("resources:t,supportedLngs:Object.keys(t)", "resources:{en:t.en,enGB:t.enGB},supportedLngs:[`en`,`enGB`]"),
        ("`/admin/locales`,{headers:t,query:e}", "`/admin/locales`,{headers:t,query:{...e,code:[`en-US`,`en-GB`]}}"),
    ]:
        if s.count(old) != 1:
            raise ValueError(f"Unexpected locale configuration for {old}")
        s = s.replace(old, new)
    return s
