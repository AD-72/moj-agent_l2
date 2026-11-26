import type { MissionOutput, MissionSection } from "./mission-types";

// Wynik misji jako zwykły tekst do wklejenia (przycisk „Kopiuj jako tekst”). Bez importów serwerowych: używa go strona
// w przeglądarce. Zawiera te same sekcje w tej samej kolejności co ekran: tytuł, uwagę, sekcje (akapity, punkty, tabela,
// linki z adresami) i datę wykonania.

function tableToText(table: NonNullable<MissionSection["table"]>): string {
  const lines = [table.columns.join(" | "), ...table.rows.map((row) => [row.label, ...row.cells].join(" | "))];
  return lines.join("\n");
}

function sectionToText(section: MissionSection): string {
  const lines: string[] = [section.title];
  for (const paragraph of section.paragraphs ?? []) lines.push(paragraph);
  if (section.table) lines.push(tableToText(section.table));
  for (const bullet of section.bullets ?? []) lines.push(`- ${bullet}`);
  (section.links ?? []).forEach((link, i) => {
    const prefix = section.ordered ? `${i + 1}.` : "-";
    lines.push(`${prefix} ${link.title} — ${link.url}`);
  });
  const empty = !section.paragraphs?.length && !section.bullets?.length && !section.links?.length && !section.table;
  if (empty && section.empty) lines.push(section.empty);
  return lines.join("\n");
}

// `generatedLabel`: data i godzina wykonania już sformatowane po polsku (albo null, gdy nie ma).
export function missionOutputToText(output: MissionOutput, generatedLabel: string | null): string {
  const parts: string[] = [output.title];
  if (output.notice) parts.push(`Uwaga: ${output.notice}`);
  for (const section of output.sections) parts.push(sectionToText(section));
  if (generatedLabel) parts.push(`Misja wykonana: ${generatedLabel}`);
  return parts.join("\n\n");
}
