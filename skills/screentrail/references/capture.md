# Capturing

Settings go under `web` and `app` in `screens.json`.

| Setting | Meaning | Default |
| --- | --- | --- |
| `origin` | Address the project runs at | none |
| `viewport` | `[width, height]` | web 1280×800, app in a browser 390×844 |
| `waitMs` | Wait after a page loads | 1200 (simulator 4000) |
| `delayMs` | Pause between screens | 1000 |
| `colorScheme` | `"light"` or `"dark"`, for browser captures | light |
| `block` | More request patterns to block, such as `"*stats.example.com*"`. Common analytics services are blocked already. | none |

`SCREENTRAIL_ORIGIN` overrides the origin for one run. `CHROME_PATH` chooses the browser.

## Mobile apps

Set `app.capture`:

- `"browser"`: the app also runs on the web (Expo web, a responsive site). Button positions are found automatically.
- `"ios"`: the running iOS simulator. Needs a Mac with Xcode, and the app installed and signed in.
- `"android"`: the running emulator or device. Needs `adb` on the PATH. Set `app.package` if several apps answer the same links.

`ios` and `android` open each screen through a deep link made from `app.scheme` and the screen's address: `kiln` and `/items/42` become `kiln:///items/42`. Give a screen a full `url` such as `kiln://item?id=42` if the app uses another form. `app.device` picks one device by name (iOS) or serial number (Android).

If the app has one general screen that shows any web page, set `app.webviewUrl` to its address, such as `"/webview?path={path}"`. App screens with a `webview` and neither `route` nor `url` are opened through it.

React Navigation screens have names, not addresses. Give each one a `url` its linking configuration accepts.

**Button positions on a simulator or device** are not automatic. Open the picture, estimate the button's rectangle, divide by the picture's width and height, and write it as `hotspot` with `hotspotAt`. Build the map and check that the frame sits on the button.

**Developer notices** stay on top of every screen, so one of them spoils a whole run. On a Mac, each simulator or device picture is read before it is saved. If it shows a React Native warning bar, an error screen, the Expo launcher or the "Open in app?" question, the capture stops and prints the command for the screens that are left. Close the notice, then run that command. While the app's code is still loading, it waits. On other computers, and for other kinds of notices, look at the first picture yourself.

## When a picture is wrong

| You see | Do |
| --- | --- |
| A sign-in page | Run `login` and let the user sign in. `logout` deletes the session. |
| A cookie banner or welcome dialog | Add `before` steps: `[{ "clickText": "Decline" }]` |
| A loading skeleton | Raise `waitMs`, or add `{ "wait": 3000 }` to that screen's `before` |
| A collapsed menu | `"before": [{ "click": "[aria-label='Menu']" }]` |
| Content that only appears after a choice | Click through it with `before` |
| An empty screen | Use test data that fills it, with a `url` that has content |
| The system's "Open in app?" question (iOS) | Accept it once by hand, then capture again |
| A developer warning at the bottom of the app | Close it with its ✕, or use a release build |

`before` steps really click. Never use one that buys, sends, deletes or publishes something.
