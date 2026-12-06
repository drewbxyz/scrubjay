-- psql -v lower="'2026-06-30 11:45'" -v comparison='>' -f expiry-plan.sql
-- Use lower="'2026-07-07 11:30'" and comparison='>=' for a resumed 15-minute pass.
EXPLAIN (ANALYZE, BUFFERS)
SELECT o.species_code || ':' || o.sub_id, s.channel_id
FROM observations o
JOIN locations l ON l.id = o.location_id
JOIN channel_ebird_subscriptions s ON s.active AND s.state_code = l.state_code
    AND (s.county_code = l.county_code OR s.county_code = '*')
LEFT JOIN filtered_species f ON f.channel_id = s.channel_id AND f.common_name = o.common_name
LEFT JOIN deliveries d ON d.alert_kind = 'ebird' AND d.alert_id = o.species_code || ':' || o.sub_id
    AND d.channel_id = s.channel_id
WHERE o.created_at :comparison :lower::timestamp AND o.created_at <= timestamp '2026-07-07 11:45'
    AND f.channel_id IS NULL AND d.alert_id IS NULL;
