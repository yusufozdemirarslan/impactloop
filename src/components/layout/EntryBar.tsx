/**
 * The utility bar of the two pages before the app shell, sign-in and the data-use notice: the workspace and the
 * Synthetic data label, as every app screen shows them, so the label never drops out on the way in (UX-20). Neither
 * page has the app's settings yet, so the workspace is named here. The page shown when a screen fails to draw keeps it
 * too (K7).
 */
export function EntryBar() {
  return (
    // The shell's utility bar: white, small tracked capitals.
    <div className="border-b border-line bg-canvas text-2xs font-semibold uppercase tracking-kicker text-ink-soft">
      <div className="mx-auto flex min-h-9 w-full max-w-page flex-wrap items-center gap-x-3 gap-y-1.5 px-6 py-1.5 lg:py-0 xl:px-0">
        <span className="text-ink">Corvane Bank · Contact Centers</span>
        <span className="shrink-0 rounded-sm border border-ink-soft px-1.5 py-px text-ink">Synthetic data</span>
      </div>
    </div>
  )
}
