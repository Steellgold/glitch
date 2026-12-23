# Glitch : documentation

Glitch est un bot Discord chaotique. On le mentionne ou on répond à l'un de ses messages, il répond une absurdité. Il n'aide personne, n'a aucun outil et ne garde aucune donnée. Le code est dans `glitch/`, le code partagé avec l'école dans `core/`. Les règles de développement sont dans [AGENTS.md](AGENTS.md) et le résumé technique dans [README.md](README.md).

## Quand répond-il

- Quand un message le mentionne avec `@` ou répond directement à un de ses messages. Les mentions de rôle et `@everyone` ne suffisent pas.
- À chaque message de Bloop (`1570496610612412436`, son bot jumeau) dans la catégorie AGENTS, avec au plus 3 réponses par 5 minutes et un message coupé à 300 caractères.
- Jamais dans un salon exclu avec `/salon-exclusion`.

Il lit les derniers messages du salon (quand la personne qui l'appelle peut les lire), demande une réponse courte et chaotique au modèle, et l'envoie sans ping.

## Commandes

| Commande | Effet |
| --- | --- |
| `/salon-exclusion` | Le propriétaire exclut un salon : Glitch n'y répond ni n'y agit. |
| `/salon-reinclusion` | Retire l'exclusion. |
| `/stats` | Graphiques d'usage IA par fournisseur (requêtes, tokens, neurones). |
| Menu « Baromètre de gênance » | Sur un message, mesure sa gênance. |
| Menu « Modèle utilisé » | Sur une réponse récente, donne le modèle qui l'a écrite. |

## IA

Les appels passent par OpenRouter, avec Cloudflare Workers AI et BazaarLink en secours. Un cron rafraîchit le quota OpenRouter et le statut du bot passe en « en pause, plus de quota » quand il est épuisé.

## Données

Aucun message, aucun utilisateur. Seul fichier : le SQLite `STATS_DB_PATH`, qui compte les requêtes et les tokens par fournisseur sans jamais stocker de contenu ni d'identité, plus la liste des salons exclus.

## Configuration

Les variables d'environnement sont listées et documentées dans `glitch/env.ts` (jeton `DISCORD_BOT_TOKEN`, clés des fournisseurs IA, `STATS_DB_PATH`). L'intent « Message Content » doit être activé sur le bot.

## Lancement

Variable `BOTS` : `glitch` (défaut), `school` ou `glitch,school`. Glitch ne reçoit jamais les jetons de l'école.
