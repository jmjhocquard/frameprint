"""Packs font files as WOFF2 without table transforms, which src/type/woff2.ts can read.

    python scripts/pack-fonts.py <font.ttf|otf> <out.woff2> [...more pairs]

Needs fontTools and brotli. Only the packing changes: every table keeps its bytes.
"""
import sys
from fontTools.ttLib import TTFont
from fontTools.ttLib.woff2 import WOFF2FlavorData

for source, target in zip(sys.argv[1::2], sys.argv[2::2]):
    font = TTFont(source, recalcBBoxes=False, recalcTimestamp=False, lazy=True)
    font.flavor = "woff2"
    font.flavorData = WOFF2FlavorData(transformedTables=[])
    font.save(target, reorderTables=False)
    was, now = TTFont(source, lazy=True).reader, TTFont(target, lazy=True).reader
    for tag in was.keys():
        # A signature covers the file as it was, so it cannot be kept. `head` holds its checksum.
        if tag in ("DSIG", "head"):
            continue
        assert was[tag] == now[tag], f"{source}: {tag} has changed"
