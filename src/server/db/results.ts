// What result screens show: every report of an event as it counts now, and where the missing ones are.
import type { NewResults, Row } from "../../shared/api.ts";
import { eventAnalysis } from "./events.ts";
import type { Sql } from "./open.ts";
import { TIME } from "./reports.ts";

/** Everything since number after. Whoever is not an admin does not see who has scouted. */
export async function newResults(db: Sql, event: string, after: number, withNames: boolean, analysisAt = ""): Promise<NewResults> {
  // An answer that does not fit counts as left empty. Without its key it would read as if nobody had been asked. But one to a question that
  // no form has ever had is of use to nobody, and one report could have so many of them that every phone would load megabytes.
  const [rows, held, phones, analysis] = await Promise.all([
    db.query<Row>(`
      select id, number, counted, form, match, team, seat, case when $3 then scout else '' end as scout, outcome,
        answers || (select coalesce(jsonb_object_agg(key, null::text), '{}') from jsonb_object_keys(problems) key
          where key in (select question from app.columns)) as answers,
        ${TIME} as "savedAt"
      from app.reports where event = $1 and number > $2 order by number`, [event, after, withNames]),
    db.query<NewResults["held"][number]>(`
      select h->>'form' as form, h->>'match' as match, h->>'team' as team, h->>'seat' as seat, h ? 'begun' as begun,
        case when $2 then d.name else '' end as name
      from app.devices d, jsonb_array_elements(d.holds) h
      where h->>'event' = $1 and h->>'form' in (select id from app.designs) and coalesce(h->>'match', h->>'team') is not null
        and not exists (select from app.reports r where r.id = h->>'id') order by d.name limit 2000`, [event, withNames]),
    db.query<NewResults["phones"][number]>(`
      select name, waiting, unfinished, seen_at as "seenAt" from app.devices
      where $1 and joined_at is not null order by waiting desc, seen_at`, [withNames]),
    event ? eventAnalysis(db, event) : null,
  ]);
  return {
    rows: [...(after ? await movedAway(db, event) : []), ...rows],
    upTo: rows.at(-1)?.number ?? after,
    held,
    phones,
    ...(analysis && analysis.updatedAt !== analysisAt && { analysis }),
  };
}

/** Reports that were in this event once and are in another one now. Its numbers do not tell, and a phone would count them here for ever. */
const movedAway = (db: Sql, event: string): Promise<Row[]> => db.query<Row>(`
  select id, 0 as number, false as counted, form, match, team, seat, '' as scout, outcome, '{}'::jsonb as answers, '' as "savedAt"
  from app.reports r where event <> $1 and (sent->>'event' = $1
    or earlier @> jsonb_build_array(jsonb_build_object('report', jsonb_build_object('event', $1::text)))
    or exists (select from app.fixes f where f.report = r.id and f.field = 'event' and f.value = to_jsonb($1::text)))`, [event]);
