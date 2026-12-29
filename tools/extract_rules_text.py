"""
Extract plain text from the downloaded AWAW rule HTML pages.

The rules are used read-only as a research source: the extractor strips tags and
decodes entities so rule numbers, tables and worked examples can be searched.
It quotes only short snippets into the audit; the rules themselves are GMT Games
copyright and are not reproduced here.

Output: tools/rulestext/<chapter>.txt
"""

import html
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "rulesrc")
OUT = os.path.join(HERE, "rulestext")


def strip_tags(doc):
    doc = re.sub(r"(?is)<(script|style)\b.*?</\1>", " ", doc)
    # keep table cell / row boundaries readable
    doc = re.sub(r"(?i)</t[dh]>", "\t", doc)
    doc = re.sub(r"(?i)</tr>", "\n", doc)
    doc = re.sub(r"(?i)<br\s*/?>", "\n", doc)
    doc = re.sub(r"(?i)</p>", "\n", doc)
    doc = re.sub(r"<[^>]+>", " ", doc)
    doc = html.unescape(doc)
    doc = doc.replace("\u00a0", " ").replace("\u2019", "'")
    doc = doc.replace("\u2013", "-").replace("\u2014", "-")
    doc = re.sub(r"[ \t]+", " ", doc)
    doc = re.sub(r"\n\s*\n\s*\n+", "\n\n", doc)
    return doc.strip()


def main():
    os.makedirs(OUT, exist_ok=True)
    n = 0
    for name in sorted(os.listdir(SRC)):
        if not name.endswith(".htm"):
            continue
        src = os.path.join(SRC, name)
        with open(src, encoding="utf-8", errors="replace") as fh:
            doc = fh.read()
        text = strip_tags(doc)
        if len(text) < 200:
            continue
        dst = os.path.join(OUT, name.replace(".htm", ".txt"))
        with open(dst, "w", encoding="utf-8") as fh:
            fh.write(text)
            fh.write("\n")
        n += 1
    print("wrote %d text files to %s" % (n, OUT))


if __name__ == "__main__":
    main()
