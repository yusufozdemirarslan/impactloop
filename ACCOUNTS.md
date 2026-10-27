# Demo accounts

Local demo accounts on synthetic data. They are seeded by `npm run setup` and `npm run reset-db`, never when `APP_ENV=production`. Each account accepts the data-use notice on its first sign-in. Open http://localhost:3000.

| Name | Role | Email | Password | What they can see | Try |
|---|---|---|---|---|---|
| Jordan Ellery | HR business partner | jordan.ellery@example.com | Harbor-Lantern-4821 | Ashford and Bellmont Centers: 24 teams (A to Z). Home, Ask, Interventions, Check-ins, Team results, Playbook, Leadership summary, Library, Menu | "Did adding weekly one-on-ones reduce turnover on Team C?" · "Summarize last quarter's intervention results for the steering committee." |
| Priya Raman | HR business partner | priya.raman@example.com | Cedar-Meadow-7395 | Carrow and Dunmore Centers: 24 teams (AA to ZZ). Same screens as Jordan | "Did the flexible hours pilot reduce absenteeism on Team QQ?" · "Did no-meeting Wednesdays raise productivity on Team CC?" |
| Sam Whitlock | People manager | sam.whitlock@example.com | Willow-Signal-2648 | Teams C and G (Ashford Customer Service) only. Home, Ask, Interventions, Check-ins, Team results, Playbook, Library | "Did weekly one-on-ones reduce turnover on Team C?" · "Did the meetings help?" (asks which team) |
| Dana Okafor | People manager | dana.okafor@example.com | Copper-Ridge-5170 | Team D (Ashford Card Disputes and Fraud) only | "Did workload rebalancing on Team D work?" · "What has worked for similar teams to reduce turnover?" |
| Luis Ortega | People manager | luis.ortega@example.com | Granite-Bloom-9032 | Team QQ (Dunmore Customer Service) only | "Absenteeism fell on Team QQ after the flexible hours pilot. Did the pilot do that?" · "How has absenteeism on Team QQ changed week by week?" |
| Avery Lindqvist | Leader | avery.lindqvist@example.com | Summit-Orchard-3416 | Unit-level dashboard for all four sites and approved leadership summaries. No Ask and no team-level data | Home: follow-through by unit for Q3 2026 · Leadership summary: read the approved summary after an HR business partner approves one |
| Morgan Adeyemi | Reviewer | morgan.adeyemi@example.com | Falcon-Tide-8253 | Review queue, risk register, reviewer modes, playbook, Data guide with planted stories and test reports. No Ask | Review queue: confirm, correct or retract a flagged answer · Data guide: check the planted stories and the false-start test |
| Riley Tanaka | Administrator | riley.tanaka@example.com | Beacon-Quarry-6107 | Accounts, quarterly data loads and reset, library upkeep, menu (read-only). No results | Administration: add the next quarter (Q4 2026) and read the seven load checks · Invite a manager and link them to a team |
