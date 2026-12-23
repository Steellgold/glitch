export type OutputLanguage = "fr" | "en";

export const DEFAULT_OUTPUT_LANGUAGE: OutputLanguage = "fr";

export const languageName = (language: OutputLanguage) => (language === "fr" ? "French" : "English");

/** Instruction appended to every prompt so the model answers in the audience's language, not in the code's language */
export const respondIn = (language: OutputLanguage = DEFAULT_OUTPUT_LANGUAGE) => `Write every reply in ${languageName(language)}.`;
