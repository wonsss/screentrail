# Changelog

## 0.2.0

- `check` follows imports, so it knows which screens a changed component affects. Files used by many screens are named once.
- `capture --changed` photographs only those screens.
- Pictures taken before a commit stay current after it.
- `app.webviewUrl` opens web pages through an app's general web view screen.
- Browser captures use light mode unless `colorScheme` says otherwise, whatever the computer is set to.
- Calmer map: neutral lines and cards, with one accent colour kept for the buttons to press.
- Selecting a screen now lays its neighbours out around it: ways in on the left, ways out on the right. No line crosses a card, and past five screens numbers pair each button with its card instead of lines.
- On the whole map, a screen that opens many others shows its lines only while the pointer is on it.
- A menu with a `scope` is pictured on its own, without the page behind it.
- `clickAll` opens nested groups.
- Browser captures also save what each button, link, heading and text is called. On a map published as a Claude artifact, a comment on a picture then says which part it means. Typed text is never read.
- `export --folder` writes the map and its pictures as separate files, and `export --without <id>` leaves a picture out.
- `screentrail/NOTES.md` holds a project's own capture rules.

## 0.1.0

First release.

- Finds screens and links in Next.js, React Router, Remix, Vue Router, Nuxt, SvelteKit, Astro, Expo Router, React Navigation and plain HTML projects.
- Photographs screens in an installed browser, the iOS simulator or an Android device.
- Draws one HTML page with every screen, the buttons between them and the shortest way to each one.
- Lists new screens, deleted files and out-of-date pictures with `check`.
