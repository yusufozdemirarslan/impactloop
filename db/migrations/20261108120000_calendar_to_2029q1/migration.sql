-- The calendar runs to 2029Q1 (D185): a database seeded before then gets its two new quarters, as in
-- data/csv/quarters.csv. A new database has an empty Quarter table here and gets every quarter from the seed, so nothing
-- is inserted into it; a quarter that is already there is left as it is.
INSERT INTO "Quarter" ("id", "label", "short", "season", "surveyKind", "firstDay", "lastDay", "surveyOpens", "surveyCloses", "arrives", "loaded")
SELECT v.*
FROM (
  VALUES
    ('2028Q4', 'Q4 2028', 'Q4 ''28', 4, 'Annual survey', '2028-10-01', '2028-12-31', '2028-12-01', '2028-12-14', '2029-01-01', false),
    ('2029Q1', 'Q1 2029', 'Q1 ''29', 1, 'Pulse survey', '2029-01-01', '2029-03-31', '2029-03-01', '2029-03-14', '2029-04-01', false)
) AS v ("id", "label", "short", "season", "surveyKind", "firstDay", "lastDay", "surveyOpens", "surveyCloses", "arrives", "loaded")
WHERE EXISTS (SELECT 1 FROM "Quarter")
ON CONFLICT ("id") DO NOTHING;
