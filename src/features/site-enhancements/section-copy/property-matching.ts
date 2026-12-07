export type SectionPropertyOption = { code: string; label: string };

function normalizedName(name: string): string {
  return name.split(/\s+[\\/|]\s+/, 1)[0].normalize("NFKC").toLowerCase().replace(/ё/g, "е").replace(/[^\p{L}\p{N}]+/gu, "");
}

function normalizedCode(code: string): string {
  return code.normalize("NFKC").toUpperCase().split(/[\\/|#:]/, 1)[0].replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_+|_+$/g, "");
}

export function findSectionPropertyOptions(
  code: string,
  title: string,
  options: SectionPropertyOption[],
  propertyName = title,
): SectionPropertyOption[] {
  const exact = options.find((option) => option.code === code);
  const optionName = (option: SectionPropertyOption) => {
    const suffix = `(${option.code})`;
    return normalizedName(option.label.endsWith(suffix) ? option.label.slice(0, -suffix.length) : option.label);
  };
  const titles = new Set([normalizedName(title), normalizedName(propertyName), exact ? optionName(exact) : ""]);
  titles.delete("");
  const key = normalizedCode(code);
  const base = (value: string) => value.replace(/(?:_(?:COPY|КОПИЯ)(?:_\d+)?|_\d+)$/, "");
  const seen = new Set(exact ? [exact.code] : []);
  const result = exact ? [exact] : [];

  for (const option of options) {
    if (seen.has(option.code) || !titles.has(optionName(option))) continue;
    const candidate = normalizedCode(option.code);
    if (!key || !candidate) continue;
    if (base(candidate) !== base(key) && !candidate.startsWith(`${key}_`) && !key.startsWith(`${candidate}_`)) continue;
    result.push(option);
    seen.add(option.code);
  }
  return result;
}
