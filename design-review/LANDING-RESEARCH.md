# Landing page research: structure from better pages, look from Gallup's

The owner's request of November 4, 2026: research better landing pages, copy their structure (not their words), replace
the first page's structure, make it look like Gallup's pages, and show ImpactLoop's real features (D162). The first page
is kept as the tag `landing-v1`; rolling back is in [ROLLBACK-landing.md](ROLLBACK-landing.md).

## How the research was done

- **Captures:** 18 public product pages, taken headless in Chromium at 1440 px with a section outline (every heading
  with its size, alignment and background, every button, large image, form and tab list). The captures stay local
  (`design-review/landing-research/`, gitignored), as do Gallup's earlier ones (`design-review/gallup-ref/`).
- **Analysis:** four agents, one per group of pages, read the captures for structure only: the order of sections, the
  job of each, its layout, band color, imagery and calls to action. No wording or picture was copied.
- **Evidence:** a fifth agent gathered research on page structure (Nielsen Norman Group, GOV.UK, peer-reviewed studies),
  marking vendor and agency sources as weaker.
- **Plan and checks:** the plan was written section by section, then checked by three critics before anything was built:
  truth against the PRD and the code, Gallup's look and the design system, and the buyer's view.

| Group | Pages |
| --- | --- |
| Gallup's own product pages | Gallup Access, Q12, the small-business engagement survey, Gallup Analytics (and gallup.com's home page) |
| Engagement and people analytics | Culture Amp (Engage), Lattice (Engagement), Workday Peakon, Qualtrics EmployeeXM, Perceptyx, Microsoft Viva Glint |
| Analytics, experimentation and AI answers | Statsig, Amplitude Experiment, Hex, ThoughtSpot, Eppo |
| Calm pages and one price | Linear, Basecamp and its pricing page, Tuple |

## What the research found

- **Gallup's grammar (Access first):**
  - Hero and bands:
    - A centered green kicker and serif title.
    - The copy and one button on the left, the product on a gray panel on the right.
    - Black bands as chapter breaks, holding green-ruled groups of bullets.
  - Stat row: serif numbers on a pale green highlight, with a footnote that defines them.
  - Product rows: screens on gray panels with a short text beside each.
  - The ending: a gray band holding the one action, then a footer under a 4 px green rule.
  - On a phone: everything stacks, and the product picture comes between the title and the copy.
- **The category's pages (engagement vendors):** all six lead with copy beside the product and close with a call to
  action. None shows its anonymity threshold or gives each role its own section; trust sits in badges, collapsed rows or
  footers.
- **Method and AI pages:** the strongest show rigor rather than claim it:
  - a finished verdict in the hero, with its chips, numbers and next action;
  - the method's settings named beside the chart they govern;
  - for AI answers, the data used and a check against the expected answer.
- **Calm, one-price pages:**
  - One section template, repeated.
  - One action, at the top and the bottom.
  - Price cards that say who pays, give a worked total and say what happens next.
  - Terms in plain prose.
- **Evidence:**
  - Order sections by the questions visitors bring: what it is and for whom, real examples, how it works, can I trust
    it, privacy, price, how to get in.
  - B2B buyers rank price first of 28 kinds of information.
  - Objective, concise wording is more usable than promotional wording, and admitting limits raises credibility.
  - Without testimonials, credibility comes from checkable claims and the real product, with sample data labeled beside
    each picture.
  - A button names its real action; a second action is a link.
  - Alternating picture rows slow scanning beyond two or three.
  - Tabs and accordions hide content.
  - A full-screen hero or a wide gap makes a "false floor".

## What the page took, section by section

| Section | Structure taken from | ImpactLoop's content |
| --- | --- | --- |
| Header | The app's nav; section links as on Gallup Analytics and Viva Glint | How it works, Privacy, Pricing; Sign in or Open app |
| Hero | Gallup Access: a kicker and a centered title, then the copy beside a real screen; Amplitude: a finished verdict | Team V's verdict card (Meaningful improvement, Tier 3, High confidence), what the page is for, Sign in, what this release is |
| How ImpactLoop Works | Gallup's black band; a numbered sequence (NN/g: how it works early) | Log, check in, ask, decide: four steps |
| What Each Role Does | Gallup Access's "supports these outcomes" rows, three at most; the role sections none of the six vendors has | People managers, HR business partners and leaders, each with a real phone screen |
| Fixed Rules Behind Every Verdict | Gallup's stat row and footnote; Statsig and Eppo: the method shown | The evidence minimum, what counts as meaningful, the three tiers in the PRD's words, Show your work, the false-start test |
| Fixed Rules Decide. The AI Explains. | Gallup Access's black AI band; Hex: what the AI uses and how answers are checked | An Ask answer that passed the answer check; what the AI does and how answers are checked |
| Privacy | Gallup's green-ruled groups; vendors' help pages, where thresholds are written as rules | Six rules: the minimum of 4, never individuals, never ranks managers, never linked to pay, each role's part, no real employee data |
| Pricing | Gallup Access's ending gray band; Basecamp and Tuple's price card | US$25 per manager seat per month, who needs a seat, a worked example, what is included, what this release is |
| Footer | gallup.com's green-ruled footer | Section links, Sign in, the synthetic-data line, "not a Gallup product", Gallup's notice |

## What it left out, and why

- **Logos, testimonials, customer counts, analyst or compliance badges:** there are no customers, and the brief allows
  no such claims.
- **Research statistics about outcomes:** these are claims ImpactLoop cannot make.
- **Demo, contact, trial and newsletter forms or buttons:** the only real action is Sign in.
- **Integrations:** ImpactLoop connects to no HR or survey system.
- **Tabs, carousels, sliders and video:** they need script, and they hide content.
- **An FAQ:** the owner's brief excluded one. Its answers live in the privacy rules, the AI band and the price card.
- **A closing dark-green band:** it would repeat the price card. Gallup's product pages end on a gray band.
- **Gallup's wordmark, nav and pictures:** the page is ImpactLoop's. It says ImpactLoop is not a Gallup product.

## What the critiques changed before the build

- **The release's real state:** the page says what this release is: synthetic data, one demo account, no sign-up or
  billing, no import and no connections. "Accounts are invitation-only" contradicted D35 and the sign-in page, so it
  is gone.
- **Promises:** no promise of a verdict for every intervention, and no "under two minutes", which has not been measured.
- **Who sees what:** leaders see unit-level figures and every approved summary, never a team.
- **Gallup:** no Gallup text quoted on the public page, and a plain statement that ImpactLoop is not a Gallup product.
- **The rules row:** it states the real evidence minimum: 3 of 4 baseline quarters, 2 after (4 for Q12), 4 responses
  and half the team, and 30 days to log. Every number is filled in from the rules engine's constants.
- **The hero:** Team V's final, High-confidence verdict, not Team C's interim one, whose turnover range passes −100 points.
- **Structure and look:**
  - Cut: the Key Features band and the closing band, which repeated other sections.
  - Moved: How It Works to the first black band.
  - Type and color: Gallup's heading sizes, light 18 px reading text, and colors that pass on the black bands.
  - Pictures: one height for the role panels, no overlapping picture composite, and compact buttons.

## What the review of the built page changed

Five reviewers read the built page, each on its own: design against Gallup's pages, a technical audit, the vendored
web-interface guidelines, a code review and the copy's truth. An adversarial verifier re-checked each one's findings.
Of 48 findings, 36 were confirmed, and all but one of those were applied.

- **Copy:**
  - Nothing promises a verdict for every intervention, and the page now names what never gets one.
  - The AI writes explanations in Ask only.
  - "Item Q12" means the survey item, not the survey.
  - Focus item, headline measures, the evidence and privacy minimums and the playbook are explained where they are used.
  - Only the summary's connecting wording can be edited.
  - The link preview carries the synthetic-data caption.
  - Every alt text is true of both its computer and its phone crop. The screenshot script now fails if an alt names a
    number its crop does not show.
- **Layout:**
  - Pictures keep their real size at every width: two columns start only where they fit, role screens run to the
    phone's edges, and the Ask screen is 342 px on a phone.
  - Hero copy and picture share one left edge.
  - Pricing's title sits above its card.
  - A content-width top rule above the rules section.
  - Crops end on the cards' own rules, with an inset outline instead of a border that shrank pictures by 2 px.
- **Behavior and accessibility:**
  - Every account link reads Open app when signed in.
  - In-page jumps meet the header's rule.
  - Focus clears a header that wraps under wider text spacing.
  - The black bands print black.
  - Non-breaking spaces keep numbers with their units; tier titles are balanced.
- **Tests:**
  - File checks no longer follow a redirect to sign-in.
  - Every stat-row sentence is built from the engine's constants.
  - Each picture carries its own caption.
  - The screenshot script ignores hidden text, fails on an unknown shot name, and always stops the server it started.
- **Not applied:** the refactor commit `dbac3ce` also carries the deletion of the first page's pictures, so that commit
  alone does not build a working page; the next commit does. Splitting it again would rewrite history, which the
  owner's brief rules out.

## Sources for the evidence

- Nielsen Norman Group: [homepage design principles](https://www.nngroup.com/articles/homepage-design-principles/),
  [scrolling and attention](https://www.nngroup.com/articles/scrolling-and-attention/),
  [B2B vs B2C](https://www.nngroup.com/articles/b2b-vs-b2c/), [B2B usability](https://www.nngroup.com/articles/b2b-usability/),
  [concise, scannable, objective writing](https://www.nngroup.com/articles/concise-scannable-and-objective-how-to-write-for-the-web/),
  [trustworthy design](https://www.nngroup.com/articles/trustworthy-design/),
  [images as content](https://www.nngroup.com/articles/photos-as-web-content/), [showing the price](https://www.nngroup.com/articles/show-price/),
  ["Get Started" buttons](https://www.nngroup.com/articles/get-started/), [false floors](https://www.nngroup.com/articles/illusion-of-completeness/),
  [scanning patterns](https://www.nngroup.com/articles/text-scanning-patterns-eyetracking/),
  [zigzag layouts](https://www.nngroup.com/articles/zigzag-page-layout/), [tabs](https://www.nngroup.com/articles/tabs-used-right/),
  [accordions](https://www.nngroup.com/articles/accordions-on-desktop/), [footers](https://www.nngroup.com/articles/footers/),
  [FAQs](https://www.nngroup.com/articles/faqs-deliver-value/).
- GOV.UK: [start-page pattern](https://design-system.service.gov.uk/patterns/start-using-a-service/),
  [why GDS avoids FAQs](https://gds.blog.gov.uk/2013/07/25/faqs-why-we-dont-have-them/).
- Studies: Darley and Smith 1993 ([doi](https://doi.org/10.1177/002224299305700408)), Eisend 2006
  ([doi](https://doi.org/10.1016/j.ijresmar.2005.11.001)), Morwitz et al. 1998 on partitioned prices, the Stanford
  [web credibility guidelines](https://credibility.stanford.edu/guidelines/), and the FTC's
  [online disclosure guidance](https://www.ftc.gov/sites/default/files/attachments/press-releases/ftc-staff-revises-online-advertising-disclosure-guidelines/130312dotcomdisclosures.pdf).
- Privacy thresholds as vendors document them: [Viva Glint](https://learn.microsoft.com/en-us/viva/glint/setup/viva-glint-survey-privacy),
  [Lattice](https://help.lattice.com/en-us/articles/16541513-choosing-strong-or-basic-anonymity-protection-in-engagement-surveys).
