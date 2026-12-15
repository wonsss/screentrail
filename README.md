# Screentrail

**See every screen of your app, and which button leads where.**

Screentrail is a skill for Claude Code, Codex, Cursor and other coding agents. It photographs the real screens of your web or mobile app, joins them with the buttons people press, and keeps the map in step with your code.

**[Open the live demo](https://wonsss.github.io/screentrail/)** · [한국어](README.ko.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/route-dark.jpg">
  <img alt="The shortest way from Home to Booked: three screens in a row, with the button to press numbered on each one" src="docs/route-light.jpg">
</picture>

## Install

**Claude Code**

```
/plugin marketplace add wonsss/screentrail
/plugin install screentrail@screentrail
```

**Codex, Cursor and others**

```bash
npx skills add wonsss/screentrail
```

Then ask your agent, in any words:

> Make a screen map of this app.

Later, after some work on the code:

> Update the screen map.

You need Node 20+ and Chrome, Edge, Brave or Chromium. Screentrail has no npm dependencies.

## What you get

- **Real pictures.** Screens are captured from your running app, in a browser, the iOS simulator or an Android device.
- **The button, not only the line.** Every way out of a screen is numbered on its picture.
- **How do I get here?** Pick a screen and follow the fewest taps from home, step by step.
- **App and web side by side.** If an app screen is really a web page inside the app, the two are paired.
- **Updates that touch only what changed.** Change a component, a style or an image, and Screentrail photographs the screens that use it, then tells you which ones really look different. It also lists new screens, deleted files and screens nothing leads to.
- **Point at what to change.** Comment on a button in a picture, and Claude knows which screen and which button you mean. [How it works](#ask-for-changes-on-the-picture)
- **One file to send.** `export` makes a single HTML page that opens anywhere.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screen-dark.jpg">
  <img alt="A selected screen with its numbered buttons and where each one leads" src="docs/screen-light.jpg">
</picture>

## Ask for changes on the picture

This uses the comments built into Claude artifacts, so it needs Claude with artifacts available. Everything else works with any agent.

1. Ask: *Publish the screen map as a private artifact so I can comment on it.* Claude checks the pictures for personal data and asks before it uploads anything.
2. Open the map, select a screen, turn on the comment button at the top, and click the part you want changed. On a Mac, Option-click does the same.
3. Write what you want, such as "make this bigger", and send it to Claude.

Claude receives the place as `web.home: link Find a class`. It looks up that screen's source file in `screens.json` and starts there.

Names come from browser captures. On a simulator or device, only buttons whose position is on the map have one. Maps made with 0.1.0 need a new capture first.

## When it helps

- You return to a project and want to remember what is in it.
- You are about to move or remove a screen and need to know what leads there.
- You want to show a designer, client or new teammate the whole product without giving them an account.
- You suspect a screen is hard to reach, or cannot be reached at all.

It shows what people see, not how the code is built. For subsystems, files and APIs, use a code map such as [Floorplan](https://github.com/haydenschmitty/floorplan); the two work well together.

## How it works

1. **Scan.** A script reads routes and links from the source and drafts `screentrail/screens.json`.
2. **Name.** Your agent reads the code, gives screens and buttons the names your users know, and removes what is wrong.
3. **Capture.** Each screen is opened and photographed. In a browser, buttons are located by the address they lead to, and the visible buttons, links, headings and text are saved by name. Text typed into a field is not saved as a name.
4. **Build.** Everything becomes one HTML page.

`screens.json` is committed, so changes to your app's navigation show up in review. Pictures are ignored by git, because they can show personal data. On another computer they are captured again.

### How updates work

Beside each picture, Screentrail records the files it was made from and a short code of their content. An update goes like this:

1. Screens whose files changed are captured again. The rest are left alone.
2. If a file used by many screens changed, such as a button or the global styles, two of them are tried first. The others follow only if those look different.
3. Each new picture is compared with the last one and reported as *looks different*, *only text differs* or *the same*. The map is then rebuilt from what is saved.

Changes that come from a server or a package do not touch your files. A plain `capture` goes through every screen and names the ones that differ. Parts that always change, such as a clock, can be listed under `ignore`.

### Sharing pictures in a team

In a private repository, `share-shots` lets you commit the pictures, so a colleague continues from yours and sees visual changes in review. Look through them first: a picture stays in git history even after it is deleted. Capture on the same operating system, because fonts differ between systems.

### Screens it finds by itself

Next.js (app and pages routers), React Router, Remix, Vue Router, Nuxt, SvelteKit, Astro, Expo Router, React Navigation and plain HTML, including several apps in one monorepo. For anything else, your agent writes the list by hand; capturing and the map work the same.

### What needs a hand

- The scan reads text and does not run your code. Links built at run time can be missed, so the agent checks the draft.
- On a simulator or device, button positions are estimated from the picture by your agent.
- A development build can draw its own notices over the app. On a Mac, Screentrail recognises the common ones and stops before saving them; you or your agent close the notice and continue.
- If screens need an account, you sign in yourself in a separate browser window. The session stays on your computer, outside the repository, until you run `logout`.

## Without an agent

```bash
git clone https://github.com/wonsss/screentrail
cd your-project
node ../screentrail/skills/screentrail/scripts/screentrail.mjs scan --write
```

Run it without a command for the full list. The file format is in [schema.md](skills/screentrail/references/schema.md), and capture settings are in [capture.md](skills/screentrail/references/capture.md).

## Privacy

The scripts send nothing anywhere: no account, no telemetry. The map leaves your computer only if you share it or ask your agent to publish it. It opens only the address you configure and blocks common analytics services while it does, so captures do not count as visits. Look through the pictures before you share a map, and leave a screen out with `export --without <id>`.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Support for another framework is usually one small entry and one test.

[MIT](LICENSE). Kiln Street, the shop in the demo, is made up.
