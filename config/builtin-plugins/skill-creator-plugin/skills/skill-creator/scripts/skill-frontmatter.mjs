/** 便携作者预检使用 LCode 支持的顶层 scalar/block 子集，不宣称通用 YAML 或宿主 schema。 */
export function readSkillMetadata(content) {
  const lines = content.replace(/^\uFEFF/u, "").split(/\r?\n/u);
  if (lines[0]?.trim() !== "---") throw new Error("SKILL.md must start with YAML frontmatter");
  const end = lines.findIndex((line, index) => index > 0 && line.trim() === "---");
  if (end < 1) throw new Error("Skill frontmatter is not closed");
  const values = {};
  const errors = [];
  for (let index = 1; index < end; index++) {
    const line = lines[index];
    if (!line.trim() || line.trim().startsWith("#") || /^\s/u.test(line)) continue;
    const separator = line.indexOf(":");
    if (separator <= 0) {
      errors.push("Invalid frontmatter line");
      continue;
    }
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if (Object.hasOwn(values, key)) errors.push("Duplicate frontmatter field: " + key);
    if (/^[>|][+-]?$/u.test(value)) {
      const style = value[0];
      const block = [];
      while (index + 1 < end && (!lines[index + 1].trim() || /^\s/u.test(lines[index + 1])))
        block.push(lines[++index]);
      const indentation = Math.min(
        ...block.filter((text) => text.trim()).map((text) => text.match(/^\s*/u)[0].length),
      );
      const text = block.map((part) =>
        part.trim() ? part.slice(Number.isFinite(indentation) ? indentation : 0) : "",
      );
      value =
        style === "|"
          ? text.join("\n").trim()
          : text
              .join("\n")
              .trim()
              .split(/\n\s*\n/u)
              .map((paragraph) =>
                paragraph
                  .split("\n")
                  .map((part) => part.trim())
                  .join(" "),
              )
              .join("\n");
    } else if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1).trim();
    }
    values[key] = value;
  }
  return {
    values,
    errors,
    body: lines
      .slice(end + 1)
      .join("\n")
      .trim(),
  };
}
