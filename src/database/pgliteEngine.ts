import type { PGlite } from "@electric-sql/pglite";
import type { DatabaseEngine, QueryResult } from "./types";
import { normalizePgValue } from "./pgNormalize";

/** A table name: letters (Latin-1 and Latin Extended included), digits and _ */
const BARE_NAME = /^[a-zA-Z_\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F][a-zA-Z0-9_\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F]*$/;

export class PgliteEngine implements DatabaseEngine {
  readonly engine = "postgresql" as const;
  private db: PGlite;

  constructor(db: PGlite) {
    this.db = db;
  }

  async exec(sql: string): Promise<QueryResult[]> {
    // rowMode "array" returns each row as a positional array aligned with `fields`.
    // Object mode keys rows by column name, which silently collapses duplicate column
    // names (e.g. `SELECT namn, namn` or self-joins) down to a single value.
    const results = await this.db.exec(sql, { rowMode: "array" });
    return results.map(r => ({
      columns: r.fields.map(f => f.name),
      values: (r.rows as unknown[][]).map(row =>
        row.map((val, i) => normalizePgValue(val, r.fields[i].dataTypeID)),
      ),
    }));
  }

  async getViews(): Promise<{ name: string; query: string }[]> {
    const res = await this.db.query<{ viewname: string; definition: string }>(
      "SELECT viewname, definition FROM pg_views WHERE schemaname = 'public'"
    );
    return res.rows.map(r => ({
      name: r.viewname,
      query: `CREATE VIEW ${r.viewname} AS ${r.definition}`,
    }));
  }

  async getSchema(): Promise<Record<string, string[]>> {
    const res = await this.db.query<{ table_name: string; column_name: string }>(
      "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' ORDER BY table_name, ordinal_position"
    );
    const schema: Record<string, string[]> = {};
    for (const row of res.rows) {
      if (!schema[row.table_name]) schema[row.table_name] = [];
      schema[row.table_name].push(row.column_name);
    }
    return schema;
  }

  async validateStatements(sql: string): Promise<string | null> {
    if (!sql.trim()) return null;

    // Let PostgreSQL parse the statement boundary. A string-based semicolon
    // counter misclassifies semicolons in comments, dollar-quoted strings, and
    // other valid PostgreSQL syntax.
    try {
      await this.db.query(`EXPLAIN ${sql}`);
      return null;
    } catch (e) {
      const message = (e as Error).message;
      if (/multiple commands/i.test(message)) return "multiple_statements";
      return message;
    }
  }

  async getColumnNames(sql: string): Promise<string[]> {
    // A bare table name: let PostgreSQL resolve it, so case folding is its own
    // (unquoted names are lower-cased in A–Z only: ANSTÄLLD is stored as anstÄlld)
    if (BARE_NAME.test(sql.trim())) {
      const tableName = sql.trim();
      try {
        const res = await this.db.query(`SELECT * FROM ${tableName} LIMIT 0`);
        return res.fields.map(f => f.name);
      } catch {
        throw new Error(`Table '${tableName}' does not exist`);
      }
    }

    // For complex expressions, probe with LIMIT 0
    const probeSQL = `SELECT * FROM (${sql}) AS _probe LIMIT 0`;
    const res = await this.db.query(probeSQL);
    return res.fields.map(f => f.name);
  }

  async close(): Promise<void> {
    await this.db.close();
  }
}
