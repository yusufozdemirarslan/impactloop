// D201: a team named in a page's text, by its name or as "Team <id>", for checks that no team is named.
import { TEAMS } from '../../server/data/org'

/** Any team's name, or "Team <id>". */
export const ANY_TEAM = new RegExp(`\\bTeams? [A-Z]{1,2}\\b|\\b(?:${TEAMS.map((t) => t.name).join('|')})\\b`)
