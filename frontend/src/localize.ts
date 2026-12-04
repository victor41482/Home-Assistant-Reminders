// Tiny i18n layer. UI defaults to Danish; add languages by adding a dictionary.
import da from "./translations/da.json";
import en from "./translations/en.json";

type Dictionary = Record<string, string>;

const languages: Record<string, Dictionary> = { da, en };
const FALLBACK = "da";

export type Translate = (key: string, params?: Record<string, string | number>) => string;

export function localize(
  language: string | undefined,
  key: string,
  params: Record<string, string | number> = {},
): string {
  const lang = (language ?? FALLBACK).split("-")[0];
  const template =
    languages[lang]?.[key] ?? languages[FALLBACK][key] ?? languages.en[key] ?? key;
  return template.replace(/\{(\w+)\}/g, (_, name: string) =>
    name in params ? String(params[name]) : `{${name}}`,
  );
}

/** Return a translate function bound to a language. */
export function translator(language: string | undefined): Translate {
  return (key, params) => localize(language, key, params);
}

/** True if the UI has a dictionary for this language (else Danish is used). */
export function uiLanguage(language: string | undefined): string {
  const lang = (language ?? FALLBACK).split("-")[0];
  return lang in languages ? lang : FALLBACK;
}
