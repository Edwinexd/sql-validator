/*
Relational Algebra engine for sql-validator
Copyright (C) 2026 Edwin Sundberg

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU General Public License for more details.

You should have received a copy of the GNU General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

*/

import { useState } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { useLanguage } from "../i18n/context";

/** An operator symbol in the reference's examples */
const OP = (text: string) => <span className="text-purple-600 dark:text-purple-400">{text}</span>;

const RAReference = () => {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="text-sm text-blue-600 dark:text-blue-400 hover:underline"
      >
        {t("raReference")}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto p-6">
          <div className="mb-4">
            <h2 className="text-xl font-bold">{t("raReference")}</h2>
          </div>
          <div className="space-y-5 text-sm">
            <p className="text-gray-700 dark:text-gray-300">{t("raIntro")}</p>

            {/* Unary Operators */}
            <section>
              <h3 className="font-semibold text-base mb-2">{t("raUnaryOps")}</h3>
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b dark:border-slate-600">
                    <th className="text-left py-1 pr-3 font-medium">{t("raColOp")}</th>
                    <th className="text-left py-1 pr-3 font-medium">{t("raColSyntax")}</th>
                    <th className="text-left py-1 font-medium">{t("raColDesc")}</th>
                  </tr>
                </thead>
                <tbody className="font-mono">
                  <tr className="border-b dark:border-slate-700">
                    <td className="py-1.5 pr-3">σ / sigma</td>
                    <td className="py-1.5 pr-3 text-purple-600 dark:text-purple-400">σ age &gt; 20 (R)</td>
                    <td className="py-1.5 font-sans">{t("raDescSelection")}</td>
                  </tr>
                  <tr className="border-b dark:border-slate-700">
                    <td className="py-1.5 pr-3">π / pi</td>
                    <td className="py-1.5 pr-3 text-purple-600 dark:text-purple-400">π name, city (R)</td>
                    <td className="py-1.5 font-sans">{t("raDescProjection")}</td>
                  </tr>
                  <tr className="border-b dark:border-slate-700">
                    <td className="py-1.5 pr-3">ρ / rho</td>
                    <td className="py-1.5 pr-3 text-purple-600 dark:text-purple-400">ρ S (R)<br />ρ S(a, b) (R)<br />ρ old→new (R)</td>
                    <td className="py-1.5 font-sans">{t("raDescRename")}</td>
                  </tr>
                  <tr className="border-b dark:border-slate-700">
                    <td className="py-1.5 pr-3">γ / gamma</td>
                    <td className="py-1.5 pr-3 text-purple-600 dark:text-purple-400">γ city (R)<br />γ city; COUNT(id) AS n (R)<br />city γ COUNT(id) (R)<br />γ COUNT(*) (R)</td>
                    <td className="py-1.5 font-sans">{t("raDescGroup")}</td>
                  </tr>
                  <tr className="border-b dark:border-slate-700">
                    <td className="py-1.5 pr-3">τ / tau</td>
                    <td className="py-1.5 pr-3 text-purple-600 dark:text-purple-400">τ name (R)<br />τ age desc, name (R)</td>
                    <td className="py-1.5 font-sans">{t("raDescSort")}</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 pr-3">δ / delta</td>
                    <td className="py-1.5 pr-3 text-purple-600 dark:text-purple-400">δ (R)</td>
                    <td className="py-1.5 font-sans">{t("raDescDistinct")}</td>
                  </tr>
                </tbody>
              </table>
            </section>

            {/* Binary Operators */}
            <section>
              <h3 className="font-semibold text-base mb-2">{t("raBinaryOps")}</h3>
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b dark:border-slate-600">
                    <th className="text-left py-1 pr-3 font-medium">{t("raColOp")}</th>
                    <th className="text-left py-1 pr-3 font-medium">{t("raColSyntax")}</th>
                    <th className="text-left py-1 font-medium">{t("raColDesc")}</th>
                  </tr>
                </thead>
                <tbody className="font-mono">
                  <tr className="border-b dark:border-slate-700">
                    <td className="py-1.5 pr-3">× / * / cross</td>
                    <td className="py-1.5 pr-3 text-purple-600 dark:text-purple-400">R × S</td>
                    <td className="py-1.5 font-sans">{t("raDescCross")}</td>
                  </tr>
                  <tr className="border-b dark:border-slate-700">
                    <td className="py-1.5 pr-3">⋈ / natjoin</td>
                    <td className="py-1.5 pr-3 text-purple-600 dark:text-purple-400">R ⋈ S<br />R NATURAL JOIN S</td>
                    <td className="py-1.5 font-sans">{t("raDescNatJoin")}</td>
                  </tr>
                  <tr className="border-b dark:border-slate-700">
                    <td className="py-1.5 pr-3">⋈ / join</td>
                    <td className="py-1.5 pr-3 text-purple-600 dark:text-purple-400">R ⋈ R.id = S.id S</td>
                    <td className="py-1.5 font-sans">{t("raDescThetaJoin")}</td>
                  </tr>
                  <tr className="border-b dark:border-slate-700">
                    <td className="py-1.5 pr-3">∪ / union</td>
                    <td className="py-1.5 pr-3 text-purple-600 dark:text-purple-400">R ∪ S</td>
                    <td className="py-1.5 font-sans">{t("raDescUnion")}</td>
                  </tr>
                  <tr className="border-b dark:border-slate-700">
                    <td className="py-1.5 pr-3">∩ / intersect</td>
                    <td className="py-1.5 pr-3 text-purple-600 dark:text-purple-400">R ∩ S</td>
                    <td className="py-1.5 font-sans">{t("raDescIntersect")}</td>
                  </tr>
                  <tr className="border-b dark:border-slate-700">
                    <td className="py-1.5 pr-3">− / minus / difference</td>
                    <td className="py-1.5 pr-3 text-purple-600 dark:text-purple-400">R − S</td>
                    <td className="py-1.5 font-sans">{t("raDescMinus")}</td>
                  </tr>
                  <tr className="border-b dark:border-slate-700">
                    <td className="py-1.5 pr-3">÷ / divide</td>
                    <td className="py-1.5 pr-3 text-purple-600 dark:text-purple-400">R ÷ S</td>
                    <td className="py-1.5 font-sans">{t("raDescDivide")}</td>
                  </tr>
                  <tr className="border-b dark:border-slate-700">
                    <td className="py-1.5 pr-3">⟕ ⟖ ⟗ / leftjoin, rightjoin, fulljoin</td>
                    <td className="py-1.5 pr-3 text-purple-600 dark:text-purple-400">R ⟕ R.id = S.id S</td>
                    <td className="py-1.5 font-sans">{t("raDescOuterJoin")}</td>
                  </tr>
                  <tr className="border-b dark:border-slate-700">
                    <td className="py-1.5 pr-3">⋉ ⋊ / leftsemijoin, rightsemijoin</td>
                    <td className="py-1.5 pr-3 text-purple-600 dark:text-purple-400">R ⋉ S</td>
                    <td className="py-1.5 font-sans">{t("raDescSemiJoin")}</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 pr-3">▷ / antijoin</td>
                    <td className="py-1.5 pr-3 text-purple-600 dark:text-purple-400">R ▷ S</td>
                    <td className="py-1.5 font-sans">{t("raDescAntiJoin")}</td>
                  </tr>
                </tbody>
              </table>
            </section>

            {/* Results and column names */}
            <section>
              <h3 className="font-semibold text-base mb-2">{t("raResults")}</h3>
              <div className="font-mono text-xs bg-slate-50 dark:bg-slate-800 rounded-md p-3 space-y-1.5">
                <p>{OP("π")} id, Person.name (Person {OP("⋈")} Student)</p>
                <p>{OP("π")} Person.id, name (Person {OP("⋈")} Person.id = Student.id Student)</p>
                <p className="font-sans text-gray-500 text-xs">{t("raNoteQualify")}</p>
                <p className="font-sans text-gray-500 text-xs">{t("raNoteSets")}</p>
              </div>
            </section>

            {/* Assignment */}
            <section>
              <h3 className="font-semibold text-base mb-2">{t("raAssignment")}</h3>
              <div className="font-mono text-xs bg-slate-50 dark:bg-slate-800 rounded-md p-3 space-y-1.5">
                <pre className="whitespace-pre">A {OP("←")} {OP("σ")} age &gt; 20 (Person){"\n"}B {OP("←")} {OP("π")} name, city{"\n"}      (A {OP("⋈")} Student){"\n"}Svar(namn, stad) {OP("←")} B</pre>
                <p className="font-sans text-gray-500 text-xs">{t("raNoteAssignment")}</p>
              </div>
            </section>

            {/* Notation */}
            <section>
              <h3 className="font-semibold text-base mb-2">{t("raNotation")}</h3>
              <div className="space-y-1.5 font-mono text-xs bg-slate-50 dark:bg-slate-800 rounded-md p-3">
                <p>{OP("σ")} cond (R) <span className="font-sans text-gray-500">{t("raNoteImplicit")}</span></p>
                <p>{OP("σ")}[cond](R) <span className="font-sans text-gray-500">{t("raNoteBrackets")}</span></p>
                <p>{OP("σ")}{"{cond}"}(R) <span className="font-sans text-gray-500">{t("raNoteCurly")}</span></p>
                <p>{OP("σ")}{"_{cond}"}(R) <span className="font-sans text-gray-500">{t("raNoteLaTeX")}</span></p>
                <p>{OP("π")} cols {OP("σ")} cond R <span className="font-sans text-gray-500">{t("raNoteChain")}</span></p>
                <p>-- text <span className="font-sans text-gray-500">{t("raNoteComment")}</span></p>
                <p className="font-sans text-gray-500 pt-1">{t("raNotePaste")}</p>
              </div>
              <p className="mt-2 rounded-md border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/30 px-3 py-2">{t("raNoteHandIn")}</p>
            </section>

            {/* Conditions */}
            <section>
              <h3 className="font-semibold text-base mb-2">{t("raConditions")}</h3>
              <div className="font-mono text-xs bg-slate-50 dark:bg-slate-800 rounded-md p-3 space-y-1.5">
                <p>age &gt; 20 <span className="text-blue-600">AND</span> city = <span className="text-green-600">&apos;York&apos;</span></p>
                <p>(age &gt; 20 <span className="text-blue-600">OR</span> age &lt; 10)</p>
                <p><span className="text-blue-600">NOT</span> active = 1</p>
                <p className="font-sans text-gray-500 text-xs">{t("raNoteComparison")}</p>
              </div>
            </section>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default RAReference;
