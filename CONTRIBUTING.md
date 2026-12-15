# Contributing

Node 20+ and Chrome, Edge or Chromium. Nothing to install.

```bash
npm test
npm run demo        # the example site, at http://localhost:4173
node skills/screentrail/scripts/screentrail.mjs --root examples/kiln capture
node skills/screentrail/scripts/screentrail.mjs --root examples/kiln open
```

- **No dependencies.** People run this inside their own projects, so it uses only Node and an installed browser.
- **Adding a framework:** add one entry to `FRAMEWORKS` in `skills/screentrail/scripts/lib/routes.mjs` and one case to `tests/scan.test.mjs`.
- **Fixing the scan:** start with a failing test that holds the smallest file layout that goes wrong.
- **Changing the map page:** it is one file, `skills/screentrail/scripts/viewer.html`. Check it in light and dark, and at phone width.
- Do not put screenshots of real products or real people's data in issues or pull requests.
