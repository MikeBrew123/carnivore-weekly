-- CW citable-data snapshot: /data/carnivore-calculator-stats/
--
-- Read-only. Run it against Supabase project kwtdpvnjewtahuxjyltn (main session,
-- Supabase connector), save the single JSON value it returns as
-- data/citable-stats/cw-calculator-stats-<YYYY-MM>.json, then run
-- scripts/build_calculator_stats_page.py.
--
-- Privacy: returns COUNTS AND MEDIANS ONLY. No email, name, id, token or free text
-- leaves the database. Any group under 50 people comes back as null (the 50-person
-- floor is applied here, so a small cell never reaches the public repo), and the
-- page generator refuses to render any published count under 50 as a second check.
--
-- Cohort: CW calculator, finished free results (step 3+), sex present, age 18-100,
-- test/staff emails removed. Change the cutoff (exclusive, Pacific midnight) per refresh.
--
-- STAFF_TEST_EMAIL_REGEX is a placeholder: the real pattern names the owner's own
-- addresses, so it is kept out of this public repo. It is in the private scope note
-- (BSM vault: 01 Carnivore Weekly/Legacy Project/reports/citable-data-scope-2026-12-16.md,
-- section "Step 2: refresh recipe"). Substitute it before running.
with params as (
  select timestamptz '2026-12-16 00:00 America/Vancouver' as cutoff, 50 as floor_n
),
base as (
  select lower(sex) as sex,
    case when age < 35 then '18-34' when age < 45 then '35-44' when age < 55 then '45-54'
         when age < 65 then '55-64' else '65+' end as age_band,
    lower(diet_type) as diet, lower(goal) as goal, deficit_percentage,
    case when lower(weight_unit) in ('kg','kgs') then weight_value * 2.20462 else weight_value end as wt_lb,
    goal_weight_lb, created_at
  from calculator_sessions_v2, params
  where source = 'cw' and step_completed >= 3 and sex is not null and age between 18 and 100
    and created_at < params.cutoff
    and (email is null or email !~* 'STAFF_TEST_EMAIL_REGEX')
),
lose_gw as (
  select sex, wt_lb - goal_weight_lb as lb, (wt_lb - goal_weight_lb) / wt_lb as pct
  from base
  where goal = 'lose' and goal_weight_lb is not null and goal_weight_lb < wt_lb and goal_weight_lb > 70
),
cells as (
  select 'sex' as cut, sex as k1, null::text as k2, count(*) as n from base group by sex
  union all select 'age', age_band, null, count(*) from base group by age_band
  union all select 'sex_age', sex, age_band, count(*) from base group by sex, age_band
  union all select 'diet', diet, null, count(*) from base group by diet
  union all select 'goal', goal, null, count(*) from base group by goal
  union all select 'goal_sex', goal, sex, count(*) from base group by goal, sex
  union all select 'deficit', deficit_percentage::text, null, count(*) from base where goal = 'lose' group by deficit_percentage
)
select json_build_object(
  'source', 'calculator_sessions_v2 (CW, finished free results)',
  'floor_n', (select floor_n from params),
  'n', (select count(*) from base),
  'first_date', (select min(created_at at time zone 'America/Vancouver')::date from base),
  'last_date', (select max(created_at at time zone 'America/Vancouver')::date from base),
  'n_lose', (select count(*) from base where goal = 'lose'),
  'cells', (select json_agg(json_build_object('cut', cut, 'k1', k1, 'k2', k2,
              'n', case when n < (select floor_n from params) then null else n end)
            order by cut, k1, k2) from cells),
  'goal_weight', (select json_agg(json_build_object('sex', sex,
              'n', case when n < (select floor_n from params) then null else n end,
              'median_lb', case when n < (select floor_n from params) then null else med end,
              'p25_lb', case when n < (select floor_n from params) then null else p25 end,
              'p75_lb', case when n < (select floor_n from params) then null else p75 end,
              'median_pct', case when n < (select floor_n from params) then null else medpct end) order by sex)
            from (select sex, count(*) as n,
                    round(percentile_cont(0.5) within group (order by lb)::numeric) as med,
                    round(percentile_cont(0.25) within group (order by lb)::numeric) as p25,
                    round(percentile_cont(0.75) within group (order by lb)::numeric) as p75,
                    round((percentile_cont(0.5) within group (order by pct) * 100)::numeric, 1) as medpct
                  from lose_gw group by sex) g)
) as snapshot;
