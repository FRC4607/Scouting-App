import type { Knex } from "knex";

// Creates the ranking_entries table used by the RankingEntry model and the
// "ranking" branch of the /api endpoint. Column shape follows
// schemas/ranking_entry.schema.json.
export async function up(knex: Knex): Promise<void> {
  // Guard so an existing table (for example one created by hand or by an older
  // migration that is no longer in this folder) is left untouched.
  if (await knex.schema.hasTable("ranking_entries")) return;

  await knex.schema.createTable("ranking_entries", (table) => {
    table.increments("id").notNullable();
    table.smallint("better").notNullable().unsigned(); // team number judged better
    table.smallint("worse").notNullable().unsigned(); // team number judged worse
    table.smallint("diff").notNullable().unsigned(); // score difference
    table.smallint("match").notNullable().unsigned(); // match number
    table.boolean("incap").notNullable(); // robot was incapacitated
    table.datetime("scouted_time").notNullable();
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("ranking_entries");
}
