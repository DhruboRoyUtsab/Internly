/** Splits "Java, SQL, NestJS" into its parts. */
export function splitList(text: string | null | undefined): string[] {
  return (text ?? '')
    .split(/[,;\n]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * What two spellings of one skill have in common: "Node.js", "NodeJS" and "node" are equal.
 * "C", "C++" and "C#" stay different.
 */
export function skillKey(skill: string): string {
  const key = skill.toLowerCase().replace(/[^\p{L}\p{N}+#]/gu, '');
  return key.length > 3 ? key.replace(/js$/, '') : key;
}

/** The skills in a text by key, each one once, in the spelling that came first. */
export function skillsByKey(
  text: string | null | undefined,
): Map<string, string> {
  const skills = new Map<string, string>();
  for (const skill of splitList(text)) {
    const key = skillKey(skill);
    if (key && !skills.has(key)) skills.set(key, skill);
  }
  return skills;
}

function words(text: string): string {
  return ` ${text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#]+/gu, ' ')
    .trim()} `;
}

/** Whether a text contains a phrase as whole words, so "AI" is not found in "Email". */
export function mentions(text: string, phrase: string): boolean {
  const wanted = words(phrase);
  return wanted.trim() !== '' && words(text).includes(wanted);
}
