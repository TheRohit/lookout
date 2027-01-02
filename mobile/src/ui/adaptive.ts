// Measure after navigation and split-screen resizing. Two 320 pt panes
// plus the outer margins and column gutter fit even on a portrait iPad mini.
export const columnGap = 20
export const pageInset = 16
export const maxPageWidth = 1240
export const columnWidth = (width: number) => (Math.min(width, maxPageWidth) - pageInset * 2 - columnGap) / 2
export const canSplit = (width: number, fontScale: number) =>
  fontScale <= 1.3 && columnWidth(width) >= 320 * Math.max(1, fontScale)

export const showRail = (width: number, height: number, fontScale: number) =>
  width >= 840 && height >= 480 && fontScale <= 1.3

// Both native stacks require strictly increasing sheet stops.
export const sheetStops = (fraction?: number) =>
  fraction && fraction > 0 && fraction < 1 ? [fraction, 1] : [1]
