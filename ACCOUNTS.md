# Demo accounts

One local demo account per role, on synthetic data. They are seeded by `npm run setup` and `npm run reset-db`, never when `APP_ENV=production`. Each account accepts the data-use notice on its first sign-in. Open http://localhost:3000.

For a short demo, use Jordan Ellery: one account that sees every team and every everyday screen. The other four show what each role is limited to.

| Name | Role | Email | Password | What they can see | Try |
|---|---|---|---|---|---|
| Jordan Ellery | HR business partner | jordan.ellery@example.com | Harbor-Lantern-4821 | All four sites: 48 teams (A to Z and AA to ZZ). Home, Ask, Interventions, Check-ins, Team results, Playbook, Leadership summary, Library, Menu | "Did adding weekly one-on-ones reduce turnover on Team C?" · "Did the flexible hours pilot reduce absenteeism on Team QQ?" · "Summarize last quarter's intervention results for the steering committee." |
| Sam Whitlock | People manager | sam.whitlock@example.com | Willow-Signal-2648 | Teams C and G (Ashford Customer Service) only. Home, Ask, Interventions, Check-ins, Team results, Playbook, Library | "Did weekly one-on-ones reduce turnover on Team C?" · "Did the flexible hours pilot reduce absenteeism on Team QQ?" (declined: not Sam's team) |
| Avery Lindqvist | Leader | avery.lindqvist@example.com | Summit-Orchard-3416 | Unit-level dashboard for all four sites and approved leadership summaries. No Ask and no team-level data | Home: follow-through by unit for Q3 2026 · Leadership summary: read the approved summary after Jordan approves one |
| Morgan Adeyemi | Reviewer | morgan.adeyemi@example.com | Falcon-Tide-8253 | Review queue, risk register, reviewer modes, playbook, Data guide with planted stories and test reports. No Ask | Review queue: confirm, correct or retract a flagged answer · Data guide: check the planted stories and the false-start test |
| Riley Tanaka | Administrator | riley.tanaka@example.com | Beacon-Quarry-6107 | Accounts, quarterly data loads and reset, library upkeep, menu (read-only). No results | Administration: add the next quarter (Q4 2026) and read the seven load checks · Invite a manager and link them to a team |
