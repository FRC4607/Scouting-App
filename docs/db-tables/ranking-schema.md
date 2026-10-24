# Ranking Database Schema

## Table: `ranking_entries`

> **Migration:** `20261023000000_create_ranking_entries.ts`

All fields are **NOT NULL**. Each submitted comparison produces two rows (one per team compared), see `convertRanking` in `backend/src/conversions.ts`.

| Column | DB Type | Description | Possible Values |
|---|---|---|---|
| `id` | integer (auto-increment) | Primary key | Auto-generated |
| `better` | smallint (unsigned) | Team number of the better robot | 1–32767 |
| `worse` | smallint (unsigned) | Team number of the worse robot | 1–32767 |
| `diff` | smallint (unsigned) | Score difference | 0–32767 |
| `match` | smallint (unsigned) | Match number | 1–32767 |
| `incap` | boolean | Robot was incapacitated | `true` / `false` |
| `scouted_time` | datetime | Timestamp of scouting entry | ISO datetime |
