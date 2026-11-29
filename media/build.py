# Builds the README pictures: hero.svg, how.svg, idea.svg.
#
#   uv run --with fonttools --with brotli python media/build.py
#
# The look (colours, fonts, animation) lives in one shared file, toolkit.py, in the TetraXP profile
# repo: https://github.com/TetraXP/TetraXP/blob/main/src/toolkit.py . KIT points at the folder that
# holds it and the three font files. This file only supplies the words and numbers, and every
# number and output line comes from the real run saved in media/demo.txt.

import os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.environ.get("KIT", os.path.join(HERE, "../../github-profile/src")))
from toolkit import hero, steps, rows

out = lambda name: os.path.join(HERE, name)

hero(out("hero.svg"), "facts", "Write each fact once.", "Find every page that", "disagrees.",
     cells=[
         (0, 0, None, [("$", "dim")]), (0, 2, 0.5, [("facts check", "type")]),
         (1, 0, 2.8, [("starting-price".ljust(17), "bone"), ("facts.json says 18", "mid")]),
         (2, 0, 3.5, [("  faq.html line 6 says 15", "red")]),
         (3, 0, 4.4, [("support-phone".ljust(17), "bone"), ("facts.json says 415 555 0134", "mid")]),
         (4, 0, 5.1, [("  about.html line 7 says 415.555.0100", "red")]),
         (5, 0, 6.2, [("3 problems found.", "red"), (" 6 statements agree.", "mid")]),
     ],
     foot="XPRMTS Studio  ·  82 tests  ·  0 dependencies", loop=13,
     alt="facts: write each fact once, find every page that disagrees. A real run on an example shop: the fact file says the starting price is 18 but the FAQ says 15; it says the phone number is 415 555 0134 but the about page says 415.555.0100. 3 problems found, 6 statements agree.")

steps(out("how.svg"), [
    ("Write", "Write the fact once.", ("type", '"value": "18"')),
    ("Read", "It reads every page.", ("page",)),
    ("List", "It lists the mismatches.", ("lines", ["faq.html ✕", "about.html ✕", "welcome.txt ✕"])),
], alt="How it works: you write the fact once in one file, it reads every page, and it lists each place that says something different.")

rows(out("idea.svg"), "One fact file", "Three places that drifted", [
    ("Stale price in the FAQ", "$15, should be $18", "cross"),
    ("Old phone number on the about page", "415.555.0100", "cross"),
    ("Old product name in an email", "Ember Glow", "cross"),
    ("Six other statements", "agree", "tick"),
], alt="One fact file and three places that drifted from it in an example shop: a stale price of 15 dollars in the FAQ where the fact says 18, an old phone number on the about page, and an old product name in an email. Six other statements agree.")
