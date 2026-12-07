export function chunkMarkdown(markdown: string, maxChars = 800): string[] {
  const sections = markdown
    .split(/\n(?=## )/)
    .map((s) => s.trim())
    .filter((s) => s && !/^# [^\n]*$/.test(s));
  const chunks: string[] = [];

  for (const section of sections) {
    if (section.length <= maxChars) {
      chunks.push(section);
      continue;
    }
    let current = "";
    for (const paragraph of section.split(/\n\s*\n/)) {
      if (current && current.length + paragraph.length > maxChars) {
        chunks.push(current.trim());
        current = "";
      }
      current += paragraph + "\n\n";
    }
    if (current.trim()) chunks.push(current.trim());
  }
  return chunks;
}
