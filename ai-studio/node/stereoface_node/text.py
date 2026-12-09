from __future__ import annotations

import re

_SENT = re.compile(r"(?<=[.!?…¿¡])\s+|\n+")


def split_sentences(text: str, max_chars: int = 220) -> list[str]:
    """Divide el guion en frases (cada una se sintetiza por separado: mejor prosodia y pausas controladas).

    Une fragmentos muy cortos con el siguiente para que no suenen entrecortados y parte las frases largas por comas.
    """
    parts = [p.strip() for p in _SENT.split(text.replace("\r\n", "\n")) if p and p.strip()]
    out: list[str] = []
    for p in parts:
        if len(p) <= max_chars:
            out.append(p)
            continue
        buf = ""
        for piece in re.split(r"(?<=[,;:])\s+", p):
            if buf and len(buf) + len(piece) + 1 > max_chars:
                out.append(buf)
                buf = piece
            else:
                buf = f"{buf} {piece}".strip()
        if buf:
            out.append(buf)
    merged: list[str] = []
    for s in out:
        if merged and (len(merged[-1]) < 12 or len(s) < 6) and len(merged[-1]) + len(s) + 1 <= max_chars:
            merged[-1] = f"{merged[-1]} {s}"
        else:
            merged.append(s)
    return merged
