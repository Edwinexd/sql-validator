// Examples of the specification (spec.dfy), proven: what it accepts and rejects.

ghost function ExampleDb(): Database
{
  Database([TableInfo("Person", ["id", "namn"]), TableInfo("Teacher", ["id", "room"])], [[], []])
}

ghost function T(name: string): RANode { RANode.table(name) }
ghost function Ref(t: string, c: string): ColumnRef { ColumnRef(Some(t), c) }
ghost function Bare(c: string): ColumnRef { ColumnRef(None, c) }
ghost function Prog(e: RANode): Program { Program([], e) }

/** A column shared by a natural join can be qualified by either relation */
lemma ExampleNaturalJoinQualifiers()
  ensures specAccepts(Prog(RANode.projection([Ref("Teacher", "id")], RANode.naturalJoin(T("Person"), T("Teacher")))), ExampleDb())
  ensures specAccepts(Prog(RANode.projection([Ref("Person", "id")], RANode.naturalJoin(T("Person"), T("Teacher")))), ExampleDb())
  ensures specAccepts(Prog(RANode.projection([Bare("id")], RANode.naturalJoin(T("Person"), T("Teacher")))), ExampleDb())
{
  IdentEqEquiv();
}

/** In a product both id columns stay: unqualified id is ambiguous, qualified is fine */
lemma ExampleProductAmbiguity()
  ensures !specAccepts(Prog(RANode.projection([Bare("id")], RANode.crossProduct(T("Person"), T("Teacher")))), ExampleDb())
  ensures specAccepts(Prog(RANode.projection([Ref("Teacher", "id")], RANode.crossProduct(T("Person"), T("Teacher")))), ExampleDb())
{
  IdentEqEquiv();
  var db := ExampleDb();
  var pc := [Col("id", ["Person"]), Col("namn", ["Person"])];
  var tc := [Col("id", ["Teacher"]), Col("room", ["Teacher"])];
  assert FromNames(["id", "namn"], ["Person"]) == pc;
  assert FromNames(["id", "room"], ["Teacher"]) == tc;
  assert LastBinding([], "Person") == -1 && LastBinding([], "Teacher") == -1;
  assert FirstTable(db.tables, "Person") == 0;
  assert !identEq("Person", "Teacher");
  assert FirstTable(db.tables[1..], "Teacher") == 0;
  assert FirstTable(db.tables, "Teacher") == 1;
  assert SpecRel(T("Person"), db, []) == Some(SRel(RA.table(0), pc));
  assert SpecRel(T("Teacher"), db, []) == Some(SRel(RA.table(1), tc));
  var cols := pc + tc;
  assert cols == [Col("id", ["Person"]), Col("namn", ["Person"]), Col("id", ["Teacher"]), Col("room", ["Teacher"])];
  assert SpecRel(RANode.crossProduct(T("Person"), T("Teacher")), db, []) == Some(SRel(RA.product(RA.table(0), RA.table(1)), cols));
  assert Denotes(cols, Bare("id"), 0) && !Denotes(cols, Bare("id"), 1) && Denotes(cols, Bare("id"), 2) && !Denotes(cols, Bare("id"), 3);
  assert DenotedBelow(cols, Bare("id"), 1) == [0];
  assert DenotedBelow(cols, Bare("id"), 2) == [0];
  assert DenotedBelow(cols, Bare("id"), 3) == [0, 2];
  assert DenotedBelow(cols, Bare("id"), 4) == [0, 2];
  assert SpecResolve(cols, Bare("id")).None?;
  assert [Bare("id")][0] == Bare("id") && !SpecResolve(cols, [Bare("id")][0]).Some?;
  assert SpecRefs(cols, [Bare("id")]).None?;
  assert SpecRel(RANode.projection([Bare("id")], RANode.crossProduct(T("Person"), T("Teacher"))), db, []).None?;
  assert SpecEnv([], db) == Some([]);
}

/** Names ignore ASCII case; unknown names are rejected */
lemma ExampleNames()
  ensures specAccepts(Prog(RANode.projection([Ref("PERSON", "NAMN")], T("person"))), ExampleDb())
  ensures !specAccepts(Prog(T("Student")), ExampleDb())
  ensures !specAccepts(Prog(RANode.projection([Bare("room")], T("Person"))), ExampleDb())
{
  IdentEqEquiv();
  // PERSON = person and NAMN = namn, letter by letter
  assert identEqFrom("PERSON", "Person", 6);
  assert identEqFrom("PERSON", "Person", 5) && identEqFrom("PERSON", "Person", 4) && identEqFrom("PERSON", "Person", 3);
  assert identEqFrom("PERSON", "Person", 2) && identEqFrom("PERSON", "Person", 1) && identEqFrom("PERSON", "Person", 0);
  assert identEqFrom("person", "Person", 6);
  assert identEqFrom("person", "Person", 5) && identEqFrom("person", "Person", 4) && identEqFrom("person", "Person", 3);
  assert identEqFrom("person", "Person", 2) && identEqFrom("person", "Person", 1) && identEqFrom("person", "Person", 0);
  assert identEqFrom("namn", "NAMN", 4) && identEqFrom("namn", "NAMN", 3) && identEqFrom("namn", "NAMN", 2);
  assert identEqFrom("namn", "NAMN", 1) && identEqFrom("namn", "NAMN", 0);
  assert !identEqFrom("namn", "room", 0);
  assert FirstTable(ExampleDb().tables, "person") == 0;
  var cols := [Col("id", ["Person"]), Col("namn", ["Person"])];
  assert FromNames(["id", "namn"], ["Person"]) == cols;
  assert "Person" in cols[1].quals && identEq("Person", "PERSON");
  assert !Denotes(cols, Ref("PERSON", "NAMN"), 0) && Denotes(cols, Ref("PERSON", "NAMN"), 1);
  assert DenotedBelow(cols, Ref("PERSON", "NAMN"), 1) == [];
  assert DenotedBelow(cols, Ref("PERSON", "NAMN"), 2) == [1];
  assert !Denotes(cols, Bare("room"), 0) && !Denotes(cols, Bare("room"), 1);
  assert DenotedBelow(cols, Bare("room"), 2) == [];
  assert SpecResolve(cols, Bare("room")).None?;
  assert [Bare("room")][0] == Bare("room") && !SpecResolve(cols, [Bare("room")][0]).Some?;
  assert SpecRefs(cols, [Bare("room")]).None?;
  assert LastBinding([], "Person") == -1 && FirstTable(ExampleDb().tables, "Person") == 0;
  assert SpecRel(T("Person"), ExampleDb(), []) == Some(SRel(RA.table(0), cols));
  assert SpecRel(RANode.projection([Bare("room")], T("Person")), ExampleDb(), []).None?;
  assert SpecEnv([], ExampleDb()) == Some([]);
  // Student is neither a variable nor a table
  assert !identEq("Person", "Student") && !identEq("Teacher", "Student");
  assert FirstTable(ExampleDb().tables[1..][1..], "Student") == -1;
}
