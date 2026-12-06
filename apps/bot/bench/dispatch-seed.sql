-- Load once into an empty, migrated, disposable PostgreSQL database.
INSERT INTO locations (id, county, county_code, state, state_code, lat, lng, name, is_private)
SELECT 'L' || i, 'county' || (i % 60), 'C' || (i % 60),
       'state' || (i % 2), 'R' || (i % 2), 37, -122, 'hotspot' || i, false
FROM generate_series(0, 1999) i;

INSERT INTO channel_ebird_subscriptions (channel_id, state_code, county_code)
SELECT 'ch' || i, 'R' || (i % 2), CASE WHEN i < 6 THEN '*' ELSE 'C' || (i % 60) END
FROM generate_series(0, 119) i;
INSERT INTO channel_ebird_subscriptions (channel_id, state_code, county_code)
VALUES ('ch0', 'R0', 'C0');
INSERT INTO filtered_species (common_name, channel_id) VALUES ('bird0', 'ch7');

INSERT INTO observations (
    species_code, sub_id, common_name, scientific_name, location_id, observation_date,
    how_many, observation_valid, observation_reviewed, presence_noted, has_comments, created_at
)
SELECT 'sp' || (i % 149), 's' || i, 'bird' || (i % 149), 'species' || (i % 149),
       'L' || (i % 2000), timestamp '2026-07-07 12:00' - i * interval '8 seconds',
       1, true, i % 10 = 0, false, false, timestamp '2026-07-07 12:00' - i * interval '8 seconds'
FROM generate_series(1, 150000) i;

INSERT INTO deliveries (alert_kind, alert_id, channel_id)
SELECT DISTINCT 'ebird', o.species_code || ':' || o.sub_id, s.channel_id
FROM observations o
JOIN locations l ON l.id = o.location_id
JOIN channel_ebird_subscriptions s ON s.state_code = l.state_code AND s.county_code IN ('*', l.county_code);

VACUUM ANALYZE;
