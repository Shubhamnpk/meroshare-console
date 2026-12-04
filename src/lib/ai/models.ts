// Model catalogue for the advisor. Dependency-free on purpose: the settings
// page and the prefs store read it, and neither should pull in the API client.

export interface AdvisorModel {
  id: string;
  label: string;
  note: string;
}

export const ADVISOR_MODELS: AdvisorModel[] = [
  { id: "gemini-3.6-flash", label: "Gemini 3.6 Flash", note: "Balanced default · free tier friendly" },
  { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", note: "Sharper reasoning · stricter limits" },
  { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite", note: "Fastest · lightest on quota" },
  { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen", note: "Newest · usually paid tier" },
];

export const DEFAULT_ADVISOR_MODEL = ADVISOR_MODELS[0]!.id;

export function modelLabel(id: string): string {
  return ADVISOR_MODELS.find((model) => model.id === id)?.label ?? id;
}
