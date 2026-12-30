# Archived preview artwork. The current README uses plain text examples.
# Set KIT to TetraXP/TetraXP's src directory and FONTS to the local font directory.
# uv run --with fonttools --with brotli python media/build.py

import os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.environ.get("KIT", os.path.join(HERE, "../../github-profile/src")))
from toolkit import hero, steps, rows

out = lambda name: os.path.join(HERE, name)

hero(out("hero.svg"), "facts", "Shop copy check", "Expected $18,", "found $15.",
     cells=[
         (0, 0, None, [("$", "dim")]), (0, 2, 0.5, [("facts check", "type")]),
         (1, 0, 2.8, [("starting-price".ljust(17), "bone"), ("facts.json says 18", "mid")]),
         (2, 0, 3.5, [("  faq.html line 6 says 15", "red")]),
         (3, 0, 4.4, [("support-phone".ljust(17), "bone"), ("facts.json says 415 555 0134", "mid")]),
         (4, 0, 5.1, [("  about.html line 7 says 415.555.0100", "red")]),
         (5, 0, 6.2, [("3 problems found.", "red"), (" 6 statements agree.", "mid")]),
     ],
     foot="XPRMTS Studio  ·  Node.js  ·  shop fixture", loop=13,
     alt="The FAQ lists $15 instead of $18. The contact page also has an old phone number. The shop fixture reports three problems.")

steps(out("how.svg"), [
    ("Write", "Set the price.", ("type", '"value": "18"')),
    ("Read", "Read the shop files.", ("page",)),
    ("List", "Report differences.", ("lines", ["faq.html ✕", "about.html ✕", "welcome.txt ✕"])),
], alt="The example checks the FAQ, contact page and welcome email against facts.json.")

rows(out("idea.svg"), "One fact file", "Three mismatches", [
    ("Stale price in the FAQ", "$15, should be $18", "cross"),
    ("Old phone number on the about page", "415.555.0100", "cross"),
    ("Old product name in an email", "Ember Glow", "cross"),
    ("Six other statements", "agree", "tick"),
], alt="The FAQ price, contact number and product name are stale. Six statements match.")
