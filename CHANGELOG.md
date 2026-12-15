# Changelog

## 0.2.1

- A capture on a simulator or device stops when a developer notice covers the app, such as "Open debugger to view warnings", instead of saving it on every picture. It prints the command for the screens that are left. This needs a Mac.
- `capture --app` and `capture --web` take one platform only, also with `--changed`.

## 0.2.0

- `check` knows which files each picture was made from: imports, layouts, styles and images. It compares their content, so it works without git and after history is rewritten.
- `capture --changed` photographs only the affected screens. When a file used by many screens changes, it tries two of them first and goes on only if they look different.
- Every new picture is compared with the last one: looks different, only text differs, or the same. Pictures that look the same are kept. `ignore` leaves out parts that always change.
- Plain `capture` goes through all screens and names the ones that differ, which also finds changes that come from data or packages.
- `share-shots` lets a team keep pictures in a private repository, with one record per screen. Older `state.json` files are converted.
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
