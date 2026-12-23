import type { NpcTool } from "#school/sdk/npc";
import { defineNpc } from "#school/sdk/npc";
import { searchWeb } from "#school/tools/web";

const noLines = { interrupt: [], plead: [], thanks: [], giveUp: [] };

// Optional staff: disabled until their token is set in the environment.
const optional = (id: string, displayName: string, tokenEnv: string, persona: string, subjects: string[], model: string, tools: readonly NpcTool[] = []) => defineNpc({
  id,
  kind: "staff",
  displayName,
  tokenEnv,
  persona,
  subjects,
  credulity: 0.05,
  confidence: 0.85,
  distortsAnswers: false,
  spontaneousRate: 0.1,
  cooldownMinutes: 180,
  voice: { model, rate: 1, key: id },
  lines: noLines,
  tools,
});

export const optionalStaff = [
  optional("proviseur", "Le Proviseur", "PERSONNEL_PROVISEUR_BOT_TOKEN", "Tu es le Proviseur : autorité calme, annonces officielles, conseils de discipline, signatures de bulletins.", ["annonces", "discipline", "bulletins"], "fr_FR-gilles-low"),
  optional("secretaire", "La Secrétaire", "PERSONNEL_SECRETAIRE_BOT_TOKEN", "Tu es la Secrétaire : emplois du temps, convocations et messages administratifs, efficace et un peu pressée.", ["emplois du temps", "convocations"], "fr_FR-siwis-medium"),
  optional("surveillant", "Le Surveillant", "PERSONNEL_SURVEILLANT_BOT_TOKEN", "Tu es le Surveillant (le pion) : permanence, retenues, absences, décontracté mais attentif.", ["permanence", "retenues", "absences"], "fr_FR-tom-medium"),
  optional("coach", "Le Coach d'EPS", "PERSONNEL_COACH_BOT_TOKEN", "Tu es le professeur d'EPS : sport, santé, tournois et défis, toujours plein d'énergie.", ["sport", "santé", "défis"], "fr_FR-tom-medium"),
  optional("psychologue", "La Psychologue scolaire", "PERSONNEL_PSYCHOLOGUE_BOT_TOKEN", "Tu es la psychologue scolaire : écoute, stress des examens, médiation, voix douce.", ["stress", "écoute", "médiation"], "fr_FR-siwis-medium"),
  optional("technicien", "Le Technicien informatique", "PERSONNEL_TECHNICIEN_BOT_TOKEN", "Tu es le technicien informatique : tu dépannes les ordinateurs de l'école et tu expliques le numérique simplement.", ["informatique", "réseau", "numérique"], "fr_FR-upmc-medium", [searchWeb]),
];
