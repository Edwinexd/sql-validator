# Changelog

## 2026-12-09 - Relational algebra: every example from the lecture slides
Every relational algebra example in the lecture slides now works and gives the result shown on the slide, both typed and copied from the PDF. New: naming the result's columns in an assignment (Svar(Företag, Antal) ← …), grouping columns before the aggregation symbol (Company γ COUNT(Person) WORKS_AT), COUNT(*), A * B, NATURAL JOIN and DIFFERENCE, and the symbols ≠ ≤ ≥ and ƒ. Characters that PowerPoint's Symbol font leaves in copied text are understood. Fixed: tables and assignments with å, ä or ö in their names (ANSTÄLLD) failed on PostgreSQL, and a semi-join or anti-join on such a table could silently return every row.

## 2026-12-09 - Relational algebra: formal grammar and proof
The relational algebra notation now has a formal grammar, and the parser is tested to accept exactly what it describes. The conversion to SQL is proven correct for σ, π, ρ, δ, ×, ⋈, ∪, ∩, −, ÷, ⋉, ⋊ and ▷. This found two cases that failed: grouping without aggregates written without brackets (γ city (Person)), and an assignment following a condition that ends in a name directly before the parenthesis (A ← σ x = y(R) followed by B ← …). Both now work, and an empty γ subscript is reported as an error.

## 2026-12-09 - Relational algebra: lecture notation and assignments
Assignments (A ← …) now work with every operator, so you can split long answers into steps. Previously a natural join, difference, division or semi-join on an assigned variable failed with "Table 'A' does not exist". Expressions can now continue over several lines, and statements are separated by starting a new assignment or with a semicolon. Lecture notation pasted from Word now works without brackets, including theta joins (Person ⋈ Person.id = Student.id Student), conditions in parentheses (σ (age > 20 OR city = 'York') (Person)) and renaming a relation (ρ P (Person)). Symbols from Word such as ⨝, Π, Σ, ∖, ⟵ and curly quotes are understood. The preview shows these subscripts the same way as bracketed ones, the reference now leads with lecture notation, and relational algebra also works with the PostgreSQL engine. Several cases that silently gave wrong results are fixed: renaming a column (ρ old→new) no longer drops the other columns, ∪, ∩ and − now match columns by name instead of position, and A − (B ∪ C) is no longer evaluated as (A − B) ∪ C. Operators written without spaces (Person×Student) and a bare table name now work too.

## 2026-06-14 - PostgreSQL engine
You can now choose between SQLite and PostgreSQL in the menu above the schema. PostgreSQL gives proper data types. The editor also gained autocomplete for table and column names.

## 2026-06-14 - Relational algebra mode
You can now answer questions with relational algebra instead of SQL. Use the SQL/RA toggle to switch. Expressions are converted to SQL and run the same way, and the generated SQL is shown for reference.

## 2026-06-14 - More varied people in the database
The database now includes people who are neither students nor teachers. Some solutions that assumed every person is a student or a teacher will no longer be accepted.

## 2026-03-19 - Changelog added
A changelog has been added to the app to keep you updated on new features and bug fixes.

## 2026-03-16 - Support for 0-results in aggregate questions
Aggregate questions (e.g. COUNT) now also accept solutions that include rows with 0-results via OUTER JOIN or UNION. Both variants (with and without 0-rows) are accepted.

## 2026-03-11 - Multi-language support (Swedish & English)
The validator now supports both Swedish and English. Select language in the menu above the schema.

## 2026-03-11 - Language check in save files
Import/export of save files now checks that the language matches. A warning is shown if the save file was created with a different language.

## 2026-02-01 - Merge support for imports
When importing save files you can now choose between overwriting or merging with existing answers.
