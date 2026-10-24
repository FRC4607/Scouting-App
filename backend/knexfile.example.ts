import type { Knex } from "knex";

// Copy this file to knexfile.ts (gitignored) and fill in your own settings.
//
// - development: local SQLite file via the better-sqlite3 driver. Used by
//   `npm run knex-migrate` and by the backend when NODE_ENV=development.
// - staging / production: PostgreSQL. The Docker image runs with
//   NODE_ENV=production and migrates with `--env production`, so the
//   production block is the one that matters for deployments.

const config: { [key: string]: Knex.Config } = {
  development: {
    client: "better-sqlite3",
    connection: {
      filename: "./dev.sqlite3"
    },
    useNullAsDefault: true
  },

  staging: {
    client: "postgresql",
    connection: {
      host: "localhost",
      database: "my_db",
      user: "username",
      password: "password"
    },
    pool: {
      min: 2,
      max: 10
    },
    migrations: {
      tableName: "knex_migrations"
    }
  },

  production: {
    client: "postgresql",
    connection: {
      host: "localhost",
      database: "my_db",
      user: "username",
      password: "password"
    },
    pool: {
      min: 2,
      max: 10
    },
    migrations: {
      tableName: "knex_migrations"
    }
  }

};

export default config;

module.exports = config;
