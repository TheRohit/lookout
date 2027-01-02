import type { destinations } from '../network/reports.ts'

export function carrierTotals(report: ReturnType<typeof destinations>, home: string) {
  let domestic = 0,
    foreign = report.overseas,
    unknown = 0
  for (const entry of report.countries) {
    if (entry.name === '--') unknown += entry.size
    else if (entry.name === home) domestic += entry.size
    else foreign += entry.size
  }
  const provider = Math.min(report.provider, domestic)
  return { provider, other: domestic - provider, foreign, unknown: Math.max(0, unknown - report.overseas) }
}
