"""
Extract text from the local AWAW rule PDFs without any PDF library.

The PDFs ship with a text layer, so the page content streams can be inflated and
their text-showing operators (Tj / TJ / ') read directly.  This avoids depending
on pdftotext or a Python PDF package, neither of which is available here.

This is a research tool: it lets rule tables (CRT, Attrition, Winter, BRP costs,
RS08 force pools) be checked against the implementation.  The rules are GMT Games
copyright; only short snippets are quoted into the audit notes.

Limitations, stated plainly:
  * Only simple fonts with a standard/WinAnsi-ish encoding decode cleanly.
  * Text is emitted in stream order, which is usually but not always reading
    order; table columns can interleave.
  * No attempt is made to reproduce exact spacing or column layout.

Usage:
    python tools/extract_pdf_text.py                 # all PDFs
    python tools/extract_pdf_text.py Tables1.pdf     # one file
Output: tools/pdftext/<name>.txt
"""

import os
import re
import sys
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(os.path.dirname(HERE), "rules")
OUT = os.path.join(HERE, "pdftext")


def streams(doc):
    """Yield inflated content streams."""
    for m in re.finditer(rb"stream\r?\n", doc):
        start = m.end()
        end = doc.find(b"endstream", start)
        if end < 0:
            continue
        raw = doc[start:end]
        try:
            yield zlib.decompress(raw)
        except Exception:
            # some streams are stored uncompressed
            if b"Tj" in raw or b"TJ" in raw:
                yield raw


def unescape(s):
    def rep(m):
        c = m.group(1)
        if c == "n":
            return "\n"
        if c == "r":
            return "\r"
        if c == "t":
            return "\t"
        if c in "()\\":
            return c
        if c.startswith("x"):
            return "?"
        # octal escape
        try:
            return chr(int(c, 8))
        except ValueError:
            return ""
    return re.sub(r"\\([nrt()\\]|[0-7]{1,3})", rep, s)


def text_from_stream(data):
    """Pull the strings out of Tj / TJ / ' operators, in stream order."""
    parts = []
    # TJ arrays: [ (str) num (str) ... ] TJ
    for m in re.finditer(rb"\[(.*?)\]\s*TJ", data, re.S):
        body = m.group(1)
        chunk = []
        for s in re.finditer(rb"\((?:\\.|[^\\()])*\)", body):
            chunk.append(unescape(s.group(0)[1:-1].decode("latin-1")))
        # a large negative adjustment is a word gap
        for n in re.finditer(rb"(-?\d{3,})\s*(?=[\[(])", body):
            if int(n.group(1)) < -180:
                chunk.append(" ")
        parts.append("".join(chunk))
    # simple Tj
    for m in re.finditer(rb"\((?:\\.|[^\\()])*\)\s*Tj", data):
        s = re.match(rb"\((.*)\)\s*Tj", m.group(0), re.S)
        if s:
            parts.append(unescape(s.group(1).decode("latin-1")))
    # ' and " operators
    for m in re.finditer(rb"\((?:\\.|[^\\()])*\)\s*[\"']", data):
        s = re.match(rb"\((.*)\)\s*[\"']", m.group(0), re.S)
        if s:
            parts.append(unescape(s.group(1).decode("latin-1")))
    return parts


def main():
    os.makedirs(OUT, exist_ok=True)
    targets = sys.argv[1:] or sorted(os.listdir(SRC))
    made = 0
    for name in targets:
        if not name.lower().endswith(".pdf"):
            continue
        path = os.path.join(SRC, name)
        if not os.path.exists(path):
            print("missing:", name)
            continue
        doc = open(path, "rb").read()
        chunks = []
        for st in streams(doc):
            chunks.extend(text_from_stream(st))
        text = "\n".join(c for c in chunks if c.strip())
        dst = os.path.join(OUT, name.replace(".pdf", ".txt"))
        with open(dst, "w", encoding="utf-8") as fh:
            fh.write(text)
            fh.write("\n")
        print("%-34s %7d chars" % (name, len(text)))
        made += 1
    print("wrote %d files to %s" % (made, OUT))


if __name__ == "__main__":
    main()
