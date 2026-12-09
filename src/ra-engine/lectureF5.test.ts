/**
 * Every relational algebra expression in the course's lecture F5 (VT26,
 * "Frågespråk mot relationsmodellen – Relationsalgebra"), run against the
 * slides' own example tables on SQLite and PostgreSQL, and rendered in the
 * preview.
 *
 * Each expression is tried as a student types it and as it arrives when
 * copied from the lecture PDF, where PowerPoint's Symbol and Wingdings fonts
 * give private-use characters (π is U+F070, ← is U+F0DF, …).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import initSqlJs from "sql.js";
import { PGlite } from "@electric-sql/pglite";
import { raToSQL, RAError } from "./relationalAlgebra";
import { renderRAPreview } from "./RAPreview";
import { SqliteEngine } from "../database/sqliteEngine";
import { PgliteEngine } from "../database/pgliteEngine";
import type { DatabaseEngine } from "../database/types";

// ─── The slides' tables ─────────────────────────────────────────────────────

/** Slides 6–13: HUND, ANSTÄLLD with salaries, AVDELNING with floors, A × B */
const DB_PROJECTION = `
  CREATE TABLE HUND (HundId TEXT PRIMARY KEY, Färg TEXT, Svanslängd INTEGER);
  INSERT INTO HUND VALUES ('Fido','Brun',10),('Karo','Vit',1),('Lady','Vit',0),('Pricken','Vitsvart',10);
  CREATE TABLE ANSTÄLLD (Namn TEXT PRIMARY KEY, Lön INTEGER, Chef TEXT, Avd TEXT);
  INSERT INTO ANSTÄLLD VALUES ('Per Kvist',15000,'Eva Berg','Parfym'),('Bo Gren',20000,'Eva Berg','Parfym'),
    ('Sten Rot',22000,'Nils Hed','Skor'),('Nils Hed',30000,'Eva Berg','Skor'),('Eva Berg',35000,'Eva Berg','Parfym');
  CREATE TABLE AVDELNING (Anamn TEXT PRIMARY KEY, Våning INTEGER);
  INSERT INTO AVDELNING VALUES ('Leksaker',2),('Livsmedel',3),('Parfym',3),('Skor',2),('Trädgård',1);
  CREATE TABLE A (m TEXT PRIMARY KEY);
  INSERT INTO A VALUES ('a'),('b'),('c');
  CREATE TABLE B (n TEXT PRIMARY KEY);
  INSERT INTO B VALUES ('x'),('y');
`;

/** Slides 15–23: ANSTÄLLD and AVDELNING sharing Avd, Person for assignment */
const DB_JOIN = `
  CREATE TABLE ANSTÄLLD (Namn TEXT PRIMARY KEY, Avd INTEGER);
  INSERT INTO ANSTÄLLD VALUES ('Pia',5),('Mia',3),('Ken',3);
  CREATE TABLE AVDELNING (Avd INTEGER PRIMARY KEY, ANamn TEXT);
  INSERT INTO AVDELNING VALUES (5,'Bröd'),(1,'Ost'),(3,'Vin');
  CREATE TABLE Person (id INTEGER PRIMARY KEY, namn TEXT, längd REAL, vikt INTEGER, land TEXT);
  INSERT INTO Person VALUES (1,'Lisa',1.65,60,'Sw'),(2,'Oscar',1.80,70,'UK');
`;

/** Slides 26–28: two dog tables */
const DB_SETS = `
  CREATE TABLE A (Namn TEXT PRIMARY KEY, Ras TEXT);
  INSERT INTO A VALUES ('Fido','Tax'),('Karo','Tax'),('Mindy','Pudel'),('Ossi','Dvärgtax');
  CREATE TABLE B (Namn TEXT PRIMARY KEY, Ras TEXT);
  INSERT INTO B VALUES ('Fido','Tax'),('Emir','Tax'),('Lady','Schäfer'),('Morris','Welsh Corgie');
`;

/** Slides 29–39: the example database, and R ÷ S */
const DB_EXAMPLE = `
  CREATE TABLE PERSON (Pname TEXT PRIMARY KEY, Weight INTEGER, PAddress TEXT);
  INSERT INTO PERSON VALUES ('Lisa',55,'Solv. 2'),('Oscar',65,'Solv. 3'),('Ben',75,'Bygatan 1');
  CREATE TABLE CAR (Licencenr TEXT PRIMARY KEY, Colour TEXT, Owner TEXT);
  INSERT INTO CAR VALUES ('ABC123','Blue','Lisa'),('AAA111','Red','Lisa'),('ABB222','Red','Oscar'),('MMM11','Yellow','Ben');
  CREATE TABLE WORKS_AT (Person TEXT, Company TEXT, PRIMARY KEY (Person, Company));
  INSERT INTO WORKS_AT VALUES ('Lisa','Telia AB'),('Oscar','Telia AB'),('Ben','Ramirent Oy'),('Ben','Telia AB');
  CREATE TABLE COMPANY (CName TEXT PRIMARY KEY, Founded INTEGER, Homepage TEXT);
  INSERT INTO COMPANY VALUES ('Telia AB',2001,'www.telia.se'),('Ramirent Oy',1989,'www.rr.fi');
  CREATE TABLE R (A TEXT, B TEXT, PRIMARY KEY (A, B));
  INSERT INTO R VALUES ('x','m'),('x','n'),('x','o'),('y','m'),('y','n'),('z','m'),('z','n'),('z','o');
  CREATE TABLE S (B TEXT PRIMARY KEY);
  INSERT INTO S VALUES ('m'),('n'),('o');
`;

/** Slide 42: outer joins, with NULLs */
const DB_OUTER = `
  CREATE TABLE A (Aid TEXT PRIMARY KEY, Ras TEXT);
  INSERT INTO A VALUES ('Ossi','Tax'),('Karo','Pudel'),('Mindy',NULL);
  CREATE TABLE B (Bid TEXT PRIMARY KEY, Ras TEXT);
  INSERT INTO B VALUES ('Fido','Tax'),('Emir','Kanintax'),('Lady',NULL);
`;

// ─── The expressions ────────────────────────────────────────────────────────

interface Example {
  slide: number;
  /** As typed: lecture notation, subscripts written plainly */
  ra: string;
  /** Result rows as the slide shows them (any order), or "error" */
  rows: (string | number | null)[][] | "error";
  /** Result columns, lower-cased, when the slide names them */
  columns?: string[];
  /** The subscripts the preview should show, in order */
  subs?: string[];
  /** NATURAL JOIN: PostgreSQL lists the shared columns first, so compare columns by name */
  anyColumnOrder?: boolean;
  /** Only the number of rows is checked */
  count?: number;
}

const PROJECTION: Example[] = [
  { slide: 6, ra: "π HundId, Färg HUND", rows: [["Fido", "Brun"], ["Karo", "Vit"], ["Lady", "Vit"], ["Pricken", "Vitsvart"]], columns: ["hundid", "färg"], subs: ["HundId, Färg"] },
  { slide: 7, ra: "π Svanslängd HUND", rows: [[10], [1], [0]], subs: ["Svanslängd"] },
  { slide: 10, ra: "π Namn, Lön ANSTÄLLD", rows: [["Per Kvist", 15000], ["Bo Gren", 20000], ["Sten Rot", 22000], ["Nils Hed", 30000], ["Eva Berg", 35000]], columns: ["namn", "lön"], subs: ["Namn, Lön"] },
  { slide: 10, ra: "π Lön, Namn ANSTÄLLD", rows: [[15000, "Per Kvist"], [20000, "Bo Gren"], [22000, "Sten Rot"], [30000, "Nils Hed"], [35000, "Eva Berg"]], columns: ["lön", "namn"], subs: ["Lön, Namn"] },
  { slide: 11, ra: "σ Chef = 'Eva Berg' ANSTÄLLD", rows: [["Per Kvist"], ["Bo Gren"], ["Nils Hed"], ["Eva Berg"]], subs: ["Chef = 'Eva Berg'"] },
  { slide: 11, ra: "σ Chef = Namn ANSTÄLLD", rows: [["Eva Berg"]], subs: ["Chef = Namn"] },
  { slide: 11, ra: "σ Chef = 'Eva Berg' AND Lön > 20000 ANSTÄLLD", rows: [["Nils Hed"], ["Eva Berg"]], subs: ["Chef = 'Eva Berg' AND Lön > 20000"] },
  { slide: 11, ra: "σ Avd = 'Parfym' ANSTÄLLD", rows: [["Per Kvist"], ["Bo Gren"], ["Eva Berg"]], subs: ["Avd = 'Parfym'"] },
  { slide: 13, ra: "ANSTÄLLD × AVDELNING", rows: [], count: 25, columns: ["namn", "lön", "chef", "avd", "anamn", "våning"] },
  { slide: 13, ra: "π Namn, Anamn (ANSTÄLLD × AVDELNING)", rows: [], count: 25, columns: ["namn", "anamn"], subs: ["Namn, Anamn"] },
  { slide: 9, ra: "A × B", rows: [["a", "x"], ["a", "y"], ["b", "x"], ["b", "y"], ["c", "x"], ["c", "y"]], columns: ["m", "n"] },
  { slide: 12, ra: "A * B", rows: [["a", "x"], ["a", "y"], ["b", "x"], ["b", "y"], ["c", "x"], ["c", "y"]], columns: ["m", "n"] },
];

const JOIN: Example[] = [
  { slide: 15, ra: "ANSTÄLLD ⋈ ANSTÄLLD.Avd = AVDELNING.Avd AVDELNING", rows: [["Pia", 5, 5, "Bröd"], ["Mia", 3, 3, "Vin"], ["Ken", 3, 3, "Vin"]], subs: ["ANSTÄLLD.Avd = AVDELNING.Avd"] },
  { slide: 15, ra: "ANSTÄLLD |X| ANSTÄLLD.Avd = AVDELNING.Avd AVDELNING", rows: [["Pia", 5, 5, "Bröd"], ["Mia", 3, 3, "Vin"], ["Ken", 3, 3, "Vin"]], subs: ["ANSTÄLLD.Avd = AVDELNING.Avd"] },
  { slide: 16, ra: "ANSTÄLLD ⋈ AVDELNING", rows: [["Pia", 5, "Bröd"], ["Mia", 3, "Vin"], ["Ken", 3, "Vin"]], columns: ["namn", "avd", "anamn"], anyColumnOrder: true },
  { slide: 16, ra: "ANSTÄLLD NATURAL JOIN AVDELNING", rows: [["Pia", 5, "Bröd"], ["Mia", 3, "Vin"], ["Ken", 3, "Vin"]], columns: ["namn", "avd", "anamn"], anyColumnOrder: true },
  { slide: 17, ra: "π Namn (ANSTÄLLD ⋈ (σ Anamn = 'Bröd' AVDELNING))", rows: [["Pia"]], subs: ["Namn", "Anamn = 'Bröd'"] },
  { slide: 20, ra: "π Namn (ANSTÄLLD ⋈ σ Anamn = 'Bröd' AVDELNING)", rows: [["Pia"]], subs: ["Namn", "Anamn = 'Bröd'"] },
  // "Ajdå! Nu går det inte att utföra en NATURAL JOIN!": π binds tighter, so
  // (π Namn ANSTÄLLD) ⋈ (σ … AVDELNING) has no common column
  { slide: 21, ra: "π Namn ANSTÄLLD ⋈ σ Anamn = 'Bröd' AVDELNING", rows: "error", subs: ["Namn", "Anamn = 'Bröd'"] },
  { slide: 22, ra: "Pers1 ← Person\nPers1", rows: [[1, "Lisa", 1.65, 60, "Sw"], [2, "Oscar", 1.8, 70, "UK"]], columns: ["id", "namn", "längd", "vikt", "land"] },
  { slide: 22, ra: "Pers2(id, name, length, weight, country) ← Person\nPers2", rows: [[1, "Lisa", 1.65, 60, "Sw"], [2, "Oscar", 1.8, 70, "UK"]], columns: ["id", "name", "length", "weight", "country"] },
  { slide: 22, ra: "Pers3(MittId, Mittland) ← π Id, land Person\nPers3", rows: [[1, "Sw"], [2, "UK"]], columns: ["mittid", "mittland"], subs: ["Id, land"] },
  {
    slide: 23,
    ra: "Rätt_avdelningar ← σ Anamn = 'Bröd' AVDELNING\nRätt_anställda ← ANSTÄLLD ⋈ Rätt_avdelningar\nRätt_uppgifter_om_anställda ← π Namn Rätt_anställda",
    rows: [["Pia"]],
    subs: ["Anamn = 'Bröd'", "Namn"],
  },
];

const SETS: Example[] = [
  { slide: 26, ra: "A ∪ B", rows: [["Fido", "Tax"], ["Karo", "Tax"], ["Mindy", "Pudel"], ["Ossi", "Dvärgtax"], ["Emir", "Tax"], ["Lady", "Schäfer"], ["Morris", "Welsh Corgie"]] },
  { slide: 26, ra: "A UNION B", rows: [["Fido", "Tax"], ["Karo", "Tax"], ["Mindy", "Pudel"], ["Ossi", "Dvärgtax"], ["Emir", "Tax"], ["Lady", "Schäfer"], ["Morris", "Welsh Corgie"]] },
  { slide: 27, ra: "A ∩ B", rows: [["Fido", "Tax"]] },
  { slide: 27, ra: "A INTERSECT B", rows: [["Fido", "Tax"]] },
  { slide: 28, ra: "A - B", rows: [["Karo", "Tax"], ["Mindy", "Pudel"], ["Ossi", "Dvärgtax"]] },
  { slide: 28, ra: "A DIFFERENCE B", rows: [["Karo", "Tax"], ["Mindy", "Pudel"], ["Ossi", "Dvärgtax"]] },
  { slide: 28, ra: "A MINUS B", rows: [["Karo", "Tax"], ["Mindy", "Pudel"], ["Ossi", "Dvärgtax"]] },
];

const EXAMPLE: Example[] = [
  {
    slide: 30,
    ra: "CAR_OWNER(Pname) ← π Owner CAR\nPERSONS ← π Pname PERSON\nHAVE_NO_CAR ← PERSONS - CAR_OWNER",
    rows: [],
    subs: ["Owner", "Pname"],
  },
  {
    slide: 31,
    ra: "RÖD_ÄGARE(Pname) ← π Owner (σ Colour = 'Red' CAR)\nALLA ← π Pname PERSON\nALLA - RÖD_ÄGARE",
    rows: [["Ben"]],
    subs: ["Owner", "Colour = 'Red'", "Pname"],
  },
  { slide: 33, ra: "γ MIN(Weight) Person", rows: [[55]], subs: ["MIN(Weight)"] },
  { slide: 33, ra: "γ SUM(Weight) Person", rows: [[195]], subs: ["SUM(Weight)"] },
  { slide: 34, ra: "Svar(MinimumVikt) ← γ MIN(Weight) Person\nSvar", rows: [[55]], columns: ["minimumvikt"], subs: ["MIN(Weight)"] },
  { slide: 34, ra: "Svar(Summan) ← γ SUM(Weight) Person\nSvar", rows: [[195]], columns: ["summan"], subs: ["SUM(Weight)"] },
  { slide: 35, ra: "Svar(Företag, Antal) ← Company γ COUNT(Person) WORKS_AT\nSvar", rows: [["Telia AB", 3], ["Ramirent Oy", 1]], columns: ["företag", "antal"], subs: ["COUNT(Person)"] },
  { slide: 35, ra: "Svar(Företag, Antal) ← γ Company; COUNT(Person) WORKS_AT\nSvar", rows: [["Telia AB", 3], ["Ramirent Oy", 1]], columns: ["företag", "antal"], subs: ["Company; COUNT(Person)"] },
  { slide: 35, ra: "RaderIWorksAt(Antal) ← γ COUNT(*) WORKS_AT\nRaderIWorksAt", rows: [[4]], columns: ["antal"], subs: ["COUNT(*)"] },
  {
    slide: 36,
    ra: "TEMP(Företag, Antal) ← Company γ COUNT(Person) WORKS_AT\nSVAR ← σ Antal > 1 TEMP",
    rows: [["Telia AB", 3]],
    columns: ["företag", "antal"],
    subs: ["COUNT(Person)", "Antal > 1"],
  },
  { slide: 37, ra: "R ÷ S", rows: [["x"], ["z"]], columns: ["a"] },
  { slide: 39, ra: "S(Person) ← π Pname PERSON\nR ← WORKS_AT\nR ÷ S", rows: [["Telia AB"]], columns: ["company"], subs: ["Pname"] },
];

const OUTER: Example[] = [
  { slide: 42, ra: "A ⋈ A.Ras = B.Ras B", rows: [["Ossi", "Tax", "Fido", "Tax"]], subs: ["A.Ras = B.Ras"] },
  { slide: 42, ra: "A ⟕ A.Ras = B.Ras B", rows: [["Ossi", "Tax", "Fido", "Tax"], ["Karo", "Pudel", null, null], ["Mindy", null, null, null]], subs: ["A.Ras = B.Ras"] },
  { slide: 42, ra: "A ⟖ A.Ras = B.Ras B", rows: [["Ossi", "Tax", "Fido", "Tax"], [null, null, "Emir", "Kanintax"], [null, null, "Lady", null]], subs: ["A.Ras = B.Ras"] },
  {
    slide: 42,
    ra: "A ⟗ A.Ras = B.Ras B",
    rows: [["Ossi", "Tax", "Fido", "Tax"], ["Karo", "Pudel", null, null], ["Mindy", null, null, null], [null, null, "Emir", "Kanintax"], [null, null, "Lady", null]],
    subs: ["A.Ras = B.Ras"],
  },
];

// ─── Copying from the PDF ───────────────────────────────────────────────────

/**
 * The characters PowerPoint's Symbol and Wingdings fonts put on the clipboard,
 * as they come out of the lecture PDF (checked with pdftotext).
 */
const PDF_CHARACTERS: Record<string, string> = {
  "π": "", "σ": "", "θ": "", "∪": "", "∩": "", "÷": "",
  "←": "", "'": "’",
};

function asCopiedFromPdf(ra: string): string {
  let out = "";
  for (const ch of ra) out += PDF_CHARACTERS[ch] ?? ch;
  // Quotes come in pairs ‘…’ or ’…’ in the slides
  return out;
}

// ─── Running ────────────────────────────────────────────────────────────────

type Engine = "sqlite" | "postgresql";

async function openEngine(kind: Engine, schema: string): Promise<DatabaseEngine> {
  if (kind === "sqlite") {
    const SQL = await initSqlJs();
    const db = new SQL.Database();
    db.run(schema);
    return new SqliteEngine(db);
  }
  const pg = new PGlite();
  await pg.exec(schema);
  return new PgliteEngine(pg);
}

function canonical(rows: unknown[][]): string[] {
  return rows.map(r => JSON.stringify(r.map(v => (typeof v === "number" ? Math.round(v * 100) / 100 : v ?? null)))).sort();
}

const SUITES: [string, string, Example[]][] = [
  ["projection, selection and products (slides 6–13)", DB_PROJECTION, PROJECTION],
  ["joins and assignment (slides 15–23)", DB_JOIN, JOIN],
  ["set operations (slides 26–28)", DB_SETS, SETS],
  ["difference, aggregation and division (slides 29–39)", DB_EXAMPLE, EXAMPLE],
  ["outer joins (slide 42)", DB_OUTER, OUTER],
];

describe.each(["sqlite", "postgresql"] as const)("lecture F5 on %s", (kind) => {
  describe.each(SUITES)("%s", (_title, schema, examples) => {
    let engine: DatabaseEngine;
    beforeAll(async () => { engine = await openEngine(kind, schema); }, 30_000);
    afterAll(async () => { await engine.close(); });

    async function run(ra: string) {
      const res = await engine.exec(await raToSQL(ra, engine));
      const last = res[res.length - 1];
      return last ? { columns: last.columns.map(c => c.toLowerCase()), values: last.values } : { columns: [], values: [] };
    }

    for (const ex of examples) {
      for (const [how, text] of [["typed", ex.ra], ["copied from the PDF", asCopiedFromPdf(ex.ra)]] as const) {
        it(`slide ${ex.slide}, ${how}: ${JSON.stringify(text)}`, async () => {
          if (ex.rows === "error") {
            await expect(run(text)).rejects.toThrow(RAError);
            return;
          }
          const res = await run(text);
          if (ex.count !== undefined) {
            expect(res.values.length).toBe(ex.count);
            if (ex.columns) expect(res.columns).toEqual(ex.columns);
            return;
          }
          if (ex.columns && ex.anyColumnOrder) {
            expect([...res.columns].sort()).toEqual([...ex.columns].sort());
            const order = ex.columns.map(c => res.columns.indexOf(c));
            res.values = res.values.map(r => order.map(k => r[k]));
          } else if (ex.columns) {
            expect(res.columns).toEqual(ex.columns);
          }
          // The slides show only the first columns of σ results
          const width = ex.rows[0]?.length ?? 0;
          const values = width > 0 ? res.values.map(r => r.slice(0, width)) : res.values;
          expect(canonical(values)).toEqual(canonical(ex.rows));
        });
      }
    }
  });
});

// ─── Preview ────────────────────────────────────────────────────────────────

function decode(html: string): string {
  return html.replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&amp;/g, "&");
}

function subscripts(html: string): string[] {
  return [...html.matchAll(/<sub[^>]*>([\s\S]*?)<\/sub>/g)].map(m => decode(m[1]).replace(/\s+/g, " ").trim());
}

describe("lecture F5 in the preview", () => {
  const all = SUITES.flatMap(([, , examples]) => examples);
  for (const ex of all) {
    for (const [how, text] of [["typed", ex.ra], ["copied from the PDF", asCopiedFromPdf(ex.ra)]] as const) {
      it(`slide ${ex.slide}, ${how}: ${JSON.stringify(text)}`, () => {
        for (const forExport of [false, true]) {
          const html = renderRAPreview(text, forExport);
          const visible = decode(html.replace(/<br\/>/g, "\n"));
          // No delimiters and no private-use characters on screen
          expect(visible).not.toMatch(/[[\]{}-]/);
          if (ex.subs) expect(subscripts(html)).toEqual(ex.subs.map(s => s.replace(/'/g, "'")));
          else expect(subscripts(html)).toEqual([]);
        }
      });
    }
  }
});
