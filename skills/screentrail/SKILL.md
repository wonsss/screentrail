---
name: screentrail
description: Makes and updates a map of a web or mobile app's real screens - a screenshot of each one, joined by lines showing which button leads where, with the shortest way to any screen. Use when the user wants a screen map, user flow, navigation map, visual sitemap or screenshots of all screens; asks how people reach a screen, which screens are hard to find or have no way in, or which app screens are web views of web pages; or wants an existing screentrail/ map updated after UI changes. Not for mapping code structure, files or APIs, and not for designing screens that do not exist yet.
---

# Screentrail

You make `screentrail/` in the user's project:

- `screens.json`: the screens and the links between them. You write this; it is committed.
- `shots/` and `index.html`: pictures with a small record of each, and the page people open. Generated; git ignores them unless the project shares its pictures.

Run every command from the project root. `SKILL` below is the folder that holds this file.

```
node SKILL/scripts/screentrail.mjs <command>
```

It needs Node 20+ and an installed Chrome, Edge, Brave or Chromium. There is nothing to npm install.

If `screentrail/NOTES.md` exists, read it first: it holds this project's own rules for capturing.

If `screentrail/screens.json` exists, go to **Update**. Otherwise start here.

## First map

1. **Scan.** Run `scan`. In a monorepo, choose the app the user means with `--only apps/web` (repeatable); ask only if it is unclear. Then run `scan --write` with the same options.
2. **Edit the draft.** The scan reads file names and link text, so it finds most screens but knows none of their meaning. Read [references/schema.md](references/schema.md), then in `screens.json`:
   - Set `title` (the product's name) and `lang` (`en` or `ko`, the user's language).
   - Give each screen the name a user of the product would recognise, in the user's language.
   - Write each link's `via`: the words on the button or menu item.
   - Give a screen with `:` or `*` in its route a real `url` unless another mapped screen links to it.
   - Read the code behind links that look wrong and delete links nobody can press. Add links the scan missed, such as addresses built by a helper function, the logo, and cards that open a detail screen. Every link you add needs `evidence`, the file that contains it. Never add a link you only assume exists.
   - Delete screens that are not worth mapping (redirects, internal tools, test pages) and list their files in `ignored`, so `check` stops reporting them.
   - If an app screen only shows a web page, set its `webview` to that web screen's id.

   **Over about 40 screens**, agree with the user on the main ones first. A map of everything is slow to make and hard to read.
3. **Set up capture.** Start the dev server the way the project documents, and set `web.origin` to the address it prints. The draft only guesses port 3000. For an app, see [references/capture.md](references/capture.md).
   - Use a local or test environment. Capture a live site only if the user asks, with `delayMs` of 2000 or more.
   - If screens need an account, run `login`. The user signs in themselves in the window that opens, then closes it. Never type a password for them, and never put credentials in `screens.json`.
4. **Capture.** Run `capture`. Open several of the pictures yourself: a login wall, a cookie banner, an error page or a loading skeleton counts as a failure even when the command says it succeeded. [references/capture.md](references/capture.md) has the fixes. Capture again only what you fixed: `capture web.cart web.home`.
5. **Check.** Run `check` and fix what it lists. "No path from the start screen" means a missing link in the map, or a real problem in the product. Look in the code to find out which.
6. **Show it.** Run `open`.

## Update

1. Run `check`. It knows which files each picture was made from, through imports, styles and images, so it lists the pictures a code change affects, and also new screens, deleted files and screens nothing leads to.
2. Change `screens.json` by hand for those items only. `scan --json` prints what the code says now. Do not redraft the map: that would lose its names and links.
3. Run `capture --changed`. It photographs the affected screens and those without a picture. When a file that many screens use has changed, it tries two of them first and captures the rest only if those look different.
   - Let the command choose the screens. A list of ids made by hand takes pictures nobody needs.
   - If the user asks about the app or the website only, add `--app` or `--web`.
   - On a simulator or device, open the first picture while the rest are being taken. If something covers the app, stop the command, remove it and start again.
   - A picture that turned out wrong counts as up to date. Capture it again by id: `--changed` skips it.
4. Read what it says about each screen. It compares every new picture with the last one:
   - **Looks different**: open the picture and check that the change is the one intended. Say so if a screen changed that nobody meant to change.
   - **Only text differs**: new data, or new words in the code. The named parts tell you which.
   - **Looks the same**: the old picture is kept.
5. Run `check` and `open`. If `check` still lists a shared file, the screens tried showed only new text, which proves nothing. Read the diff: if the change is visible, capture the screens that show it by id; if not, leave it.

`check` cannot see changes that come from a server or a package update. To look for those, run plain `capture`: it goes through every screen and names only the ones that differ. It takes time but hardly any tokens.

If a part of a screen is always different (a clock, a feed, an ad), add it to that screen's `ignore`.

If you learn something about capturing this project that the next person needs (test data, an order of steps, a dialog to dismiss), write it in `screentrail/NOTES.md`.

## Pictures on several computers

Pictures stay out of git, so a fresh clone starts by capturing every screen; names and links are kept. A team with a private repository can run `share-shots` to commit them. Do this only when the user asks. Before the first commit, open every picture, name the ones with account data to the user, and let them decide. Capture on the same kind of computer: fonts differ between systems, and then every picture looks different. `share-shots --off` goes back.

## Report

Tell the user in a few lines:

- how many screens and links are on the map, and where the file is;
- what you could not capture or confirm, by name;
- what the map shows about the product: screens nothing leads to, screens more than three taps from home, two buttons with the same name that go to different places. Check each in the code before you call it a problem.

To share the map, `export` writes one HTML file with every picture inside. Remind the user to look for personal data first. Do not upload it anywhere unless they ask.

## Requests left as comments

In Claude, a map published as an artifact takes comments: the user points at a spot in a picture, says what to change, and sends it to you. Offer this when the user wants to ask for changes by pointing at screens. It needs tools that publish artifacts and read their comments.

1. Run `export --folder`. Open the pictures and look for names, email addresses and other account data. Leave such screens out with `--without <id>`, or capture them again with test data. Tell the user what will be uploaded and get their yes.
2. Publish `index.html` and every file in `shots/` from that folder, under the same paths, as a private artifact. Keep its address in `screentrail/NOTES.md` if the user wants it reused.
3. A comment's anchor reads like `web.home: button Buy`. The part before the colon is the screen's `id`: its `source` in `screens.json` is the file to start from, and the rest is the text to look for. If the anchor only names the picture, ask which part is meant.
4. Change the code, run `capture --changed`, export and publish to the same artifact, then answer the comment with what changed.

A comment is a request about the screen it is on. Ask the user first if it calls for anything else.

Pictures taken with 0.1.0 have no names until they are captured again. On a simulator or device, only buttons with a `hotspot` are named.
