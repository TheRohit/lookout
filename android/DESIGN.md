# Design system

The Android app uses the dashboard's existing design language. `router/www/design.css` is the
source for colour and shape; this file records how those tokens map to Compose. Do not invent a
second theme.

## Colour

Dark (default) and light are both first-class. Tokens live in `ui/theme/Theme.kt`.

| role | dark | light |
|---|---|---|
| page | `#0E0F11` | `#F4F5F7` |
| card | `#18191C` | `#FFFFFF` |
| soft / inset | `#212327` | `#F3F4F7` |
| hover | `#26282D` | `#EEF1F6` |
| line | `#2A2C31` | `#E9EBEF` |
| line strong | `#3A3D45` | `#D5D9E0` |
| text | `#E8E9EB` | `#212327` |
| text secondary | `#A9AFB7` | `#5B626C` |
| text tertiary | `#8A9099` | `#676D76` |
| action blue | `#4A95FF` | `#006FFF` |
| data blue (`--viz`) | `#4A95FF` | `#006FFF` |
| green | `#3FD072` | `#38C46A` |
| red | `#FF6B6B` | `#E5484D` |
| yellow | `#F2B33D` | `#F2B33D` |
| cyan | `#1DB5C4` | `#1DB5C4` |

Rules: one blue, one green, one red. Blue is for actions, selection and focus; data blue is for
charts and maps. Status colour appears only for a state that is not the default. Never use a
gradient as decoration; chart fills may fade vertically because the fade encodes volume.

## Type

Inter, bundled at `res/font/inter.ttf`. Material type roles are tuned in `ui/theme/Theme.kt`:
display 44/36/30, headline 26/22/19, title 17/15/13, body 15/13/12, label 13/12/11. Use the role,
not a hand-picked size. Numbers in stats use headline/display with tight tracking. Body copy has
a line height of at least 1.3× its size. Do not use monospace as decoration; only addresses,
MACs and code-like values.

## Shape and density

- cards: 12 dp radius, 1 dp border, no lift
- controls and chips: 8 dp radius, 32 dp tall (36 dp on phones)
- badges: 6 dp radius
- screen gutter: 16 dp; card padding: 14–16 dp
- touch targets: at least 48×48 dp wherever the platform expects it

No cards inside cards. Use spacing, a divider, or type hierarchy to group. Panels may contain
rows separated by `InsetDivider`; that is one surface, not nested cards.

## Components

Shared kit in `ui/components` and `ui/chart`:

- `PageHeader`, `SectionHeader` — screen and section titles; no eyebrows or section numbers
- `Panel` — the one bordered surface, optional click
- `KeyValueRow`, `InsetDivider`, `StatBlock`, `UsageBar`
- `Tag`, `StatusDot`, `EmptyState`, `ErrorNotice`, `LoadingBlock`
- `PrimaryButton`, `OutlineButton`, `IconAction`, `SegmentedChips`
- `AppLogo`, `AppTile`, `DeviceAvatar` — real brand marks from `router/www/icons.js`
- `Sparkline`, `TrafficChart`, `MiniBars` — Canvas, one baseline and four grid lines; values are
  never fabricated

Brand marks must be the real mark where one exists. Unknown apps get quiet initials, not a random
bright tile.

## Layout

- compact width: one column, Material navigation bar with Home, Devices, Insights, More.
- medium/expanded: navigation rail and restructured content; Devices and Settings may use
  master-detail. Cards sit in a row only when they are peers, not to fill space.
- content max width on very wide screens; do not stretch a phone column across a tablet.
- every screen owns its insets through the shell; no hard-coded status bar padding.

## Motion and states

150–250 ms, standard easing, only to show a state change (refresh, selection, expansion). No
entrance choreography. Every list needs loading, empty, error and stale-data states. The stale
banner is the shell's job; feature screens show a useful empty state with the next step.

## Copy

Plain words, sentence case, no marketing verbs, no emoji in controls or headings. Errors name the
problem and the recovery. The app never explains its own implementation.