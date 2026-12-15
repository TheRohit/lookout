# Dashboard review

Open the page as someone whose network just slowed down. Can you see what changed,
which device is involved and what to do next? Keep details available on demand.

## Tell the truth

- Show the measurement, its unit and the period it covers. A dash means unavailable.
  Zero means a reading was taken. Mark guesses where someone might act on them.
- Preserve the selected device, scroll position and pointer target during refresh.
  Check empty, offline, loading and failed states. Explain a blocked action where it occurs.
- Use everyday words. Remove repeated instructions, taglines, decorative labels and
  permanent status badges. Reserve movement for changes that need attention.

## Keep the page readable

- Give the main task the strongest placement and one primary action. Group related
  information with spacing and dividers. Avoid nested cards and decorative effects.
- Use existing controls and icons. Use `--blue` for actions and focus, `--viz` for data.
  Use real brand marks from `icons.js` or `sync.js` where they help recognition.
- Keep controls 32 px high, 36 px on phones. Use the existing 12, 8 and 6 px radii for
  cards, controls and badges. Align wrapped text with the first line using `.itx`.
  Leave 4 px between stacked lines and use a line height of at least 1.3 for prose.
- Check keyboard focus, touch, long names and both themes. Verify the whole screen
  after each fix, including other pages that use the same component.
