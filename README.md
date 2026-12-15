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
- **Updates that touch only what changed.** Change a component, and Screentrail finds the screens that import it and photographs just those. It also lists new screens, deleted files and screens nothing leads to.
- **Point at what to change.** Publish the map as a private Claude artifact and comment on a picture. Your agent gets the screen, the button and the source file, not just an image.
- **One file to send.** `export` makes a single HTML page that opens anywhere.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screen-dark.jpg">
  <img alt="A selected screen with its numbered buttons and where each one leads" src="docs/screen-light.jpg">
</picture>

## When it helps

- You return to a project and want to remember what is in it.
- You are about to move or remove a screen and need to know what leads there.
- You want to show a designer, client or new teammate the whole product without giving them an account.
- You suspect a screen is hard to reach, or cannot be reached at all.

It shows what people see, not how the code is built. For subsystems, files and APIs, use a code map such as [Floorplan](https://github.com/haydenschmitty/floorplan); the two work well together.

## How it works

1. **Scan.** A script reads routes and links from the source and drafts `screentrail/screens.json`.
2. **Name.** Your agent reads the code, gives screens and buttons the names your users know, and removes what is wrong.
3. **Capture.** Each screen is opened and photographed. In a browser, buttons are located by the address they lead to.
4. **Build.** Everything becomes one HTML page.

`screens.json` is committed, so changes to your app's navigation show up in review. Pictures are ignored by git, because they can show personal data.

### Screens it finds by itself

Next.js (app and pages routers), React Router, Remix, Vue Router, Nuxt, SvelteKit, Astro, Expo Router, React Navigation and plain HTML, including several apps in one monorepo. For anything else, your agent writes the list by hand; capturing and the map work the same.

### What needs a hand

- The scan reads text and does not run your code. Links built at run time can be missed, so the agent checks the draft.
- On a simulator or device, button positions are estimated from the picture by your agent.
- If screens need an account, you sign in yourself in a separate browser window. The session stays on your computer, outside the repository, until you run `logout`.

## Without an agent

```bash
git clone https://github.com/wonsss/screentrail
cd your-project
node ../screentrail/skills/screentrail/scripts/screentrail.mjs scan --write
```

Run it without a command for the full list. The file format is in [schema.md](skills/screentrail/references/schema.md), and capture settings are in [capture.md](skills/screentrail/references/capture.md).

## Privacy

Screentrail sends nothing anywhere: no account, no telemetry. It opens only the address you configure and blocks common analytics services while it does, so captures do not count as visits. Look through an exported map before you share it.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Support for another framework is usually one small entry and one test.

[MIT](LICENSE). Kiln Street, the shop in the demo, is made up.
