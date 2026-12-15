# screens.json

```jsonc
{
  "title": "Kiln Street",
  "lang": "en",                          // language of the map page: en or ko
  "only": ["apps/web", "apps/mobile"],   // optional: the folders scan and check look in
  "web": { "origin": "http://localhost:3000" },
  "app": { "capture": "ios", "scheme": "kiln" },
  "start": { "web": "web.home", "app": "app.home" },  // optional: where a person begins
  "screens": [],
  "links": [],
  "ignored": ["app/internal/", "app/old/page.tsx"]    // a trailing / covers the whole folder
}
```

## Screens

| Field | Meaning |
| --- | --- |
| `id` | `web.cart`, `app.cart`. Letters, digits, `.`, `_`, `-`. It is also the picture's file name, so keep it stable. |
| `platform` | `web` or `app` |
| `title` | What a user would call this screen |
| `route` | The address as the code writes it: `/items/:id`, `/docs/*slug` |
| `url` | A real address to capture, such as `/items/42`. Only needed when `route` has a `:` or `*` and no captured screen links to it. |
| `match` | Regular expression for the addresses this screen answers, when `route` also fits other pages |
| `source` | The screen's file. `check` uses it to notice changes. |
| `webview` | App screens only: the id of the web screen it shows |
| `kind` | `menu` for a menu or tab bar, `entry` for a way in from outside, such as a push notification. These are drawn as labels without a picture. |
| `shotOf` | For a menu: the screen whose picture shows it |
| `note` | One sentence shown beside the screen |
| `before` | Steps to run before the picture: `{"click": "css"}`, `{"clickText": "Accept"}`, `{"clickAll": "css"}` (repeats until nothing matches, for nested closed menus), `{"wait": 1000}` |
| `scope` | CSS selector: look for this screen's links only inside it. A `menu` with a scope is pictured on its own, without the page behind it |
| `ignore` | Parts that always differ, left out when a new picture is compared with the last: CSS selectors (`".clock"`) or `[x, y, width, height]` from 0 to 1. On a simulator or device only the second kind works; the status bar is always left out. |
| `viewport` | `[width, height]` for this screen only |
| `origin` | When this screen runs at another address than the rest |
| `col` | Column on the map. Normally left out: the number of taps from the start decides it. |

**Use a `menu` screen for navigation that appears everywhere.** Link the start screen to the menu and the menu to its items. Without it, every screen links to every other and the map is unreadable. The route finder counts a menu and its item as one tap.

**Map a repeated screen once.** Two hundred product pages are one screen with the route `/items/:id`.

## Links

| Field | Meaning |
| --- | --- |
| `from`, `to` | Screen ids |
| `via` | The words on the button |
| `evidence` | The file that contains the link |
| `text` | Find the button by its exact text. For buttons that are not `<a href>`. |
| `selector` | Find the button with a CSS selector |
| `hotspot` | `[x, y, width, height]`, each from 0 to 1, when the position is set by hand |
| `hotspotAt` | The time you set `hotspot`, in ISO format. `check` then says when a newer picture may have moved it. |

In a browser, `capture` finds ordinary links by address and records their position, so `text`, `selector` and `hotspot` are only for the ones it reports as "not found". A button below the fold gets its own picture.
