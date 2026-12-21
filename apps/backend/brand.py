"""Stage versioned static Admin assets. Fail closed if the 2.25 bundle changes."""
from hashlib import sha256
from pathlib import Path
import re
import shutil

from english import english

base = Path("original-admin")
out = Path("qts-stage")
html = (base / "index.html").read_text(encoding="utf8")
entry = re.search(r'src="/app/assets/([\w-]+\.js)"', html)[1]
icon = Path("newsis.png")
digest = sha256()
for source in [Path("brand.py"), Path("english.py"), icon, *sorted(base.rglob("*"))]:
    if source.is_file():
        digest.update(source.read_bytes())
version = "qts-" + digest.hexdigest()[:16]
assets = out / version
shutil.copytree(base / "assets", assets, dirs_exist_ok=True)
shutil.copyfile(icon, assets / icon.name)
icon_url = f"/app/{version}/{icon.name}"


def replace_one(pattern, replacement, text):
    result, count = re.subn(pattern, replacement, text)
    if count != 1:
        raise ValueError(f"Expected one match for {pattern}, got {count}")
    return result


def logo(size):
    return (rf"\1.jsx(`img`,{{src:`{icon_url}`,alt:`NEWSIS`,"
            + "style:{borderRadius:`24%`}," + f"width:{size},height:{size}" + "})")


logos = 0
for file in assets.glob("*.js"):
    s = file.read_text(encoding="utf8")
    if file.name == entry:
        s = english(s)
        # Default to light only when Medusa has no saved theme preference.
        s = replace_one(
            r"(localStorage\?\.getItem\([\w$]+\)\|\|)`system`", r"\1`light`", s)
        s = replace_one(
            r"[\w$]+\.jsx\([\w$]+\.Item,{asChild:!0,children:[\w$]+\.jsxs\([\w$]+,{to:`https://docs\.medusajs\.com`"
            r".{1,500}?app\.menus\.user\.changelog.{1,100}?(?=[\w$]+\.jsxs\([\w$]+\.Item,{onClick:)",
            "", s)
        for size, width in [("xsmall", 24), ("small", 32)]:
            s = replace_one(
                r"([\w$]+)\.jsx\([\w$]+,{variant:`squared`,size:`" + size + r"`,fallback:[\w$]+}\)",
                logo(width), s)
    if "M238.088" in s:
        s = replace_one(
            r"([\w$]+)\.jsxs\(`svg`,{className:`rounded-\[10px\]`,viewBox:`0 0 400 400`"
            r".{1,500}M238\.088.{1,15000}?(?=\]}\)}var )", logo(48), s)
        logos += 1
    s = re.sub(r"https://medusa-public-images[^, ]+?\.png", icon_url, s)
    s = re.sub(r"\bMedusa\b", "QTS Commerce", s)
    s = s.replace('"assets/', '"' + version + '/').replace('`assets/', '`' + version + '/')
    file.write_text(s, encoding="utf8")

if logos != 1 or not (assets / entry).is_file():
    raise ValueError("Missing login logo or entry point")
# Keep fonts and other stylesheet resources in the same release as the UI.
for stylesheet in assets.glob("*.css"):
    css = stylesheet.read_text(encoding="utf8")
    stylesheet.write_text(css.replace("/app/assets/", f"/app/{version}/"), encoding="utf8")

html = replace_one('href="data:," data-placeholder-favicon', f'href="{icon_url}"', html)
html = replace_one("<head>", "<head><title>QTS Commerce</title>", html)
(out / "index.html").write_text(html.replace("/app/assets/", f"/app/{version}/"), encoding="utf8")
print(version)
