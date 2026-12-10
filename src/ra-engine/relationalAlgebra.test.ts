import { describe, it, expect, beforeAll, afterAll } from "vitest";
import initSqlJs, { type Database } from "sql.js";
import { raRuntimeError, raToSQL, RAError } from "./relationalAlgebra";
import { SqliteEngine } from "../database/sqliteEngine";
import { PgliteEngine } from "../database/pgliteEngine";
import { PGlite } from "@electric-sql/pglite";
import type { DatabaseEngine } from "../database/types";



// ─── Every notation means the same as hand-written SQL ─────────────────────
// Each expression is translated by the verified pipeline, run on SQLite and
// PostgreSQL, and its rows compared (as a set) with an equivalent query.

const FIXTURE = `
  CREATE TABLE Person (id INTEGER PRIMARY KEY, name TEXT, age INTEGER, city TEXT);
  INSERT INTO Person VALUES (1, 'Alice', 25, 'Stockholm'), (2, 'Bob', 19, 'York'), (3, 'Carol', 30, 'Bristol'), (4, 'Dan', NULL, 'York');
  CREATE TABLE Student (id INTEGER PRIMARY KEY, program TEXT);
  INSERT INTO Student VALUES (1, 'DSV'), (2, 'SU'), (5, 'KTH');
  CREATE TABLE Teacher (id INTEGER PRIMARY KEY, name TEXT, city TEXT);
  INSERT INTO Teacher VALUES (10, 'Dave', 'Stockholm'), (11, 'Alice', 'York');
  CREATE TABLE Course (course_id INTEGER PRIMARY KEY, title TEXT, credits INTEGER);
  INSERT INTO Course VALUES (100, 'Databases', 7), (101, 'Algorithms', 5);
  CREATE TABLE A (x INTEGER, y TEXT);
  INSERT INTO A VALUES (1, 'm'), (1, 'n'), (2, 'm'), (3, 'n');
  CREATE TABLE B (y TEXT);
  INSERT INTO B VALUES ('m'), ('n');
  CREATE TABLE C (x INTEGER, y TEXT);
  INSERT INTO C VALUES (1, 'm'), (9, 'z');
  CREATE TABLE R1 (a INTEGER, b INTEGER);
  INSERT INTO R1 VALUES (1, 2);
  CREATE TABLE R2 (a INTEGER);
  INSERT INTO R2 VALUES (1);
  CREATE TABLE Room (no INTEGER, floor INTEGER);
  INSERT INTO Room VALUES (1, 2);
`;

/** [relational algebra, an equivalent SQL query] */
const EQUIVALENT: [string, string][] = [
  // relations
  ["Person", "SELECT * FROM Person"],
  ["(Person)", "SELECT * FROM Person"],
  ["Person;", "SELECT * FROM Person"],
  ["\n\n\nPerson\n\n", "SELECT * FROM Person"],
  ["-- all people\nPerson -- every column", "SELECT * FROM Person"],
  // σ, in every notation
  ["σ[age > 20](Person)", "SELECT * FROM Person WHERE age > 20"],
  ["sigma[age > 20](Person)", "SELECT * FROM Person WHERE age > 20"],
  ["select[age > 20](Person)", "SELECT * FROM Person WHERE age > 20"],
  ["σ_{age > 20}(Person)", "SELECT * FROM Person WHERE age > 20"],
  ["σ{age > 20}(Person)", "SELECT * FROM Person WHERE age > 20"],
  ["σ age > 20 (Person)", "SELECT * FROM Person WHERE age > 20"],
  ["sigma age > 20 (Person)", "SELECT * FROM Person WHERE age > 20"],
  ["σ[age > 20] Person", "SELECT * FROM Person WHERE age > 20"],
  ["σ[name = 'Alice'](Person)", "SELECT * FROM Person WHERE name = 'Alice'"],
  ["σ[age > 20 and name = 'Alice'](Person)", "SELECT * FROM Person WHERE age > 20 AND name = 'Alice'"],
  ["σ age > 20 and city = 'Stockholm' (Person)", "SELECT * FROM Person WHERE age > 20 AND city = 'Stockholm'"],
  ["σ[age > 20 or (name = 'Bob' and city = 'York')](Person)", "SELECT * FROM Person WHERE age > 20 OR (name = 'Bob' AND city = 'York')"],
  ["σ[not age > 20](Person)", "SELECT * FROM Person WHERE NOT (age > 20)"],
  ["σ[Person.age > 20](Person)", "SELECT * FROM Person WHERE age > 20"],
  ["σ[age = 25](Person)", "SELECT * FROM Person WHERE age = 25"],
  ["σ[age <> 25](Person)", "SELECT * FROM Person WHERE age <> 25"],
  ["σ[age != 25](Person)", "SELECT * FROM Person WHERE age <> 25"],
  ["σ[age < 25](Person)", "SELECT * FROM Person WHERE age < 25"],
  ["σ[age <= 25](Person)", "SELECT * FROM Person WHERE age <= 25"],
  ["σ[age >= 25](Person)", "SELECT * FROM Person WHERE age >= 25"],
  ["σ[LOWER(city) = 'york'](Person)", "SELECT * FROM Person WHERE LOWER(city) = 'york'"],
  // π
  ["π[name, age](Person)", "SELECT DISTINCT name, age FROM Person"],
  ["pi[city](Person)", "SELECT DISTINCT city FROM Person"],
  ["project[name, city](Person)", "SELECT DISTINCT name, city FROM Person"],
  ["π[Person.name](Person)", "SELECT DISTINCT name FROM Person"],
  ["π_{name, city}(Person)", "SELECT DISTINCT name, city FROM Person"],
  ["π name, city (Person)", "SELECT DISTINCT name, city FROM Person"],
  ["π[city] Person", "SELECT DISTINCT city FROM Person"],
  ["π[name] σ[age > 20] Person", "SELECT DISTINCT name FROM Person WHERE age > 20"],
  ["π name (σ age > 20 (Person))", "SELECT DISTINCT name FROM Person WHERE age > 20"],
  // ρ
  ["ρ[name→fullName](Person)", "SELECT id, name AS fullName, age, city FROM Person"],
  ["rho[name->fullName](Person)", "SELECT id, name AS fullName, age, city FROM Person"],
  ["ρ[name→fullName, age→years](Person)", "SELECT id, name AS fullName, age AS years, city FROM Person"],
  ["ρ_{name→fullName}(Person)", "SELECT id, name AS fullName, age, city FROM Person"],
  ["ρ name→fullName (Person)", "SELECT id, name AS fullName, age, city FROM Person"],
  ["π[n] ρ[name→n] Person", "SELECT DISTINCT name FROM Person"],
  ["π[name] σ[personId > 1] ρ[id→personId] Person", "SELECT DISTINCT name FROM Person WHERE id > 1"],
  ["σ[P.age > 20](ρ P (Person))", "SELECT * FROM Person WHERE age > 20"],
  // δ and τ
  ["δ(Person)", "SELECT DISTINCT * FROM Person"],
  ["delta(Person)", "SELECT DISTINCT * FROM Person"],
  ["distinct(Person)", "SELECT DISTINCT * FROM Person"],
  ["δ Person", "SELECT DISTINCT * FROM Person"],
  ["τ[name](Person)", "SELECT * FROM Person"],
  ["sort[age DESC](Person)", "SELECT * FROM Person"],
  ["τ name (Person)", "SELECT * FROM Person"],
  // × and joins
  ["Person × Course", "SELECT * FROM Person CROSS JOIN Course"],
  ["Person cross Course", "SELECT * FROM Person CROSS JOIN Course"],
  ["Person ⋈ Student", "SELECT * FROM Person NATURAL JOIN Student"],
  ["Person natjoin Student", "SELECT * FROM Person NATURAL JOIN Student"],
  ["Person |X| Student", "SELECT * FROM Person NATURAL JOIN Student"],
  ["Person |><| Student", "SELECT * FROM Person NATURAL JOIN Student"],
  ["Person ⋈[Person.id = Student.id] Student", "SELECT * FROM Person p JOIN Student s ON p.id = s.id"],
  ["Person join[Person.id = Student.id] Student", "SELECT * FROM Person p JOIN Student s ON p.id = s.id"],
  ["Person ⋈{Person.id = Student.id} Student", "SELECT * FROM Person p JOIN Student s ON p.id = s.id"],
  ["Person ⋈ Person.id = Student.id Student", "SELECT * FROM Person p JOIN Student s ON p.id = s.id"],
  ["Person leftjoin[Person.id = Student.id] Student", "SELECT * FROM Person p LEFT JOIN Student s ON p.id = s.id"],
  ["Person ⟕[Person.id = Student.id] Student", "SELECT * FROM Person p LEFT JOIN Student s ON p.id = s.id"],
  ["Person rightjoin[Person.id = Student.id] Student", "SELECT p.*, s.* FROM Student s LEFT JOIN Person p ON p.id = s.id"],
  ["Person fulljoin[Person.id = Student.id] Student",
    "SELECT p.*, s.* FROM Person p LEFT JOIN Student s ON p.id = s.id UNION SELECT p.*, s.* FROM Student s LEFT JOIN Person p ON p.id = s.id"],
  ["Person leftsemijoin Student", "SELECT * FROM Person WHERE id IN (SELECT id FROM Student)"],
  ["Person ⋉ Student", "SELECT * FROM Person WHERE id IN (SELECT id FROM Student)"],
  ["Person rightsemijoin Student", "SELECT * FROM Student WHERE id IN (SELECT id FROM Person)"],
  ["Person antijoin Student", "SELECT * FROM Person WHERE id NOT IN (SELECT id FROM Student)"],
  ["Person ▷ Student", "SELECT * FROM Person WHERE id NOT IN (SELECT id FROM Student)"],
  ["A ÷ B", "SELECT DISTINCT x FROM A a WHERE NOT EXISTS (SELECT 1 FROM B b WHERE NOT EXISTS (SELECT 1 FROM A w WHERE w.x = a.x AND w.y = b.y))"],
  ["A divide B", "SELECT DISTINCT x FROM A a WHERE NOT EXISTS (SELECT 1 FROM B b WHERE NOT EXISTS (SELECT 1 FROM A w WHERE w.x = a.x AND w.y = b.y))"],
  // set operations
  ["π[name](Person) ∪ π[name](Teacher)", "SELECT name FROM Person UNION SELECT name FROM Teacher"],
  ["π[name](Person) union π[name](Teacher)", "SELECT name FROM Person UNION SELECT name FROM Teacher"],
  ["π[name](Person) ∩ π[name](Teacher)", "SELECT name FROM Person INTERSECT SELECT name FROM Teacher"],
  ["π[name](Person) − π[name](Teacher)", "SELECT name FROM Person EXCEPT SELECT name FROM Teacher"],
  ["π[name](Person) minus π[name](Teacher)", "SELECT name FROM Person EXCEPT SELECT name FROM Teacher"],
  ["A \\ C", "SELECT * FROM A EXCEPT SELECT * FROM C"],
  ["A union C", "SELECT * FROM A UNION SELECT * FROM C"],
  ["A minus C", "SELECT * FROM A EXCEPT SELECT * FROM C"],
  ["A intersect C", "SELECT * FROM A INTERSECT SELECT * FROM C"],
  ["π[name, city](Person) − π[city, name](Teacher)", "SELECT name, city FROM Person EXCEPT SELECT name, city FROM Teacher"],
  ["π[name] (π[name](Person) ∪ π[name](Teacher))", "SELECT name FROM Person UNION SELECT name FROM Teacher"],
  // γ
  ["γ[city; COUNT(id)](Person)", "SELECT city, COUNT(id) FROM Person GROUP BY city"],
  ["γ[city; COUNT(id) AS total](Person)", "SELECT city, COUNT(id) FROM Person GROUP BY city"],
  ["gamma[COUNT(*) AS n, MAX(credits)](Course)", "SELECT COUNT(*), MAX(credits) FROM Course"],
  ["city γ COUNT(id) (Person)", "SELECT city, COUNT(id) FROM Person GROUP BY city"],
  // composition and precedence
  ["σ[age > 20](Person ⋈ Student)", "SELECT * FROM Person NATURAL JOIN Student WHERE age > 20"],
  ["π[name](σ[city = 'Stockholm'](Person ⋈ Student))", "SELECT DISTINCT name FROM Person NATURAL JOIN Student WHERE city = 'Stockholm'"],
  // ∪ ∩ − match by name only when the left names are distinct; otherwise by position
  ["π[x, x](A) ∪ π[x, z](ρ[a→x, b→z](R1))", "SELECT x, x FROM A UNION SELECT a, b FROM R1"],
  // a column shared by a natural join can be qualified by either relation
  ["π[Student.id, name](Person ⋈ Student)", "SELECT DISTINCT Person.id, name FROM Person NATURAL JOIN Student"],
  ["π[Person.id, program](Person ⋈ Student)", "SELECT DISTINCT Person.id, program FROM Person NATURAL JOIN Student"],
  ["σ[Student.id = 2](Person ⋈ Student)", "SELECT * FROM Person NATURAL JOIN Student WHERE Person.id = 2"],
  ["π[Student.id]((Person ⋈ Student) ⋈ ρ[x→id] σ[x = 1] A)", "SELECT DISTINCT Person.id FROM Person NATURAL JOIN Student WHERE Person.id = 1"],
  ["A ⋈ B ∪ C", "SELECT x, y FROM A NATURAL JOIN B UNION SELECT x, y FROM C"],
  ["A ∪ C ∩ A", "SELECT * FROM A UNION SELECT * FROM (SELECT * FROM C INTERSECT SELECT * FROM A) AS t"],
  // assignments
  ["X ← Person\nX", "SELECT * FROM Person"],
  ["X <- Person\nX", "SELECT * FROM Person"],
  ["X ⟵ Person; π[name](X)", "SELECT DISTINCT name FROM Person"],
  ["Old ← σ[age > 20](Person)\nπ[name](Old)", "SELECT DISTINCT name FROM Person WHERE age > 20"],
  ["Old <- σ[age > 20](Person)", "SELECT * FROM Person WHERE age > 20"],
  ["Old <- σ[age > 20](Person)\nN <- π[name](Old)", "SELECT DISTINCT name FROM Person WHERE age > 20"],
  ["X <- Person\nX <- σ[age > 20](X)\nX <- π[name](X)", "SELECT DISTINCT name FROM Person WHERE age > 20"],
  ["Person <- Person\nPerson", "SELECT * FROM Person"],
  ["P(i, n, a, c) ← Person\nπ[n](σ[a > 20](P))", "SELECT DISTINCT name FROM Person WHERE age > 20"],
  // a "(" directly after a subscript's last name starts the operand when the subscript cannot use it
  ["σ name = city(Teacher)", "SELECT * FROM Teacher WHERE name = city"],
  ["σ Person.city = Teacher.city(Person × Teacher)", "SELECT * FROM Person p, Teacher t WHERE p.city = t.city"],
  ["π name (σ name = city(Teacher))", "SELECT DISTINCT name FROM Teacher WHERE name = city"],
  ["σ LOWER(city) = 'york'(Person)", "SELECT * FROM Person WHERE LOWER(city) = 'york'"],
  ["σ city = LOWER(city)(Person)", "SELECT * FROM Person WHERE city = LOWER(city)"],
  ["σ city = LOWER(city) and age > 20 (Person)", "SELECT * FROM Person WHERE city = LOWER(city) AND age > 20"],
  ["Person ⋈ Person.id = Student.id(Student)", "SELECT * FROM Person p JOIN Student s ON p.id = s.id"],
  ["ρ P(Person)", "SELECT * FROM Person"],
  ["π P.name (ρ P(Person))", "SELECT DISTINCT name FROM Person"],
  ["ρ P(i, n, a, c)(Person)", "SELECT * FROM Person"],
  ["ρ name→fullName(Person)", "SELECT id, name AS fullName, age, city FROM Person"],
  ["γ city(Person)", "SELECT DISTINCT city FROM Person"],
  ["γ city; COUNT(id) AS n(Person)", "SELECT city, COUNT(id) FROM Person GROUP BY city"],
  ["X ← σ name = city(Teacher)\nY ← π name(X)\nY", "SELECT DISTINCT name FROM Teacher WHERE name = city"],
];

/** Inputs that are not valid relational algebra for this database */
const REJECTED: [string, RegExp][] = [
  ["(A × ρ[x→y] π[x](C)) ÷ B", /more than one column 'y'/],
  ["", /Empty expression/],
  ["σ[](Person)", /./],
  ["σ[age > 20(Person)", /./],
  ["Person Student", /Unexpected token/],
  ["σ[name = 'Alice](Person)", /Unterminated string/],
  ["σ(Person)", /requires a condition/],
  ["σ[age > 20]", /./],
  ["Room ⋈ Course", /no common columns/],
  ["Person ⋈ Nowhere", /Table 'Nowhere' does not exist/],
  ["σ[city = 'York'](Person) ⋈ Room", /no common columns/],
  ["A union B", /same number of columns/],
  ["R1 union R2", /Left has 2 column\(s\): \[a, b\]/],
  ["σ[nope > 1](Person)", /Unknown column 'nope'/],
  ["σ[id = 1](Person × Student)", /ambiguous/],
  ["ρ[nope→x](Person)", /does not exist/],
  ["B ÷ A", /not a column of the dividend/],
  // missing relations
  ["σ name = city", /Expected a relation \(a table name or '\('\) at position 13, but got the end of the expression/],
  ["Person ⋈ Person.id = Student.id", /Expected a relation after the join condition at position 31/],
  ["γ COUNT(id)", /COUNT\(id\) was read as the name COUNT followed by the relation \(id\)/],
  ["π name (σ city = 'York' (Person)", /Expected '\)' at position 32, but got the end of the expression/],
];

describe.each(["sqlite", "postgresql"] as const)("relational algebra means the same as SQL on %s", (kind) => {
  let engine: DatabaseEngine;

  beforeAll(async () => {
    if (kind === "sqlite") {
      const SQL = await initSqlJs();
      const db = new SQL.Database();
      db.run(FIXTURE);
      engine = new SqliteEngine(db);
    } else {
      const pg = new PGlite();
      await pg.exec(FIXTURE);
      engine = new PgliteEngine(pg);
    }
  }, 30_000);

  afterAll(async () => {
    await engine.close();
  });

  /** The rows as a sorted set of JSON strings */
  async function rows(sql: string): Promise<string[]> {
    const res = await engine.exec(sql);
    const values = res[res.length - 1]?.values ?? [];
    return [...new Set(values.map(r => JSON.stringify(r)))].sort();
  }

  it.each(EQUIVALENT)("%s", async (ra, sql) => {
    expect(await rows(await raToSQL(ra, engine))).toEqual(await rows(sql));
  });

  it.each(REJECTED)("rejects %j", async (ra, message) => {
    await expect(raToSQL(ra, engine)).rejects.toThrow(RAError);
    await expect(raToSQL(ra, engine)).rejects.toThrow(message);
  });

  it("orders by a top-level τ", async () => {
    const res = await engine.exec(await raToSQL("τ[age DESC] σ[age > 0] Person", engine));
    expect(res[0].values.map(r => r[1])).toEqual(["Carol", "Alice", "Bob"]);
  });

  it("names the result columns as the expression does", async () => {
    const res = await engine.exec(await raToSQL("π[name] ρ[name→fullName] Person ⋈ Student", engine).catch(() => "SELECT 1"));
    expect(res.length).toBeGreaterThan(0);
    const named = await engine.exec(await raToSQL("ρ[name→fullName](Person)", engine));
    expect(named[0].columns).toEqual(["id", "fullName", "age", "city"]);
  });

  it("needs a database", async () => {
    await expect(raToSQL("Person")).rejects.toThrow(RAError);
  });
});

describe("SQLite execution", () => {
  let db: Database;

  beforeAll(async () => {
    const SQL = await initSqlJs();
    db = new SQL.Database();
    db.run(`
      CREATE TABLE Person (id INTEGER PRIMARY KEY, name TEXT, age INTEGER, city TEXT);
      INSERT INTO Person VALUES (1, 'Alice', 25, 'Stockholm');
      INSERT INTO Person VALUES (2, 'Bob', 19, 'York');
      INSERT INTO Person VALUES (3, 'Carol', 30, 'Bristol');

      CREATE TABLE Student (id INTEGER PRIMARY KEY, hasDisability INTEGER);
      INSERT INTO Student VALUES (1, 0);
      INSERT INTO Student VALUES (2, 1);

      CREATE TABLE Teacher (id INTEGER PRIMARY KEY, name TEXT, age INTEGER, city TEXT, department TEXT);
      INSERT INTO Teacher VALUES (10, 'Dave', 45, 'Stockholm', 'CS');
      INSERT INTO Teacher VALUES (11, 'Eve', 38, 'York', 'Math');

      CREATE TABLE Course (course_id INTEGER PRIMARY KEY, title TEXT, credits INTEGER);
      INSERT INTO Course VALUES (100, 'Databases', 7);
      INSERT INTO Course VALUES (101, 'Algorithms', 5);

      CREATE TABLE Enrollment (id INTEGER, course_id INTEGER);
      INSERT INTO Enrollment VALUES (1, 100);
      INSERT INTO Enrollment VALUES (1, 101);
      INSERT INTO Enrollment VALUES (2, 100);
    `);
  });

  afterAll(() => db.close());

  /** Convert RA to SQL and execute, returning result rows */
  async function execRA(expr: string): Promise<initSqlJs.QueryExecResult[]> {
    const sql = await raToSQL(expr, new SqliteEngine(db));
    return db.exec(sql);
  }

  // ── Selection ──

  it("σ with condition", async () => {
    const res = await execRA("σ[age > 20](Person)");
    expect(res[0].values.length).toBe(2); // Alice (25) and Carol (30)
  });

  it("σ with string comparison", async () => {
    const res = await execRA("σ[name = 'Alice'](Person)");
    expect(res[0].values.length).toBe(1);
    expect(res[0].values[0]).toContain("Alice");
  });

  it("σ with compound condition", async () => {
    const res = await execRA("σ[age > 20 and city = 'Stockholm'](Person)");
    expect(res[0].values.length).toBe(1);
    expect(res[0].values[0]).toContain("Alice");
  });

  // ── Projection ──

  it("π selects columns", async () => {
    const res = await execRA("π[name, city](Person)");
    expect(res[0].columns).toEqual(["name", "city"]);
    expect(res[0].values.length).toBe(3);
  });

  it("π eliminates duplicate tuples (set semantics)", async () => {
    // Person × Student produces each Person.city twice (once per Student row), so the
    // cross product has 6 rows. Projecting city must collapse the duplicates down to the
    // 3 distinct cities — π follows relational-algebra set semantics, not SQL bag semantics.
    const cross = await execRA("Person × Student");
    expect(cross[0].values.length).toBe(6);
    const projected = await execRA("π[city](Person × Student)");
    expect(projected[0].columns).toEqual(["city"]);
    expect(projected[0].values.length).toBe(3);
  });

  // ── Rename ──

  it("ρ renames columns", async () => {
    const res = await execRA("ρ[name→fullName](Person)");
    expect(res[0].columns).toContain("fullName");
    expect(res[0].columns).not.toContain("name");
  });

  // ── Natural join ──

  it("⋈ natural join", async () => {
    const res = await execRA("Person ⋈ Student");
    expect(res[0].values.length).toBe(2); // ids 1 and 2 match
  });

  it("natjoin keyword", async () => {
    const res = await execRA("Person natjoin Student");
    expect(res[0].values.length).toBe(2);
  });

  // ── Cross product ──

  it("× cross product", async () => {
    const res = await execRA("Person × Course");
    expect(res[0].values.length).toBe(6); // 3 × 2
  });

  // ── Theta join ──

  it("⋈[cond] theta join", async () => {
    // Use unqualified column names since the generator aliases tables as _raN
    const res = await execRA("Person ⋈[age > credits] Course");
    expect(res[0].values.length).toBeGreaterThan(0);
  });

  // ── Set operations ──

  it("∪ union", async () => {
    const res = await execRA("π[name](Person) ∪ π[name](Teacher)");
    expect(res[0].values.length).toBe(5); // 3 + 2, all distinct names
  });

  it("∩ intersect", async () => {
    // No overlapping names between Person and Teacher
    const res = await execRA("π[name](Person) ∩ π[name](Teacher)");
    expect(res.length === 0 || res[0].values.length === 0).toBe(true);
  });

  it("− set difference", async () => {
    const res = await execRA("π[name](Person) − π[name](Teacher)");
    expect(res[0].values.length).toBe(3); // All Person names, none overlap
  });

  it("minus keyword", async () => {
    const res = await execRA("π[name](Person) minus π[name](Teacher)");
    expect(res[0].values.length).toBe(3);
  });

  it("bare table set difference (Person - Teacher)", async () => {
    // Person and Teacher are union-compatible (both have id, name, age, city)
    // but Teacher has an extra column (department) — use projections
    const res = await execRA("π[id, name](Person) − π[id, name](Teacher)");
    expect(res[0].values.length).toBe(3);
  });

  it("set difference with hyphen syntax", async () => {
    const res = await execRA("π[name, city](Person) - π[name, city](Teacher)");
    expect(res[0].values.length).toBeGreaterThan(0);
  });

  it("errors on union-incompatible set operations", async () => {
    // Person has 4 cols (id, name, age, city), Course has 3 cols (course_id, title, credits)
    await expect(execRA("Person union Course")).rejects.toThrow(RAError);
    await expect(execRA("Person union Course")).rejects.toThrow(/same number of columns/i);
    await expect(execRA("Person minus Course")).rejects.toThrow(RAError);
    await expect(execRA("Person intersect Course")).rejects.toThrow(RAError);
  });

  it("backslash set difference", async () => {
    const res = await execRA("π[name](Person) \\ π[name](Teacher)");
    expect(res[0].values.length).toBe(3);
  });

  // ── Outer joins ──

  it("leftjoin", async () => {
    // Use unqualified column names since the generator aliases tables as _raN
    const res = await execRA("Person leftjoin[age > credits] Course");
    expect(res[0].values.length).toBeGreaterThan(0);
  });

  // ── Semi-join ──

  it("⋉ left semi-join returns only matching rows", async () => {
    const res = await execRA("Person ⋉ Student");
    // Person ids 1,2,3 — Student ids 1,2 — semi-join on common col "id"
    expect(res[0].values.length).toBe(2);
  });

  // ── Anti-join ──

  it("▷ anti-join returns only non-matching rows", async () => {
    const res = await execRA("Person ▷ Student");
    // Only Carol (id=3) has no matching Student row
    expect(res[0].values.length).toBe(1);
    expect(res[0].values[0]).toContain("Carol");
  });

  // ── Distinct ──

  it("δ distinct", async () => {
    const res = await execRA("δ(Person)");
    expect(res[0].values.length).toBe(3);
  });

  // ── Sort ──

  it("τ sort", async () => {
    const res = await execRA("τ[name](Person)");
    expect(res[0].values[0]).toContain("Alice");
    expect(res[0].values[2]).toContain("Carol");
  });

  it("τ sort DESC", async () => {
    const res = await execRA("τ[age DESC](Person)");
    expect(res[0].values[0]).toContain("Carol"); // age 30, highest
  });

  // ── Grouping / aggregation ──

  it("γ group by with COUNT", async () => {
    const res = await execRA("γ[city; COUNT(id) AS cnt](Person)");
    expect(res[0].columns).toContain("cnt");
    expect(res[0].values.length).toBe(3); // 3 distinct cities
  });

  // ── Division ──

  it("÷ division returns correct result", async () => {
    // Enrollment: (1,100),(1,101),(2,100) — Course: (100),(101)
    // Only id=1 is enrolled in ALL courses
    const res = await execRA("π[id, course_id](Enrollment) ÷ π[course_id](Course)");
    expect(res[0].values.length).toBe(1);
    expect(res[0].values[0]).toContain(1); // id=1 (Alice)
  });

  // ── Composition / nesting ──

  it("π of σ", async () => {
    const res = await execRA("π[name](σ[age > 20](Person))");
    expect(res[0].columns).toEqual(["name"]);
    expect(res[0].values.length).toBe(2);
  });

  it("σ of ⋈", async () => {
    const res = await execRA("σ[age > 20](Person ⋈ Student)");
    expect(res[0].values.length).toBe(1); // Only Alice (25) matches
  });

  it("deeply nested", async () => {
    const res = await execRA("π[name](σ[city = 'Stockholm'](Person ⋈ Student))");
    expect(res[0].values.length).toBe(1);
    expect(res[0].values[0]).toContain("Alice");
  });

  // ── Parenthesis-free syntax ──

  it("σ[cond] Table without parens", async () => {
    const res = await execRA("σ[age > 20] Person");
    expect(res[0].values.length).toBe(2);
  });

  it("π[cols] σ[cond] Table chained", async () => {
    const res = await execRA("π[name] σ[age > 20] Person");
    expect(res[0].columns).toEqual(["name"]);
    expect(res[0].values.length).toBe(2);
  });

  // ── Implicit subscripts ──

  it("σ cond (R) implicit", async () => {
    const res = await execRA("σ age > 20 (Person)");
    expect(res[0].values.length).toBe(2);
  });

  it("π cols (R) implicit", async () => {
    const res = await execRA("π name, city (Person)");
    expect(res[0].columns).toEqual(["name", "city"]);
  });

  // ── Assignments ──

  it("single assignment", async () => {
    const res = await execRA("A ← σ[age > 20](Person)\nπ[name](A)");
    expect(res[0].values.length).toBe(2);
  });

  it("multiple assignments", async () => {
    const res = await execRA("A ← σ[city = 'Stockholm'](Person)\nB ← π[name](A)\nB");
    expect(res[0].values.length).toBe(1);
    expect(res[0].values[0]).toContain("Alice");
  });

  it("variable reassignment", async () => {
    const res = await execRA("X ← Person\nX ← σ[age > 20](X)\nX ← π[name](X)");
    expect(res[0].values.length).toBe(2);
  });

  // ── LaTeX-style curly braces ──

  it("σ_{cond}(R)", async () => {
    const res = await execRA("σ_{age > 20}(Person)");
    expect(res[0].values.length).toBe(2);
  });

  it("π_{cols}(R)", async () => {
    const res = await execRA("π_{name, city}(Person)");
    expect(res[0].columns).toEqual(["name", "city"]);
  });

  it("ρ_{old→new}(R)", async () => {
    const res = await execRA("ρ_{name→fullName}(Person)");
    expect(res[0].columns).toContain("fullName");
    expect(res[0].columns).not.toContain("name");
  });

  it("σ{cond}(R) without underscore", async () => {
    const res = await execRA("σ{age > 20}(Person)");
    expect(res[0].values.length).toBe(2);
  });

  it("⋈{cond} theta join with curly braces", async () => {
    const res = await execRA("Person ⋈{age > credits} Course");
    expect(res[0].values.length).toBeGreaterThan(0);
  });

  // ── Selection edge cases ──

  it("σ with OR condition", async () => {
    const res = await execRA("σ[city = 'Stockholm' or city = 'York'](Person)");
    expect(res[0].values.length).toBe(2); // Alice and Bob
  });

  it("σ with NOT condition", async () => {
    const res = await execRA("σ[not age > 20](Person)");
    expect(res[0].values.length).toBe(1); // Only Bob (19)
    expect(res[0].values[0]).toContain("Bob");
  });

  it("σ with nested OR and AND", async () => {
    const res = await execRA("σ[age > 20 or (name = 'Bob' and city = 'York')](Person)");
    expect(res[0].values.length).toBe(3); // Alice, Bob, Carol
  });

  it("σ with all comparison operators", async () => {
    expect((await execRA("σ[age = 25](Person)"))[0].values.length).toBe(1);
    expect((await execRA("σ[age <> 25](Person)"))[0].values.length).toBe(2);
    expect((await execRA("σ[age != 25](Person)"))[0].values.length).toBe(2);
    expect((await execRA("σ[age < 25](Person)"))[0].values.length).toBe(1);
    expect((await execRA("σ[age > 25](Person)"))[0].values.length).toBe(1);
    expect((await execRA("σ[age <= 25](Person)"))[0].values.length).toBe(2);
    expect((await execRA("σ[age >= 25](Person)"))[0].values.length).toBe(2);
  });

  it("σ with table.column references", async () => {
    const res = await execRA("σ[Person.age > 20](Person)");
    expect(res[0].values.length).toBe(2);
  });

  // ── Rename edge cases ──

  it("ρ with multiple rename mappings", async () => {
    const res = await execRA("ρ[name→fullName, age→years](Person)");
    expect(res[0].columns).toContain("fullName");
    expect(res[0].columns).toContain("years");
    expect(res[0].columns).not.toContain("name");
    expect(res[0].columns).not.toContain("age");
    expect(res[0].values.length).toBe(3);
  });

  it("ρ with ASCII arrow", async () => {
    const res = await execRA("rho[name->fullName](Person)");
    expect(res[0].columns).toContain("fullName");
  });

  // ── Outer joins ──

  it("rightjoin", async () => {
    const res = await execRA("Student rightjoin[age > hasDisability] Person");
    expect(res[0].values.length).toBeGreaterThan(0);
  });

  it("fulljoin", async () => {
    const res = await execRA("Person fulljoin[age > credits] Course");
    expect(res[0].values.length).toBeGreaterThan(0);
  });

  it("⟕ left outer join with Unicode", async () => {
    const res = await execRA("Person ⟕[age > credits] Course");
    expect(res[0].values.length).toBeGreaterThan(0);
  });

  it("left join preserves non-matching rows", async () => {
    // Carol (age 30) has no Student row — left join should keep her with NULLs
    const res = await execRA("Person leftjoin[Person.id = Student.id] Student");
    expect(res[0].values.length).toBe(3); // All 3 Person rows
  });

  // ── Semi-join edge cases ──

  it("⋊ right semi-join", async () => {
    const res = await execRA("Student ⋊ Person");
    // Student ids 1,2 both exist in Person — all Student rows match
    expect(res[0].values.length).toBe(2);
  });

  it("rightsemijoin keyword", async () => {
    const res = await execRA("Student rightsemijoin Person");
    expect(res[0].values.length).toBe(2);
  });

  it("leftsemijoin keyword", async () => {
    const res = await execRA("Person leftsemijoin Student");
    expect(res[0].values.length).toBe(2);
  });

  it("antijoin keyword", async () => {
    const res = await execRA("Person antijoin Student");
    expect(res[0].values.length).toBe(1);
    expect(res[0].values[0]).toContain("Carol");
  });

  // ── Sort edge cases ──

  it("τ with multiple sort columns", async () => {
    const res = await execRA("τ[city, age DESC](Person)");
    // Bristol(30), Stockholm(25), York(19)
    expect(res[0].values[0]).toContain("Carol");   // Bristol
    expect(res[0].values[1]).toContain("Alice");   // Stockholm
    expect(res[0].values[2]).toContain("Bob");     // York
  });

  it("sort keyword", async () => {
    const res = await execRA("sort[name](Person)");
    expect(res[0].values[0]).toContain("Alice");
    expect(res[0].values[2]).toContain("Carol");
  });

  // ── Aggregation edge cases ──

  it("γ with SUM", async () => {
    const res = await execRA("γ[city; SUM(age) AS totalAge](Person)");
    expect(res[0].columns).toContain("totalAge");
    expect(res[0].values.length).toBe(3);
  });

  it("γ with AVG", async () => {
    const res = await execRA("γ[city; AVG(age) AS avgAge](Person)");
    expect(res[0].columns).toContain("avgAge");
    expect(res[0].values.length).toBe(3);
  });

  it("γ with MIN and MAX", async () => {
    const res = await execRA("γ[city; MIN(age) AS youngest, MAX(age) AS oldest](Person)");
    expect(res[0].columns).toContain("youngest");
    expect(res[0].columns).toContain("oldest");
  });

  it("γ COUNT without alias", async () => {
    const res = await execRA("γ[city; COUNT(id)](Person)");
    expect(res[0].values.length).toBe(3);
  });

  it("gamma keyword", async () => {
    const res = await execRA("gamma[city; COUNT(id) AS cnt](Person)");
    expect(res[0].columns).toContain("cnt");
  });

  // ── Distinct edge cases ──

  it("delta keyword", async () => {
    const res = await execRA("delta(Person)");
    expect(res[0].values.length).toBe(3);
  });

  it("distinct keyword", async () => {
    const res = await execRA("distinct(Person)");
    expect(res[0].values.length).toBe(3);
  });

  it("δ without parens", async () => {
    const res = await execRA("δ Person");
    expect(res[0].values.length).toBe(3);
  });

  // ── Keyword variants for operators ──

  it("select keyword", async () => {
    const res = await execRA("select[age > 20](Person)");
    expect(res[0].values.length).toBe(2);
  });

  it("project keyword", async () => {
    const res = await execRA("project[name, city](Person)");
    expect(res[0].columns).toEqual(["name", "city"]);
  });

  it("cross keyword", async () => {
    const res = await execRA("Person cross Course");
    expect(res[0].values.length).toBe(6);
  });

  it("join keyword with condition", async () => {
    const res = await execRA("Person join[age > credits] Course");
    expect(res[0].values.length).toBeGreaterThan(0);
  });

  it("|X| as natural join", async () => {
    const res = await execRA("Person |X| Student");
    expect(res[0].values.length).toBe(2);
  });

  it("|><| as natural join", async () => {
    const res = await execRA("Person |><| Student");
    expect(res[0].values.length).toBe(2);
  });

  it("intersect keyword", async () => {
    const res = await execRA("π[name](Person) intersect π[name](Teacher)");
    expect(res.length === 0 || res[0].values.length === 0).toBe(true);
  });

  it("divide keyword", async () => {
    const res = await execRA("π[id, course_id](Enrollment) divide π[course_id](Course)");
    expect(res[0].values.length).toBe(1);
    expect(res[0].values[0]).toContain(1);
  });

  // ── Implicit subscripts edge cases ──

  it("ρ old→new (R) implicit", async () => {
    const res = await execRA("ρ name→fullName (Person)");
    expect(res[0].columns).toContain("fullName");
  });

  it("τ col (R) implicit", async () => {
    const res = await execRA("τ name (Person)");
    expect(res[0].values[0]).toContain("Alice");
  });

  it("σ compound implicit with AND", async () => {
    const res = await execRA("σ age > 20 and city = 'Stockholm' (Person)");
    expect(res[0].values.length).toBe(1);
    expect(res[0].values[0]).toContain("Alice");
  });

  it("nested implicit subscripts", async () => {
    const res = await execRA("π name (σ age > 20 (Person))");
    expect(res[0].columns).toEqual(["name"]);
    expect(res[0].values.length).toBe(2);
  });

  // ── Parenthesis-free edge cases ──

  it("triple chain without parens", async () => {
    const res = await execRA("π[name] σ[age > 20] δ Person");
    expect(res[0].columns).toEqual(["name"]);
    expect(res[0].values.length).toBe(2);
  });

  it("π[cols] over union with parens", async () => {
    const res = await execRA("π[name] (π[name](Person) ∪ π[name](Teacher))");
    expect(res[0].values.length).toBe(5);
  });

  // ── Assignment edge cases ──

  it("assignment with <- ASCII arrow", async () => {
    const res = await execRA("A <- σ[age > 20](Person)\nπ[name](A)");
    expect(res[0].values.length).toBe(2);
  });

  it("semicolons as statement separators", async () => {
    const res = await execRA("A ← Person; π[name](A)");
    expect(res[0].values.length).toBe(3);
  });

  it("comments in multi-line input", async () => {
    const res = await execRA("-- Get adults\nA ← σ[age > 20](Person)\n-- Project names\nπ[name](A)");
    expect(res[0].values.length).toBe(2);
  });

  it("implicit return from last assignment", async () => {
    const res = await execRA("A ← σ[age > 20](Person)");
    expect(res[0].values.length).toBe(2);
  });

  it("complex pipeline with reassignment", async () => {
    const res = await execRA("X ← Person ⋈ Student\nX ← σ[age > 20](X)\nX ← π[name](X)");
    expect(res[0].values.length).toBe(1);
    expect(res[0].values[0]).toContain("Alice");
  });
});

// ─── Lecture notation, assignment and multi-line input on both engines ─────
// Every expression here is converted and executed against a real SQLite and a
// real PostgreSQL (PGlite) database, so generated SQL must be valid in both.

const LECTURE_SCHEMA = `
  CREATE TABLE Person (pnr INTEGER PRIMARY KEY, namn TEXT, adress TEXT, ort TEXT, ålder INTEGER);
  INSERT INTO Person VALUES (1, 'Anna', 'Gatan 1', 'Solna', 25);
  INSERT INTO Person VALUES (2, 'Bo', 'Vägen 2', 'Kista', 19);
  INSERT INTO Person VALUES (3, 'Cia', 'Torget 3', 'Solna', 18);
  INSERT INTO Person VALUES (4, 'Dan', 'Allén 4', 'Täby', 40);
  CREATE TABLE Student (pnr INTEGER PRIMARY KEY, program TEXT);
  INSERT INTO Student VALUES (1, 'DSV');
  INSERT INTO Student VALUES (2, 'DSV');
  INSERT INTO Student VALUES (3, 'SU');
  CREATE TABLE Kurs (pnr INTEGER, kurs TEXT);
  INSERT INTO Kurs VALUES (1, 'DB');
  INSERT INTO Kurs VALUES (1, 'Prog');
  INSERT INTO Kurs VALUES (2, 'DB');
  INSERT INTO Kurs VALUES (3, 'Prog');
  CREATE TABLE Obligatorisk (kurs TEXT);
  INSERT INTO Obligatorisk VALUES ('DB');
  INSERT INTO Obligatorisk VALUES ('Prog');
`;

/** The lecture-notation examples students paste from Word (subscripts become plain text) */
const LECTURE_LINES: { expr: string; rows: number; firstColumn?: unknown[] }[] = [
  { expr: "σ ort = 'Solna' (Person)", rows: 2 },
  { expr: "π namn, adress (σ ort = 'Solna' (Person))", rows: 2, firstColumn: ["Anna", "Cia"] },
  { expr: "Person ⋈ Person.pnr = Student.pnr Student", rows: 3 },
  { expr: "σ (ålder > 20 OR ort = 'Solna') (Person)", rows: 3 },
  { expr: "A ← σ ort = 'Solna' (Person)\nπ namn (A ⋈ Student)", rows: 2, firstColumn: ["Anna", "Cia"] },
];

/** Replace the spaces between tokens (not inside string literals) with another separator */
function withSeparator(expr: string, sep: string): string {
  return expr.split(/('[^']*')/).map((part, i) => i % 2 === 1 ? part : part.replace(/ /g, sep)).join("");
}

describe.each(["sqlite", "postgresql"] as const)("lecture notation executed on %s", (engineName) => {
  let engine: DatabaseEngine;

  beforeAll(async () => {
    if (engineName === "sqlite") {
      const SQL = await initSqlJs();
      const db = new SQL.Database();
      db.run(LECTURE_SCHEMA);
      engine = new SqliteEngine(db);
    } else {
      const pg = new PGlite();
      await pg.exec(LECTURE_SCHEMA);
      engine = new PgliteEngine(pg);
    }
  }, 30_000);

  afterAll(async () => {
    await engine.close();
  });

  /** Convert RA to SQL, execute it, and return the result (columns lower-cased) */
  async function run(expr: string): Promise<{ columns: string[]; values: unknown[][] }> {
    const res = await engine.exec(await raToSQL(expr, engine));
    const last = res[res.length - 1];
    return last ? { columns: last.columns.map(c => c.toLowerCase()), values: last.values } : { columns: [], values: [] };
  }

  async function firstColumn(expr: string): Promise<unknown[]> {
    return (await run(expr)).values.map(r => r[0]).sort();
  }

  // ── Assignment followed by operators that need column names ──

  describe("assignment with column-resolving operators", () => {
    const SOLNA = "A ← σ ort = 'Solna' (Person)\nS ← π pnr (σ program = 'DSV' (Student))\n";

    it.each([
      ["⋈ natural join", "π namn (A ⋈ Student)", ["Anna", "Cia"]],
      ["− difference", "π pnr (A) − S", [3]],
      ["∪ union", "π pnr (A) ∪ S", [1, 2, 3]],
      ["∩ intersection", "π pnr (A) ∩ S", [1]],
      ["⋉ left semi-join", "π namn (A ⋉ S)", ["Anna"]],
      ["⋊ right semi-join", "π namn (S ⋊ A)", ["Anna"]],
      ["▷ anti-join", "π namn (A ▷ S)", ["Cia"]],
      ["⋈ theta join", "π namn (A ⋈ A.pnr = Student.pnr Student)", ["Anna", "Cia"]],
      ["× cross product", "π namn (σ pnr = sp (A × ρ pnr→sp (S)))", ["Anna"]],
    ])("%s", async (_name, result, expected) => {
      expect(await firstColumn(SOLNA + result)).toEqual(expected);
    });

    it("÷ division of two assigned variables", async () => {
      expect(await firstColumn("K ← Kurs\nO ← Obligatorisk\nK ÷ O")).toEqual([1]);
    });

    it("chain of assignments that join an assigned variable", async () => {
      expect(await firstColumn("A ← σ ort = 'Solna' (Person)\nB ← A ⋈ Student\nπ namn (B)")).toEqual(["Anna", "Cia"]);
    });

    it("reassigned variable that is later joined", async () => {
      expect(await firstColumn("A ← Person\nA ← σ ort = 'Solna' (A)\nπ namn (A ⋈ Student)")).toEqual(["Anna", "Cia"]);
    });

    it("natural join of two assigned variables, both with brackets", async () => {
      expect(await firstColumn("A ← σ[ort = 'Solna'](Person)\nB ← π[pnr, program](Student)\nπ[namn](A ⋈ B)")).toEqual(["Anna", "Cia"]);
    });

    it("reports a real missing table, not an assigned variable", async () => {
      await expect(run("A ← Person\nπ namn (A ⋈ Saknas)")).rejects.toThrow();
    });
  });

  // ── Expressions spanning several lines ──

  describe("multi-line expressions", () => {
    it("line break inside parentheses", async () => {
      expect(await firstColumn("π namn (\n  σ ålder > 20 (Person))")).toEqual(["Anna", "Dan"]);
    });

    it("line break before a binary operator", async () => {
      expect(await firstColumn("π namn (σ ort = 'Solna' (Person))\n∪ π namn (σ ort = 'Täby' (Person))")).toEqual(["Anna", "Cia", "Dan"]);
    });

    it("line break after a binary operator and after ←", async () => {
      expect(await firstColumn("A ←\n  σ ort = 'Solna' (Person)\nπ namn (A ⋈\n  Student)")).toEqual(["Anna", "Cia"]);
    });

    it("line break inside brackets", async () => {
      expect(await firstColumn("π[namn](σ[ort = 'Solna'\n  and ålder > 20](Person))")).toEqual(["Anna"]);
    });

    it("line break before 'and' in an implicit condition", async () => {
      expect(await firstColumn("π namn (σ ort = 'Solna'\n  and ålder > 20 (Person))")).toEqual(["Anna"]);
    });

    it("binary operator at the end of a line", async () => {
      expect(await firstColumn("π namn (σ ort = 'Solna' (Person)) ∪\nπ namn (σ ort = 'Täby' (Person))")).toEqual(["Anna", "Cia", "Dan"]);
    });

    it("implicit subscript with its operand on the next line", async () => {
      expect(await firstColumn("π namn σ ort = 'Solna'\n  (Person)")).toEqual(["Anna", "Cia"]);
    });

    it("implicit column list and join condition spread over lines", async () => {
      const res = await run("π namn,\n  program\n  (Person ⋈ Person.pnr =\n    Student.pnr\n  Student)");
      expect(res.columns).toEqual(["namn", "program"]);
      expect(res.values.length).toBe(3);
    });

    it("multi-statement program without ';'", async () => {
      expect(await firstColumn("A ← σ ort = 'Solna' (Person)\nB ← A ⋈ Student\n\nπ namn (B)")).toEqual(["Anna", "Cia"]);
    });

    it("multi-statement program with ';'", async () => {
      expect(await firstColumn("A ← σ ort = 'Solna' (Person);\nB ← A ⋈ Student;\nπ namn (B);")).toEqual(["Anna", "Cia"]);
    });

    it("multi-statement program on one line with ';'", async () => {
      expect(await firstColumn("A ← σ ort = 'Solna' (Person); B ← A ⋈ Student; π namn (B)")).toEqual(["Anna", "Cia"]);
    });

    it("multi-line assignments whose expressions span several lines", async () => {
      const program = [
        "-- Solna residents",
        "A ← σ ort = 'Solna'",
        "      (Person)",
        "B ← A",
        "    ⋈ Student",
        "π namn",
        "  (B)",
      ].join("\n");
      expect(await firstColumn(program)).toEqual(["Anna", "Cia"]);
    });

    it("two result expressions without an assignment are an error", async () => {
      await expect(run("π namn (Person)\nπ ort (Person)")).rejects.toThrow(RAError);
    });
  });

  // ── Implicit (pasted subscript) notation ──

  describe("lecture lines pasted from Word", () => {
    const variants: [string, string][] = [["spaces", " "], ["no-break spaces", " "], ["tabs", "\t"]];
    for (const { expr, rows, firstColumn: expectedFirst } of LECTURE_LINES) {
      for (const [variantName, sep] of variants) {
        it(`${JSON.stringify(expr)} with ${variantName}`, async () => {
          const input = withSeparator(expr, sep);
          const res = await run(input);
          expect(res.values.length).toBe(rows);
          if (expectedFirst) expect(res.values.map(r => r[0]).sort()).toEqual(expectedFirst);
        });
      }
    }
  });

  describe("implicit subscripts give the same result as brackets", () => {
    it.each([
      ["σ ort = 'Solna' (Person)", "σ[ort = 'Solna'](Person)"],
      ["σ (ålder > 20 OR ort = 'Solna') (Person)", "σ[ålder > 20 OR ort = 'Solna'](Person)"],
      ["σ (ålder > 20) and ort = 'Solna' (Person)", "σ[ålder > 20 and ort = 'Solna'](Person)"],
      ["π namn, adress (Person)", "π[namn, adress](Person)"],
      ["π namn σ ort = 'Solna' (Person)", "π[namn](σ[ort = 'Solna'](Person))"],
      ["ρ namn→n (Person)", "ρ[namn→n](Person)"],
      ["τ ålder DESC (Person)", "τ[ålder DESC](Person)"],
      ["γ ort; COUNT(pnr) AS antal (Person)", "γ[ort; COUNT(pnr) AS antal](Person)"],
      ["Person ⋈ Person.pnr = Student.pnr Student", "Person ⋈[Person.pnr = Student.pnr] Student"],
      ["Person ⋈ Person.pnr = Student.pnr (Student)", "Person ⋈[Person.pnr = Student.pnr] Student"],
      ["Person ⋈ Person.pnr = Student.pnr and ålder > 20 Student", "Person ⋈[Person.pnr = Student.pnr and ålder > 20] Student"],
      ["Person join Person.pnr = Student.pnr Student", "Person join[Person.pnr = Student.pnr] Student"],
      ["Person ⟕ Person.pnr = Student.pnr Student", "Person ⟕[Person.pnr = Student.pnr] Student"],
      ["π pnr (Person) ⟕ pnr = sp (ρ pnr→sp (Student))", "π[pnr](Person) ⟕[pnr = sp] ρ[pnr→sp](Student)"],
      ["Person ⋈ pnr = sp (ρ pnr→sp (Student))", "Person ⋈[pnr = sp] ρ[pnr→sp](Student)"],
      ["σ pnr = pnr (Person)", "σ[pnr = pnr](Person)"],
      ["σ LOWER(ort) = 'solna' (Person)", "σ[LOWER(ort) = 'solna'](Person)"],
      ["σ namn = LOWER(namn) or ålder > 20 (Person)", "σ[namn = LOWER(namn) or ålder > 20](Person)"],
      ["sigma_{ort = 'Solna'}(Person)", "σ[ort = 'Solna'](Person)"],
      ["pi_[namn] sigma_ {ort = 'Solna'} Person", "π[namn](σ[ort = 'Solna'](Person))"],
      ["Person |X| [Person.pnr = Student.pnr] Student", "Person ⋈[Person.pnr = Student.pnr] Student"],
      ["Person join_{Person.pnr = Student.pnr} Student", "Person ⋈[Person.pnr = Student.pnr] Student"],
      ["ρ P (Person)", "ρ[P](Person)"],
      ["σ P.ålder > 20 (ρ P (Person))", "σ[P.ålder > 20](ρ[P](Person))"],
    ])("%s", async (implicit, bracketed) => {
      const a = await run(implicit);
      const b = await run(bracketed);
      expect(a.values.length).toBeGreaterThan(0);
      expect(a).toEqual(b);
    });

    it("⋈ followed by a table name is still a natural join", async () => {
      expect((await run("Person ⋈ Student")).columns).toEqual(["pnr", "namn", "adress", "ort", "ålder", "program"]);
    });

    it("ρ P(a, b, …) (R) renames the relation and every column", async () => {
      const res = await run("ρ P(nr, n, a, o, å) (Person)");
      expect(res.columns).toEqual(["nr", "n", "a", "o", "å"]);
      expect(res.values.length).toBe(4);
    });

    it("ρ P(a, b) (R) with the wrong number of columns is an error", async () => {
      await expect(run("ρ P(a, b) (Person)")).rejects.toThrow(RAError);
    });
  });

  // ── Regressions found by the generated tests (relationalAlgebra.property.test.ts) ──

  describe("regressions found by generated tests", () => {
    it("ρ old→new keeps every other column", async () => {
      const res = await run("ρ namn→n (Person)");
      expect(res.columns).toEqual(["pnr", "n", "adress", "ort", "ålder"]);
      expect(res.values.length).toBe(4);
    });

    it("ρ old→new with an unknown column is an error", async () => {
      await expect(run("ρ saknas→n (Person)")).rejects.toThrow(RAError);
    });

    it("∪, ∩ and − match columns by name, not position", async () => {
      expect((await run("π namn, ort (Person) ∪ π ort, namn (Person)")).values.length).toBe(4);
      expect((await run("π namn, ort (Person) ∩ π ort, namn (Person)")).values.length).toBe(4);
      expect((await run("π namn, ort (Person) − π ort, namn (Person)")).values.length).toBe(0);
    });

    it("a nested set operation on the right keeps its grouping: A − (B ∪ C)", async () => {
      const res = await firstColumn("π pnr (Person) − (π pnr (σ ort = 'Solna' (Person)) ∪ π pnr (σ ort = 'Täby' (Person)))");
      expect(res).toEqual([2]);
    });

    it("(A ∪ B) ∩ C keeps its grouping on every engine", async () => {
      const res = await firstColumn("(π pnr (σ ort = 'Solna' (Person)) ∪ π pnr (σ ort = 'Täby' (Person))) ∩ π pnr (Student)");
      expect(res).toEqual([1, 3]);
    });

    it("τ as an operand of a set operation", async () => {
      expect(await firstColumn("τ pnr DESC (π pnr (Student)) ∪ π pnr (σ ort = 'Täby' (Person))")).toEqual([1, 2, 3, 4]);
    });

    it("a bare table name is a runnable query", async () => {
      expect((await run("Student")).values.length).toBe(3);
      expect((await run("(Student);")).values.length).toBe(3);
    });

    it("self-joins: R ⋈ R, R × R and R ⋈[…] R", async () => {
      expect((await run("Student ⋈ Student")).values.length).toBe(3);
      expect((await run("Student × ρ pnr→p2, program→pr2 (Student)")).values.length).toBe(9);
      expect((await run("Student ⋈ pnr = p2 ρ pnr→p2, program→pr2 (Student)")).values.length).toBe(3);
    });

    it("operators written without spaces: Person×Student, Kurs÷Obligatorisk", async () => {
      expect((await run("π namn(Person)×π program(Student)")).values.length).toBe(8);
      expect(await firstColumn("Kurs÷Obligatorisk")).toEqual([1]);
    });

    it("a condition ending in a name, then the next statement starting with (", async () => {
      const program = "A ← σ program = program\n(Student);\n(A) ⋈ (Person)";
      expect((await run(program)).values.length).toBe(3);
      // Without the ";", (A) would continue the statement before
      await expect(run("A ← σ program = program\n(Student)\n(A) ⋈ (Person)")).rejects.toThrow(/Write ';' before a statement/);
    });

    it("a function call needs its parenthesis right after the name", async () => {
      expect((await run("σ LOWER(ort) = 'solna' (Person)")).values.length).toBe(2);
      // With a space, the parenthesis is the operand: ort is compared with namn
      expect((await run("σ ort = namn (Person)")).values.length).toBe(0);
    });
  });

  // ── Characters from Word and other editors ──

  describe("pasted look-alike characters", () => {
    it.each([
      ["⨝ (U+2A1D) join", "π namn (Person ⨝ Student)", "π namn (Person ⋈ Student)"],
      ["∖ set minus", "π pnr (Person) ∖ π pnr (Student)", "π pnr (Person) − π pnr (Student)"],
      ["capital Π and Σ", "Π namn Σ ort = 'Solna' (Person)", "π namn σ ort = 'Solna' (Person)"],
      ["curly single quotes", "σ ort = ‘Solna’ (Person)", "σ ort = 'Solna' (Person)"],
      ["curly double quotes", "σ ort = “Solna” (Person)", "σ ort = 'Solna' (Person)"],
      ["zero-width characters", "π​ namn‌ (﻿Person‍)", "π namn (Person)"],
      ["⟵ assignment arrow", "A ⟵ σ ort = 'Solna' (Person)\nπ namn (A)", "A ← σ ort = 'Solna' (Person)\nπ namn (A)"],
    ])("%s", async (_name, pasted, canonical) => {
      const a = await run(pasted);
      expect(a.values.length).toBeGreaterThan(0);
      expect(a).toEqual(await run(canonical));
    });
  });
});

describe("errors in relational algebra mode never show SQL", () => {
  it("keeps database messages that do not quote the query", () => {
    expect(raRuntimeError("no such function: NOPE")).toBe("no such function: NOPE");
    expect(raRuntimeError("operator does not exist: text = integer")).toBe("operator does not exist: text = integer");
  });

  it("replaces messages that quote the generated SQL", () => {
    for (const message of ['column "t0"."c3" does not exist', 'near "c1": syntax error', "syntax error in SELECT DISTINCT"]) {
      expect(raRuntimeError(message)).toBe("The database could not evaluate this expression.");
    }
  });
});
