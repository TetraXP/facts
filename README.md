<img src="media/hero.svg" width="100%" alt="facts: write each fact once, find every page that disagrees. A real run on an example shop: the fact file says the starting price is 18 but the FAQ says 15; it says the phone number is 415 555 0134 but the about page says 415.555.0100. 3 problems found, 6 statements agree.">

# facts

Write each true fact about your business once: a price, a phone number, an edition size, a shipping time. facts then reads your pages, docs and emails and lists every place that says something different.

Made by [XPRMTS Studio](https://xprmts.studio), where it checks the [xprmts.com](https://xprmts.com) shop theme: 165 template files against seven rulings on returns, shipping times and names.

## Try it

You need [Node.js](https://nodejs.org) 20 or newer. In a terminal:

```
git clone https://github.com/TetraXP/facts
cd facts/examples/shop
node ../../bin/facts.mjs check
```

`examples/shop` is an invented candle shop with three mistakes planted in it. This is the real output:

```
facts: 4 facts checked against 4 sources.

starting-price  (facts.json says: "18")
  faq.html line 6 says "15", but facts.json says "18".
    "Our candles start at $15, and a gift set costs more."

support-phone  (facts.json says: "415 555 0134")
  about.html line 7 says "415.555.0100", but facts.json says "415 555 0134".
    "Phone: 415.555.0100"

old-product-name
  emails/welcome.txt line 5 uses wording this fact forbids: "Ember Glow".
    "New this season: Ember Glow, our cedar and smoke candle."

3 problems found (2 different, 1 forbidden). 6 statements agree. 0 warnings.
```

The command exits with code 1 because something differs. Fix the three files and it prints `All clear` and exits with 0.

**For your own project, with nothing to clone.** In your project's folder:

```
npx --yes github:TetraXP/facts init
```

That writes a small `facts.json` with comments. Edit the facts, then run:

```
npx --yes github:TetraXP/facts check
```

`npx` comes with Node.js. It fetches this tool from GitHub and runs it, and puts nothing in your project. If you cloned the repository instead, `node /path/to/facts/bin/facts.mjs check` does the same.

## How it works

<img src="media/how.svg" width="100%" alt="How it works: you write the fact once in one file, it reads every page, and it lists each place that says something different.">

1. **You write each fact once.** In `facts.json`, give the fact a name, its true value, and a pattern that finds the places that state it.
2. **It reads everything.** Your local files, plus any web pages you list. Web pages are reduced to the text a visitor sees.
3. **It lists what differs.** Each mismatch gets a file, a line, the sentence around it, what it says and what you said.

## One fact, written once

<img src="media/idea.svg" width="100%" alt="One fact file and three places that drifted from it in an example shop: a stale price of 15 dollars in the FAQ where the fact says 18, an old phone number on the about page, and an old product name in an email. Six other statements agree.">

Here is a whole fact:

```json
{
  "name": "starting-price",
  "value": "18",
  "normalize": "number",
  "find": "candles? (?:start|begin|are) (?:at |from )?\\$(\\d(?:[\\d,]*\\d)?(?:\\.\\d+)?[a-z]*)"
}
```

The `find` pattern is a regular expression with one pair of brackets, called a capture group. Wherever the pattern matches, the text inside the brackets must equal `value`. Here, "candles start at $15" is a match, and `15` is not `18`, so it is reported. A space in a pattern matches any run of spaces, tabs and line breaks, so a sentence that wraps onto the next line still matches. The pattern above also catches `$18.50`, `$1,800` and `$18k` as different from `18`.

Three more things you can say about a fact:

- **`normalize`** decides what counts as equal. `"text"` (the default) ignores case and extra spaces. `"number"` ignores a leading `$`, `€`, `£` or `¥`, thousands commas and trailing zeros, so `$1,250.00` equals `1250` and `.5` equals `0.5`. A comma counts as a thousands separator only when exactly three digits follow it, so `12,00` is not `1200`. `"digits"` keeps only digits, so `(415) 555-0134`, `415.555.0134` and `+1 415 555 0134` are one phone number. For this, an 11-digit number that starts with 1 (the US country code) equals its 10-digit form. If the `value` in your facts file is a JSON number such as `18.50`, `"number"` is used unless you say otherwise.
- **`never`** lists wording that must not appear anywhere, such as an old product name.
- **`must_appear_in`** lists files that must state the fact at least once. The file `facts init` writes leaves it out, so the first run works in any folder. Add it when you want that rule.

A pattern that finds nothing anywhere is not a pass. facts prints a warning for it, because the usual cause is that someone reworded the sentence and the pattern no longer fits. Add `--strict` to make that warning fail the run.

## Words used here

- **Fact:** one thing that is true and may be repeated in many places, such as a price.
- **Pattern, or regular expression:** a short code that describes text to find. `\d+` means "one or more digits".
- **Capture group:** the part of a pattern in round brackets. facts compares the text it captures with the value.
- **Normalise:** make two spellings comparable before checking them, for example by dropping spaces and dashes from a phone number.
- **Glob:** a file-name pattern. `**/*.md` means "every `.md` file in any folder".
- **Exit code:** the number a command leaves behind when it ends. 0 means success, anything else means a problem. Scripts and GitHub use it.
- **CI:** a service that runs your checks automatically on every push.

## For developers

### Commands

```
facts check [--config facts.json] [--json] [--offline] [--strict]
facts init [path]
facts --help | --version
```

`check` is the default command. Exit codes: 0 everything agrees, 1 something differs (or, with `--strict`, a warning was raised), 2 the tool could not run (bad config, missing file). When it cannot run, it prints one plain sentence to stderr that names the fact and says what to fix.

### facts.json

Comments (`//` and `/* */`) and trailing commas are allowed. Remember that a backslash in a pattern is written twice in JSON: `\\d`, `\\$`.

| Setting | Meaning |
|---|---|
| `files` | Globs of local files to read, relative to `facts.json`. Default: every `.md`, `.markdown`, `.html`, `.htm` and `.txt` file. |
| `ignore` | Globs to leave out. A bare name (`drafts`), a name with a slash (`drafts/`) and a leading slash (`/old/**`) all work. `.git`, `node_modules` and `facts.json` are always left out. |
| `urls` | Pages to fetch and read. Nothing is fetched when the list is empty or when you pass `--offline`. |
| `facts[].name` | A short unique name. |
| `facts[].value` | The true value, as text or a number. |
| `facts[].find` | A pattern or a list of patterns. Each needs at least one capture group. When a pattern has several groups, the first one that matched is used. |
| `facts[].never` | A pattern or list of patterns that must match nowhere. |
| `facts[].must_appear_in` | Globs (or listed URLs) that must each state the fact at least once. These files are read even if `files` does not list them. |
| `facts[].normalize` | `text` (default), `number` or `digits`. A `value` written as a JSON number defaults to `number`. `text` also treats curly quotes as straight ones. |
| `facts[].case_sensitive` | `true` to match case. Patterns ignore case by default. Anything but `true` or `false` is an error. |

A misspelt setting name is an error, not a silent no-op.

### How files are read

- HTML (`.html`, `.htm`, or anything that starts like a web page) is reduced to visible text first. Comments, `<script>`, `<style>` and `<template>` blocks and all tags are dropped, so attribute values (`alt`, `title`, `content`) are ignored. Entities such as `&amp;`, `&#36;` and the Latin-1 names (`&eacute;`, `&nbsp`, with or without the closing semicolon) are decoded once. Tags that are not block-level, including `<font>` and custom elements, do not break a sentence.
- Template files (`.liquid`, `.njk`, `.twig`, `.jinja`, `.j2`) are read the way a visitor sees the page: comment blocks (`{% comment %}`, `{% # note %}`, `{# note #}`), logic tags (`{% if %}`) and `{% javascript %}`, `{% stylesheet %}` and `{% style %}` blocks are dropped, then the HTML around them is reduced like any web page. Output tags such as `{{ price }}` stay as written. List these files in `files`, for example `"theme/**/*.liquid"`: they are not read by default.
- Markdown (`.md`, `.markdown`) is read the way a reader sees it: `**bold**`, `*italic*`, backticks, `\$` escapes and inline HTML tags are removed before matching.
- Text is read as UTF-8. If a file is not valid UTF-8, it is read as Windows-1252 and a warning names the file. For web pages, the `charset` in the Content-Type header is used.
- A file that cannot be opened (for example, no permission) is reported as unreadable and the run exits with 1.
- Terminal control codes inside a page are removed, so a page cannot change what your terminal shows.
- Removed markup keeps its line breaks, so the line number in a report is the line in your file.
- Files over 5 MB and files that are not text are skipped with a warning.
- Symbolic links are not followed.

### Web pages

Pages are fetched three at a time, with a 10 second limit each, up to 5 MB, following redirects. The user agent is `facts-check/1.0 (consistency checker; reads only pages its owner listed)`. A page that cannot be read (error status, timeout, not text) is reported as a problem and makes the run exit with 1, so a down site cannot look like a pass. The check reads the HTML the server sends. Text that a script adds in the browser is not seen.

### JSON output

`--json` prints `{ ok, summary, problems, warnings }`. Each problem has `type` (`different`, `forbidden`, `missing` or `unreadable`), `fact`, `source`, `line`, `found`, `expected` and `sentence`.

### Run it on every push (GitHub Actions)

Put `facts.json` in your repository and add `.github/workflows/facts.yml`:

```yaml
name: facts
on: [push, pull_request]
jobs:
  facts:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with:
          node-version: 24
      - run: git clone --depth 1 https://github.com/TetraXP/facts /tmp/facts
      - run: node /tmp/facts/bin/facts.mjs check --offline
```

Drop `--offline` to fetch the pages listed under `urls` as well. A red cross on the commit means a statement disagrees with `facts.json`. Open the failed run to read the report.

### Tests

```
npm test
```

92 tests, no network and no install step. They build invented folders, start a local web server on a random port for the URL tests, and cover stale values, normalising, `never`, `must_appear_in`, HTML, Markdown and template tricks (scripts, styles, comments, attributes, entities, wrapped lines, Liquid comment blocks), file encodings, bad patterns, slow inputs and the exit codes. They were run on Node 24.

## What it does not do

- **It only finds statements your patterns describe.** If a page says "from eighteen dollars" and your pattern wants digits, that page is invisible to it.
- **It cannot understand meaning.** It compares the captured text with the value. "Candles start at $15 in the sale" is reported even if the sale is real. Keep patterns narrow, and word the sentence so that it is true in one place only.
- **A fact stated in an image, a PDF or a video is invisible to it.** So is text a script adds after the page loads, and values that only sit in `<meta>` tags, structured data (JSON-LD) or `alt` text.
- **A pattern that matches nothing does not fail the run**, unless you pass `--strict` or use `must_appear_in`. It prints a warning.
- **It does not guess European number formats.** `1.200,00` is compared as written, so it differs from `1200`. A number with a suffix such as `18k` is reported, not converted.
- **It reads a page's encoding only from the HTTP header.** A `<meta charset>` tag inside a page is ignored, and a local file is UTF-8 or else Windows-1252.
- **Markdown links, tables and code blocks are read as plain text.** Only marks and inline HTML are removed, so a fact inside a link address is not special.
- **Tags with more than 2000 characters of attributes are left in the text.** The limit keeps broken pages from making the check slow.
- **Entities beyond the common ones and the Latin-1 names are left as written.**
- **The `digits` rule for a leading 1 is a US rule.** An 11-digit number that starts with 1 equals its 10-digit form, whatever it is used for.
- **It does not read email files.** Save the message as plain text first. An `.eml` file can be listed under `files`, but encoded parts (such as quoted-printable) are read as they are.
- **The sentence shown is a guess.** It stops at full stops, blank lines, block tags, headings and list items, so abbreviations such as "Dr." can cut it short.
- **It has not been run on Node 20.** The code uses only features that Node 20 has, and the CI file tests both 20 and 24, but only 24 was run here.

## Licence

[MIT](LICENSE). Use it, change it, ship it.
