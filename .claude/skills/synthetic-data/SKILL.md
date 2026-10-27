---
name: synthetic-data
description: Extend or regenerate ImpactLoop's synthetic dataset (teams, decisions, planted effects) with the fixed seed, refresh data/ground_truth.json, and verify it. Use whenever server/data/ or data/ changes.
---

# Synthetic data

All data is generated from seed `20261026` (`SEED` in `server/data/generator.ts`). Same seed, same bytes.

## Where to change things

| Change | File |
|---|---|
| Sites, departments, teams, sizes | `server/data/org.ts` |
| Planted decisions and their expected results | `server/data/planted.ts` |
| Ordinary decisions per type, "Other" types | `ORDINARY_QUOTA`, `ORDINARY_OTHERS` in `server/data/generator.ts` |
| Company-wide events | `companyShift` in `server/data/generator.ts` |
| Live-test questions for planted decisions | `PLANTED_QUESTIONS` in `server/data/export.ts` |
| Data contract (columns, allowed values) | `server/data/contract.ts` |

## Adding a planted decision

1. Add an entry to `PLANTED` with `expect` (state, label, tier, confidence, direction, nextStep).
2. Choose `exact: 'tier3'` (set against similar teams) or `'tier2'` (against its own baseline). Turnover is planted as whole `leavers` per quarter.
3. Keep effects at least twice the team's normal variation, a `focusDip` so values stay below 5, and `protectPool` so enough clean comparison teams remain.
4. Add its question to `PLANTED_QUESTIONS`.

## Regenerate and verify

```powershell
npm run data:generate
npm run data:verify
npm run reset-db
npm run test:unit
```

`data:verify` must print `deterministic: yes`, every planted story `ok`, and both false-start groups at or below 1 in 10. If a story fails, adjust its effect, `focusDip` or `protectPool` (not the rules). Commit `data/` and `server/data/` together.
