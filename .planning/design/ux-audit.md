# UX Audit — Tunelore client (Radar vs upstream UI)

**Date:** 2026-10-01
**Method:** Code review of `apps/client/src/tunelore/**` against the upstream patterns in `components/` and `scenes/Tops/*`. No browser was available, so there are no screenshots. Findings marked *(verify)* need a visual check.

## Summary

The Radar pages (Releases, Concerts, the artist Radar card) use a different visual language from the rest of the app:

- **Containers:** filled MUI-style cards instead of upstream's flat rows inside a `TitleCard`.
- **Text and links:** raw MUI or HTML text and links instead of upstream's `Text` and `Inline*` components.
- **Accent colour:** teal, while upstream controls still render in near-white.

The settings tab is mostly consistent, because it already uses `TitleCard` and `SettingLine`.

## Findings

| # | Severity | Area | Finding | Where |
|---|---|---|---|---|
| 1 | High | Colour | **Two primary colours.** The MUI theme `primary` is teal `#00E5AB`, but the CSS variable `--primary` is near-white (`229,231,235`) in dark mode. Upstream widgets (PlayButton, range picker, tooltip border, checkbox override) use `--primary` and render white, while MUI Chips, Switches and contained Buttons render teal. The sidebar active item uses `--accent` (teal). The result is a mix of white and teal for the same "primary" meaning. | `services/theme.ts`, `index.css`, 10 upstream CSS uses of `var(--primary)` |
| 2 | High | Links | Artist links (`ReleaseCard`, `EventArtists`) and the "Open in Spotify" link use a raw `<Link>`/`<a>` with no class, so they get the browser default (blue or purple, underlined). On the dark background `#0B0F14` that is low contrast. Upstream uses `InlineArtist` (inherits colour, underline on hover). *(verify)* | `tunelore/releases/ReleaseCard.tsx`, `tunelore/concerts/EventArtists.tsx` |
| 3 | High | Dates | Concert dates are hard-coded to `toLocaleDateString("en-GB")` and the browser's timezone. They ignore the user's **Date format** and **Timezone** settings, which upstream's `DateFormatter` honours. Release dates do use `DateFormatter`, so the two Radar pages disagree. | `tunelore/concerts/EventArtists.tsx:44-53` |
| 4 | Medium | Layout | Page padding is a fixed `0 16px 16px`. Upstream pages use `var(--page-padding)` from 960px up. Radar content edges don't line up with the Tops and Home pages. | `tunelore/*/index.module.css .content` |
| 5 | Medium | Container | Upstream list pages wrap their list in a `TitleCard` (background, border, title row with actions on the right). Radar lists float directly on the page with filled cards (`background: var(--hover)`). | `ReleasesPage`, `ConcertsPage` |
| 6 | Medium | Rows | **Card vs row.** Radar uses 64px images in filled rounded cards. Upstream uses 48px covers in flat grid rows (`GridRowWrapper`) with the upstream `PlayButton` hover overlay. Releases have a custom cover plus an `IconButton` overlay that looks different from upstream's play affordance. | `ReleaseCard`, `EventCard` |
| 7 | Medium | Typography | Radar uses `<span>` with `font-weight: bold` and MUI `Typography`. Upstream uses `Text` (`size`, `element`, colours via `--text-on-light`). Font size and weight of titles and meta text differ from the Tops rows. | all Radar components, `common/EmptyFeed.tsx` |
| 8 | Medium | Interaction | **Inconsistent click targets.** Concert cards are fully clickable (open the detail sheet) with a teal hover border. Release cards are not clickable, and only the play icon and links react. The festival card adds a teal left border. Three hover and selection styles appear across two pages. | `concerts/index.module.css`, `releases/index.module.css` |
| 9 | Low | Chips | Heavy teal: the type and source filter chips are filled teal when on, and the "Followed" badge is also filled teal. On a full page every row has a teal pill, so teal stops working as a highlight. Upstream has no chips. Tabs use `ButtonsHeader`. | `ReleasesPage`, `common/ReasonBadge.tsx` |
| 10 | Low | States | Empty and error states are plain centred `Typography`. Upstream empty states use `no_data.png` (and the faded variant), and settings loading uses `FullscreenCentered` plus a spinner and text. Radar uses bare `Loader`. | `common/EmptyFeed.tsx`, pages |
| 11 | Low | Controls | The sort `Select` has no label (a11y, and unclear meaning). Upstream selects in settings sit inside a `SettingLine` with a left-hand label. | `common/SortSelect.tsx` |
| 12 | Low | Settings | Help texts (push support, iOS hint) are loose `Text` lines between `SettingLine`s. "Sync now" repeats its label left and right. | `settings/RadarSettings.tsx:340-400` |
| 13 | Low | Light mode | `--accent #00E5AB` on white has low contrast (sidebar active item). The MUI light primary is `#00875F`, so light mode uses two teals. | `index.css:43` |

## Recommended direction

Make Radar look like the upstream app instead of the reverse. Upstream defines most of the UI, and Tunelore should stay merge-friendly.

1. **One accent token.** Brand teal is the accent everywhere. Keep `--primary` as the near-white "strong text" colour and use teal only through `--accent` and the MUI `primary` in both modes, with `--accent` set to `#00875F` in `.light-vars`. Point the few upstream accent usages (PlayButton icon, range picker selection, tooltip border) at `--accent`. These are small CSS-only upstream edits. *Alternative:* leave upstream untouched and make Radar's MUI primary near-white too, which drops teal from controls entirely.
2. **Reuse upstream building blocks in Radar:**
   - Page frame: `Header` + `.content { padding: var(--page-padding) }` at ≥960px + `TitleCard noBorder` around each list, with sort and filter controls in its `right` slot.
   - Rows: 48px covers, `PlayButton`-style overlay, `Text` for title and meta, `InlineArtist`-style links (a shared `TuneloreArtistLink` built on the `InlineArtist` CSS, because Radar only has `{id, name}`).
   - Empty and error: `no_data_faded.png` + `Text` + an optional action (for example "Set location").
3. **Dates through `DateFormatter`** with the user's timezone for concert dates, matching release dates.
4. **One interaction model:** cards are not clickable as a whole. Each row gets an explicit "Details" action (concerts) or "Open in Spotify" icon (releases), and both use the same hover style. Festival is shown with a small "Festival" label, not a border.
5. **Quieter chips:**
   - Filters become outlined toggle chips, or `ButtonsHeader`-style segmented buttons.
   - The "Followed" badge becomes an outlined or neutral chip.
   - Teal is kept for active state only.
6. Label the sort select ("Sort by"). In settings, move the help texts into `SettingLine` secondary text and rename "Sync now" to "Run sync now".

## Next steps

- Visual check *(verify)* of findings 1, 2, 6 and 8 in a browser. The `/spartan:qa` Playwright pass needs a running app and a browser, which this host doesn't have.
- Turn the direction above into a small plan: about 5 tasks, client only, no server changes.
