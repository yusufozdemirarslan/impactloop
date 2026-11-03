# Demo account

ImpactLoop runs with one local demo account on synthetic data. It holds every role, and no other account can be added. It is seeded by `npm run setup` and `npm run reset-db`, never when `APP_ENV=production`. A freshly seeded database also holds one approved leadership summary for Q3 2026, so the Leader role has one to read. Open http://localhost:3000.

| Name | Role | Email | Password |
|---|---|---|---|
| Jordan Ellery | Every role | jordan.ellery@example.com | Harbor-Lantern-4821 |

Jordan signs in as the HR business partner and accepts the data-use notice once. To see another role, pick it under **Demo role** in the top bar and select **Switch**: the app opens that role's home screen and applies that role's limits. The bell shows each role's notices: a flag sent as HR business partner waits there for the Reviewer role.

| Demo role | What it shows | Try |
|---|---|---|
| HR business partner (at sign-in) | All four sites, 48 teams: Home, Ask, Interventions, Check-ins, Team results, Playbook, Leadership summary, Library, Menu | "Did adding weekly one-on-ones reduce turnover on Team C?" · "Summarize last quarter's intervention results for the steering committee." |
| People manager | Teams C and G only: Home, Ask, Interventions, Check-ins, Team results, Playbook, Library | "Did the flexible hours pilot reduce absenteeism on Team QQ?" (declined: not this manager's team) |
| Leader | Unit-level dashboard for all four sites and approved leadership summaries. No Ask and no team-level data | Read the approved Q3 2026 summary; approve a new one as HR business partner, then read it here |
| Reviewer | Review queue, risk register, reviewer modes, playbook, Data guide with planted stories and test reports. No Ask | Flag an answer as HR business partner, then switch here: the bell opens it in the Review queue to confirm, correct or retract |
| Administrator | Accounts, quarterly data loads and reset, library upkeep, menu (read-only). No results | Add the next quarter (Q4 2026) and read the seven load checks |
