// Team search shared by Interventions, Team results and the Log team picker. It only narrows a list,
// which keeps its alphabetical order: nothing is ranked (FR-13).

/** A team search appears once a scope has more teams than this (an HR business partner's units); managers have one or two. */
export const TEAM_SEARCH_ABOVE = 8

/** Whether a team name matches a typed search: "c" and "Team C" both find Team C (and Team CC). */
export function teamMatches(name: string, query: string) {
  const q = query.trim().toLowerCase().replace(/\s+/g, ' ')
  // While "Team" is still being typed, every team stays in view.
  if (q.length >= 2 && 'team'.startsWith(q)) return true
  return name.toLowerCase().replace(/^team\s*/, '').startsWith(q.replace(/^team\s*/, ''))
}
