# Changelog

## 0.2.0

- `check` follows imports, so it knows which screens a changed component affects. Files used by many screens are named once.
- `capture --changed` photographs only those screens.
- Pictures taken before a commit stay current after it.
- `app.webviewUrl` opens web pages through an app's general web view screen.
- Browser captures use light mode unless `colorScheme` says otherwise, whatever the computer is set to.
- Calmer map: neutral lines and cards, with one accent colour kept for the buttons to press.
- `clickAll` opens nested groups.
- `screentrail/NOTES.md` holds a project's own capture rules.

## 0.1.0

First release.

- Finds screens and links in Next.js, React Router, Remix, Vue Router, Nuxt, SvelteKit, Astro, Expo Router, React Navigation and plain HTML projects.
- Photographs screens in an installed browser, the iOS simulator or an Android device.
- Draws one HTML page with every screen, the buttons between them and the shortest way to each one.
- Lists new screens, deleted files and out-of-date pictures with `check`.
