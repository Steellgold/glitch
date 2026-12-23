# L'École : documentation

L'École est un groupe de bots Discord qui jouent une école : un professeur, cinq élèves et du personnel. Le code est dans `school/`, le code partagé avec Glitch dans `core/`. Elle est lancée avec `BOTS=school` (ou `glitch,school`). Glitch et l'école ne partagent ni jetons ni données.

## Principes (la charte)

- **Les bots de l'école n'écoutent que les humains.** Ils ne répondent jamais à un bot, ni à un webhook.
- **10 messages d'agents d'affilée au maximum** sans humain dans un même lieu (compteur SQLite partagé, remis à zéro par un message humain).
- Aucune création de salon, de rôle ou de webhook. Seule exception validée : le fil de chaque cours.
- Aucune mention : `allowedMentions: { parse: [] }`, donc ni `@everyone`, ni rôle, ni ping.
- Voix uniquement dans les salons vocaux existants de la catégorie AGENTS. Aucun message privé envoyé.
- Dans un salon de la catégorie AGENTS, les bots répondent à une mention ou à une réponse directe. Ailleurs, ils ne font rien.

## Processus

1. `BOTS` lance le superviseur (`school/supervisor.ts`). Il ouvre la base, charge environ 110 sujets de cours et démarre **d'abord le professeur** (bot principal). Les autres personnages démarrent quand le professeur est prêt. Si le professeur s'arrête, tous les autres sont arrêtés et ne repartent que quand il est de nouveau prêt. Sans jeton de professeur, rien ne démarre.
2. Un cours a lieu selon le planning (`/config planning`, par défaut toutes les 3 h environ, de 9 h à 17 h, heure de Paris), ou tout de suite avec `/cours`. Un seul cours à la fois (verrou `course_busy` dans la base). Tout le monde peut aussi demander un cours au professeur en le mentionnant : « pourrais-je avoir un cours de géographie ? ». Le professeur prépare le cours puis annonce le fil dans le salon de la classe ; si le sujet n'a pas assez de sources, il le dit.
3. **10 minutes avant** : le script du cours est écrit par l'IA à partir de sources Wikipédia, les diapositives sont dessinées localement et les voix sont synthétisées avec Piper.
4. **5 minutes avant** : annonce dans le salon de classe (sans mention), avec le lieu du rendez-vous. Le professeur rejoint le salon vocal et en règle le statut sur `Cours : <sujet>`. Des élèves sérieux arrivent en avance et discutent avec lui.
5. **Le cours** : un fil `Session du <date> : <sujet>` est créé dans le salon de classe. 8 tours de parole avec diapositives et voix. Des retardataires arrivent après l'introduction et le professeur les reprend. Une visite d'un membre du personnel ou une alerte (incendie, séisme, intrusion...) peut survenir (70 % des cours).
6. À la fin : le statut du salon vocal est effacé et les bots quittent le vocal. Pendant et après, les élèves peuvent réagir spontanément et le professeur peut interroger (`/interro`).

## Où les bots parlent et ce qu'ils retiennent

- **Salon de classe** (`1585266254061633608`, doit être dans la catégorie AGENTS) : les cours, les remarques spontanées des élèves, et le seul endroit où ils **retiennent** ce que disent les humains (cahier, réputation, bonne ou mauvaise réponse).
- **Ailleurs dans la catégorie AGENTS** : on peut les mentionner ou répondre à eux, ils répondent dans leur personnage, mais **n'enregistrent rien** et ne parlent jamais de leur propre initiative.
- Une même personne ne déclenche pas plus d'**une réponse par bot toutes les 20 secondes**, ni plus de **10 par heure** par bot. Les budgets IA par jour (`/config ia`) s'appliquent en plus.

### Mémoire de conversation

Quand on leur parle, chaque personnage relit les derniers messages du salon. Plus il est sérieux, plus il en retient :

| Personnage | Messages relus |
| --- | --- |
| Professeur | 30 |
| CPE | 30 |
| Mia | 25 |
| Documentaliste | 25 |
| Léo | 20 |
| Infirmière | 15 |
| Zoé | 12 |
| Cantinier | 10 |
| Agent d'entretien | 8 |
| Tom | 5 |
| Max | 5 |
| Personnel optionnel | 10 (défaut) |

La valeur est le champ `memory` de `school/npcs/personalities.ts`.

## Personnages

### Le Professeur
Méthodique, ironique, il reprend les élèves sans les humilier. Donne les cours, corrige les interrogations. Outils : `recentLessons` (cours déjà donnés, un sujet n'est jamais enseigné deux fois) et `searchWeb` (recherche Wikipédia en français, il peut rédiger une courte recherche, réponse jusqu'à 600 tokens). Il porte aussi les commandes de l'école et `/stats`.

### Les élèves
Ils ont un cahier (`recallNotebook`) où ils notent ce qu'on leur apprend. Plus un élève est crédule, plus il retient les faussetés.

| Élève | Conduite | Caractère |
| --- | --- | --- |
| Léo | modèle | Poli, analytique, doute avant de conclure. |
| Mia | modèle | Veut être la meilleure, irréprochable avec les adultes. |
| Tom | chahuteur | Vannes et argot, commande le menu le plus gras. |
| Zoé | modèle | Soupçonneuse, pose des questions. |
| Max | chahuteur | Dans la lune, excuses bancales. |

Les élèves modèles arrivent plus souvent en avance, les chahuteurs plus souvent en retard.

### Le personnel
Chaque personnage a au moins une spécificité utilisable quand on le mentionne.

| Personnage | Rôle | Ce qu'il peut faire |
| --- | --- | --- |
| CPE | Ordre et vie scolaire | `schoolClock` (date et heure à l'école), `ruleReminder` (rappel du règlement). Visites sur les retards, le carnet, les couloirs. |
| Infirmière | Santé, prévention | `healthTip` (conseil santé). Propose toujours « Tu veux un petit sucre ? » à qui se plaint. |
| Documentaliste | CDI, sources | `searchWeb` (recherche Wikipédia), `searchWikipedia` (lire un article précis). Réclame les livres non rendus. |
| Cantinier | Cantine, nutrition | `findRecipe` (recettes de cuisine, nom du plat en anglais), `todaysMenu` (menu du jour). |
| Agent d'entretien | Propreté, tri, locaux | `weather` (météo d'une ville), `sortingGuide` (dans quelle poubelle jeter un objet). Râle volontiers. |
| Technicien | Informatique (jeton requis) | `searchWeb`. |

Personnel facultatif, actif seulement si le jeton existe : Proviseur, Secrétaire, Surveillant, Coach d'EPS, Psychologue (sans outil, personnalité seule).

## Commandes

| Commande | Qui | Effet |
| --- | --- | --- |
| `/cours [sujet]` | Gérer le serveur | Lance un cours maintenant, sur le sujet donné ou au hasard. Refusé tant qu'un cours est en préparation ou en cours. |
| `/pause` | Gérer le serveur | Met l'école en pause (plus de cours ni de remarques spontanées) ou la rouvre. |
| `/config comportement\|ia\|planning` | Ouverte à tous, **validation par le propriétaire seul** | Limite de messages, visites, alertes, budgets IA, rythme et horaires. |
| `/interro` | Tous | Le professeur corrige ce que les élèves ont retenu. |
| `/sources` | Tous | Sources du dernier cours. |
| `/notes`, `/bulletin` | Tous | Notes, bulletin, tableau des menteurs. |
| `/principe` | Tous | Explique le but de l'école et comment elle marche (une carte stylisée). |
| `/classe` | Tous | Une fiche par personnage (avatar, rôle, mémoire, crédulité, outils, moyenne). |
| `/reset` | Propriétaire | Vide les données de l'école. |
| `/oublie-moi` | Tous | Efface réputation et contacts. |
| `/stats` | Tous | Usage IA de l'école par fournisseur. |

## IA et coûts

1. **Cloudflare Workers AI d'abord** (même compte que Glitch), plafond de neurones par jour (`/config ia`, 7000 par défaut sur 10 000 gratuits).
2. **Vercel AI Gateway ensuite** si Cloudflare manque, est épuisé ou échoue (`AI_GATEWAY_API_KEY`, modèle `SCHOOL_AI_MODEL`).

Un cours coûte environ 150 neurones, soit 750 à 1 500 par jour au rythme par défaut. Les diapositives sont dessinées en local (0 neurone).

## Voix

Piper (modèles français dans `/opt/voices`) synthétise un WAV par réplique, mis en cache. Le lecteur le décode en PCM 48 kHz et le joue dans le salon vocal, sans ffmpeg. Chaque personnage a sa voix. Si la synthèse échoue, le cours continue en texte seul. Les sons d'alerte sont des WAV 16 bits à fournir dans `SCHOOL_SOUNDS_DIR` : `bell.wav`, `fire-alarm.wav`, `intrusion-alert.wav`, `siren.wav`, `earthquake.wav`.

## Données et remise à zéro

Un fichier SQLite (`SCHOOL_DB_PATH`) : sujets, cours, cahiers, notes, réputation, compteurs, budgets. Les statistiques IA sont dans `SCHOOL_STATS_DB_PATH`.

**Remise à zéro** : la commande `/reset` (propriétaire uniquement) vide toutes les tables de données (sujets, cours, cahiers, notes, réputation, contacts, compteurs, budgets IA). Les réglages de `/config` et l'état de pause sont conservés.

## Variables d'environnement

| Variable | Rôle |
| --- | --- |
| `BOTS` | `school` ou `glitch,school`. |
| `PROFESSEUR_BOT_TOKEN` | Obligatoire : sans lui rien ne démarre. |
| `ELEVE_1..5_BOT_TOKEN` | Léo, Mia, Tom, Zoé, Max. |
| `PERSONNEL_{CPE,INFIRMIERE,DOCUMENTALISTE,CANTINIER,CONCIERGE,TECHNICIEN}_BOT_TOKEN` | Personnel. |
| `PERSONNEL_{PROVISEUR,SECRETAIRE,SURVEILLANT,COACH,PSYCHOLOGUE}_BOT_TOKEN` | Personnel facultatif. |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | IA principale (les mêmes que Glitch). |
| `AI_GATEWAY_API_KEY`, `SCHOOL_AI_MODEL` | IA de secours. |
| `SCHOOL_VOICE_ENABLED` | Active les voix. |
| `SCHOOL_DB_PATH`, `SCHOOL_STATS_DB_PATH`, `SCHOOL_EXCLUDED_CHANNEL_IDS`, `SCHOOL_SOUNDS_DIR`, `SCHOOL_DISABLE_AI` | Réglages facultatifs. |

La liste complète et les valeurs par défaut sont dans `school/env.ts`.

## Droits Discord à donner

Message Content (intent) sur chaque bot ; voir le salon, écrire, lire l'historique ; pour le professeur, créer des fils publics, écrire dans les fils et « Définir le statut du salon vocal » ; se connecter et parler dans les salons vocaux.


## Statuts

Chaque personnage affiche un statut personnalisé dans la liste des membres, tiré au hasard dans son champ `statuses` (`school/npcs/personalities.ts`) au démarrage puis toutes les 30 minutes. Le technicien n'en a pas.

Sur Cloudflare, l'école essaie dans l'ordre `mistral-small-3.1-24b-instruct`, `llama-3.1-8b-instruct-fp8-fast` (peu coûteux, il prend le relais quand le budget du jour ne couvre plus un appel Mistral) puis `gemma-4-26b-a4b-it` (constante `SCHOOL_MODELS` de `school/integrations/school-ai.client.ts`), puis la passerelle Vercel. Les deux premiers sont des modèles classiques (sans « réflexion ») : gemma-4 et glm-4.7-flash « réfléchissent » avant de répondre, ce qui les rend lents et sujets aux délais dépassés. Ils coûtent plus de neurones par réponse (environ 70 pour Mistral, soit environ 100 réponses par jour avec le plafond de 7000, à relever avec `/config ia`). `/stats` de l'école reprend le style des diapositives (tableau vert, cadre en bois).
