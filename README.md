# facts

Check prices, shipping times, phone numbers and other repeated values across files and web pages. Each rule pairs a value with a regular expression that captures it. Reports include the source line and surrounding text.

## Run the shop example

Use Node.js 20 or newer. The CLI has no runtime dependencies.

```sh
git clone https://github.com/TetraXP/facts.git
cd facts
node bin/facts.mjs check --config examples/shop/facts.json --offline
```

The [shop fixture](examples/shop) exits with code 1. The FAQ lists an old price, the contact page has a different number and the welcome email still uses a retired product name.

```text
starting-price  (facts.json says: "18")
  faq.html line 6 says "15", but facts.json says "18".
    "Our candles start at $15, and a gift set costs more."
```

## Check another project

From the project root, run `npx --yes github:TetraXP/facts init` to create a sample `facts.json`. Edit the rules, then run `npx --yes github:TetraXP/facts check --offline`. Pin a reviewed commit in CI with `github:TetraXP/facts#<commit>`.

For example, this rule checks shipping times in pages and email templates. The FAQ must include the shipping time.

```json
{
  "files": ["**/*.html", "emails/**/*.txt"],
  "facts": [
    {
      "name": "shipping-days",
      "value": 3,
      "find": "ships? within (\\d+) business days",
      "must_appear_in": ["faq.html"]
    }
  ]
}
```

Paths are relative to the config file. Comments and trailing commas are allowed. Unknown settings fail validation.

## Rules

- Give each rule a unique `name`. Use `find` for a pattern or list of patterns. The first participating capture group supplies the value to compare. Use `(?:...)` for alternatives outside the value.
- Matching ignores case unless `case_sensitive` is true. A space in a pattern matches runs of whitespace, including line breaks.
- Use `never` for patterns that must be absent. Use `must_appear_in` for required file globs or configured URLs. A required file can be outside the `files` globs.
- `normalize` accepts `text`, `number` or `digits`. Text normalizes curly quotes. Numbers accept thousands commas and trailing decimal zeros. Digits ignore punctuation and drop a leading 1 from an 11-digit number. JSON numbers default to `number`, strings to `text`.

A rule only covers wording its patterns match. The shipping rule above misses “ships in three days”. A pattern with no matches can produce a warning. Use `--strict` to fail on warnings.

## Sources

By default, the CLI reads Markdown, HTML and plain text. Use `files` to select paths and `ignore` to exclude them. The walker skips symlinks, `.git`, `node_modules` and `facts.json`. Binary files and files over 5 MB produce warnings. Local text falls back from UTF-8 to Windows-1252.

HTML checks skip attributes, scripts, styles and template blocks. Markdown checks strip common formatting but can still match code and link targets. Add templates explicitly, for example `"files": ["theme/**/*.liquid"]`. Template logic is stripped and output expressions stay literal. The CLI never renders the page.

Only use trusted configs and URLs. The optional `urls` list follows redirects and reads the server response, with up to three requests at a time, 10 seconds and 5 MB per page. Use `--offline` to skip remote pages.

## Automation

```sh
facts check --config facts.json --offline --strict --json
```

Use the `facts` command after `npm link` in the checkout, or substitute `node bin/facts.mjs`. The default command is `check`. JSON output contains `ok`, `summary`, `problems` and `warnings`. Problem types are `different`, `forbidden`, `missing` and `unreadable`.

| Exit | Meaning |
| --- | --- |
| 0 | Checks passed |
| 1 | A problem was found, or `--strict` encountered a warning |
| 2 | Invalid configuration, bad arguments or a runtime error |

Use the exit code for CI. A warning alone can leave `ok` true under `--strict`.

Run `npm test` from the checkout. URL tests use a loopback HTTP server.

[MIT](LICENSE)
