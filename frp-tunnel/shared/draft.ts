import type { FrpSettings } from "./settings.js";
import { validateTemplate } from "./template.js";

export interface FrpDraft {
  binaryPath: string;
  serverAddr: string;
  serverPort: string;
  authToken: string;
  subdomainHost: string;
  subdomainTemplate: string;
  publicScheme: "https" | "http";
  publicPort: string;
}

export type DraftErrors = Partial<
  Record<"serverPort" | "publicPort" | "subdomainTemplate", string>
>;

export function draftFromSettings(values: FrpSettings): FrpDraft {
  return {
    binaryPath: values.binaryPath ?? "",
    serverAddr: values.serverAddr ?? "",
    serverPort: values.serverPort === undefined ? "" : String(values.serverPort),
    authToken: values.authToken ?? "",
    subdomainHost: values.subdomainHost ?? "",
    subdomainTemplate: values.subdomainTemplate ?? "",
    publicScheme: values.publicScheme ?? "https",
    publicPort: values.publicPort === undefined ? "" : String(values.publicPort),
  };
}

function parsePort(text: string): { value?: number; error?: string } {
  const trimmed = text.trim();
  if (!trimmed) return {};
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    return { error: "Enter a port from 1 to 65535." };
  }
  return { value };
}

/** Blank text fields are omitted so the plugin falls back to its defaults. */
export function settingsFromDraft(
  draft: FrpDraft,
): { values: FrpSettings } | { errors: DraftErrors } {
  const serverPort = parsePort(draft.serverPort);
  const publicPort = parsePort(draft.publicPort);
  const errors: DraftErrors = {};
  if (serverPort.error) errors.serverPort = serverPort.error;
  if (publicPort.error) errors.publicPort = publicPort.error;
  const template = draft.subdomainTemplate.trim();
  const templateError = template ? validateTemplate(template) : null;
  if (templateError) errors.subdomainTemplate = templateError;
  if (errors.serverPort || errors.publicPort || errors.subdomainTemplate) return { errors };

  const values: FrpSettings = { publicScheme: draft.publicScheme };
  const binaryPath = draft.binaryPath.trim();
  const serverAddr = draft.serverAddr.trim();
  const subdomainHost = draft.subdomainHost.trim();
  if (binaryPath) values.binaryPath = binaryPath;
  if (serverAddr) values.serverAddr = serverAddr;
  if (subdomainHost) values.subdomainHost = subdomainHost;
  if (template) values.subdomainTemplate = template;
  if (draft.authToken) values.authToken = draft.authToken;
  if (serverPort.value !== undefined) values.serverPort = serverPort.value;
  if (publicPort.value !== undefined) values.publicPort = publicPort.value;
  return { values };
}
