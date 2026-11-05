// ImpactLoop's price, set in this one place. The landing page (landing.html, filled in by server/landing.ts each time it
// is served) and Administration's Accounts card both read it. It is shown only: there is no payment provider and no
// billing.

/** US dollars per manager seat per month. */
export const PRICE_PER_MANAGER_SEAT_USD = 25

/** What the price is for, as it reads after the amount. */
export const PRICE_UNIT = 'per manager seat per month'

/** Whole US dollars as the app writes money ("US$", as Administration's AI spending line does): "US$25", "US$1,250". */
export const formatUsd = (amount: number) => `US$${amount.toLocaleString('en-US')}`

/** The price: "US$25". */
export const PRICE = formatUsd(PRICE_PER_MANAGER_SEAT_USD)

/** The price in words: "US$25 per manager seat per month". */
export const PRICE_LABEL = `${PRICE} ${PRICE_UNIT}`

/** The monthly total for a number of manager seats. */
export const monthlyTotalUsd = (seats: number) => seats * PRICE_PER_MANAGER_SEAT_USD

/** The landing page's worked example: what this many manager seats come to in a month. */
export const PRICE_EXAMPLE_SEATS = 10

/** The worked example's total: "US$250". */
export const PRICE_EXAMPLE = formatUsd(monthlyTotalUsd(PRICE_EXAMPLE_SEATS))

/**
 * Manager seats: the active accounts that can act as a people manager, as the server counts a role's holders
 * (Services.roleHolders): an account whose role is manager, or the account that holds every role (D160).
 */
export const managerSeats = (accounts: readonly { active: boolean; role: string; allRoles: boolean }[]) =>
  accounts.filter((a) => a.active && (a.role === 'manager' || a.allRoles)).length
