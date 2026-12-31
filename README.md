# facts

Check prices, shipping times and phone numbers across files and web pages. Define the expected values and regular expressions in `facts.json`. The CLI shows where the copy disagrees and flags retired wording.

## Run the shop example

Use Node.js 20 or newer. The CLI has no runtime dependencies.

```sh
git clone https://github.com/TetraXP/facts.git
cd facts
node bin/facts.mjs check --config examples/shop/facts.json --offline
```

The [example shop](examples/shop) deliberately fails three checks (exit code 1). The FAQ lists `$15` instead of `$18`, the About page gives the wrong phone number and the welcome email still calls the candle Ember Glow.

```text
starting-price  (facts.json says: "18")
  faq.html line 6 says "15", but facts.json says "18".
    "Our candles start at $15, and a gift set costs more."
```

## Check another project

From the project root, run `npx --yes github:TetraXP/facts init` to create a sample `facts.json`. Edit the rules, then run `npx --yes github:TetraXP/facts check --offline`. Pin a reviewed commit in CI with `github:TetraXP/facts#<commit>`.

This rule checks shipping times in pages and email templates. It also requires `faq.html` to state the shipping time.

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

- Give each rule a unique `name`. Use `find` for a pattern or list of patterns. The first participating capture group supplies the value to compare. If several patterns capture a value at the same position, the longest capture wins. Use `(?:...)` for alternatives outside the value.
- Patterns ignore case unless `case_sensitive` is true. A space matches runs of whitespace, including line breaks.
- Use `never` for patterns that must be absent. Use `must_appear_in` for required file globs or configured URLs. A required file can be outside the `files` globs.
- `normalize` accepts `text`, `number` or `digits`. JSON numbers default to `number` (`$1,250.00` equals `1250`). Strings default to `text`, which ignores case, extra whitespace and differences between curly and straight quotes. For phone numbers, `digits` strips non-digits and drops a leading 1 from an 11-digit number.

The shipping pattern misses “ships in three days”. A rule with `find` and no required sources warns if all its patterns miss. A missing statement in a required file is an error.

## Sources

By default, the CLI reads Markdown, HTML and plain text. Use `files` to select paths and `ignore` to exclude them. The CLI skips symlinks, `.git`, `node_modules` and the active config file. Binary files and files over 5 MB produce warnings. Local text falls back from UTF-8 to Windows-1252.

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

In CI, check the exit code. With warnings alone, `--strict` exits with code 1 even though the JSON reports `"ok": true`.

Run `npm test` from the checkout. URL tests use a loopback HTTP server.

[MIT](LICENSE)
