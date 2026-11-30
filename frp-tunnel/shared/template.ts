export const TEMPLATE_VARIABLES = ["project", "branch", "worktree", "service", "random"] as const;
export type TemplateVariable = (typeof TEMPLATE_VARIABLES)[number];
export type TemplateValues = Record<TemplateVariable, string>;

/** Longest DNS label. */
const MAX_LABEL_LENGTH = 63;
const PLACEHOLDER = /\{([^{}]*)\}/g;

/** Lowercases and reduces text to one DNS label: letters, digits, and inner hyphens. */
export function sanitizeLabel(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, MAX_LABEL_LENGTH)
    .replace(/-+$/, "");
}

const isVariable = (name: string): name is TemplateVariable =>
  (TEMPLATE_VARIABLES as readonly string[]).includes(name);

/** Returns an error message, or null when the template only uses known variables. */
export function validateTemplate(template: string): string | null {
  const unknown = [...template.matchAll(PLACEHOLDER)]
    .map((match) => match[1] ?? "")
    .filter((name) => !isVariable(name));
  if (unknown.length > 0) {
    return `Unknown variable ${unknown.map((name) => `{${name}}`).join(", ")}. Use ${TEMPLATE_VARIABLES.map((name) => `{${name}}`).join(", ")}.`;
  }
  if (/[{}]/.test(template.replace(PLACEHOLDER, ""))) return "Unbalanced braces.";
  return null;
}

/** Renders a hostname label; each value and the whole result are sanitized. */
export function renderSubdomain(template: string, values: TemplateValues): string {
  const error = validateTemplate(template);
  if (error) throw new Error(error);
  const rendered = template.replace(PLACEHOLDER, (_match, name: string) =>
    isVariable(name) ? sanitizeLabel(values[name]) : "",
  );
  const label = sanitizeLabel(rendered);
  if (!label) throw new Error(`The subdomain template "${template}" produced an empty hostname.`);
  return label;
}
