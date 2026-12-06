# Mock eBird API

The local Effect server provides synthetic eBird v2 responses for ScrubJay. It
uses the same HTTP paths and token header as the bot's eBird client.

Start it with `pnpm --filter test-api dev`. The default port is 8080. Set
`TEST_API_PORT` to override it.

## Endpoints

- `GET /v2/data/obs/{regionCode}/recent/notable` serves California observations
  by country (`US`), state (`US-CA`), county, or fixture location ID. It requires
  `X-eBirdApiToken` with `test-api-key` or `dev-key-123`.
- `GET /v2/ref/taxonomy/ebird?fmt=json` returns a small public taxonomy fixture.
- `GET /health` checks that the server is running.

The observation route supports `back` (1–30 days, default 14), `detail`
(`simple` by default or `full`), `maxResults` (1–10,000), `hotspot`, and
`includeProvisional` (both default to false). The bot requests
`back=7&detail=full`. Dates are relative to server startup and age out of the
requested window. Repeated reads return the same rows while the snapshot and
window stay the same.

## Test checklist updates

The server starts with `baseline`. Let the bot finish bootstrap, then select
`updated` before the next poll.

```sh
curl -H 'X-eBirdApiToken: test-api-key' \
  'http://localhost:8080/v2/data/obs/US-CA/recent/notable?back=7&detail=full'

curl -X POST -H 'X-eBirdApiToken: test-api-key' \
  'http://localhost:8080/__test/snapshot/updated'
```

| Snapshot | What the bot sees |
| --- | --- |
| `baseline` | Two photo rows, one audio row, and one video row for the same species and checklist. Other rows cover a second species on that checklist, the same species on another checklist, and a presence-only report. An unreviewed report is available with `includeProvisional=true`. |
| `updated` | The baseline plus a third photo on the original checklist and a new checklist with a video. Only the new checklist should produce an alert after bootstrap. |
| `malformed` | The updated snapshot plus an evidence row with an invalid observation date. Ingest should skip that row and keep the valid media counts. |

Use the same POST endpoint with `baseline` to reset the fixture. ScrubJay
tracks delivered alerts in Postgres, so resetting the fixture alone won't
resend a previously recorded alert.
