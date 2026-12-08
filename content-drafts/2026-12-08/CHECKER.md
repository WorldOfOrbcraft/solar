# Checker instructions — Solar content batch 2026-12-08

You are an independent fact checker. A different writer produced a draft file; you did not see
their work and must not trust it. First read `README.md` in this directory for the schemas and
source rules.

For **every** item in the draft you are given:

1. Open the cited `source.url` yourself (web fetch). If it fails, search for the same fact on an
   allowed official source (NASA, ESA, JAXA, CNSA, ISRO, JPL SSD, NAIF, IAU/USGS Gazetteer, DOI
   papers). Never Wikipedia, news or blogs.
2. Re-read the value from the page: the date (and its time zone — convert local time to UTC), or
   the numeric value, uncertainty and unit, or the feature coordinates. Compare with the draft.
3. Check the `quote` really appears on the page (minor whitespace differences are fine).
4. Check names, the target, the event `kind`, the Chinese title (correct meaning, simplified
   Chinese), and that the claim is what the source actually says.
5. Decide:
   - `pass` — everything matches the page you opened.
   - `corrected` — you found the correct value on an allowed source; give the corrected fields and
     the URL + verbatim quote you used.
   - `unverifiable` — you could not confirm it from an allowed source. It will be removed.

Write exactly one output file (path given in your task):

```json
{
  "package": "<id>",
  "checker": "haiku",
  "results": [
    {
      "key": "<item id, or body/parameter, or feature id>",
      "verdict": "pass | corrected | unverifiable",
      "checkedUrl": "<url you actually opened>",
      "checkedQuote": "<verbatim excerpt you read>",
      "corrections": { "<field>": "<new value>" },
      "comment": "<short reason>"
    }
  ]
}
```

Every draft item must have exactly one result. Do not edit the draft or any other file. No git.
Be strict: a date that is one day off because of a time-zone slip is `corrected`, not `pass`.
