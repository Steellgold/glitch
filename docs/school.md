# School

Group of Discord bots playing a school. Start with `BOTS=school` or `BOTS=glitch,school`. Separate tokens and data from Glitch.

## Rules

- Bots answer humans only, never bots or webhooks.
- Max 10 consecutive agent messages without a human in the same place; shared SQLite counter reset by a human message.
- No channel, role or webhook creation; only course threads are allowed.
- No mentions in sent messages (`allowedMentions: { parse: [] }`).
- Voice only in existing voice channels of the audio category (`AUTHORIZED_VOICE_CATEGORIES`): drawn at random where everyone fits, or chosen with `/cours salon`. No DMs.
- In the AGENTS category, answer mentions and direct replies. Elsewhere, do nothing.
- Remember what humans say only in the class channel.

## Process

1. Supervisor `src/bots/school/supervisor.ts` opens the database, loads about 110 topics and starts the teacher first.
2. Other NPCs start once the teacher is ready. If the teacher stops, all school bots stop.
3. No teacher token: nothing starts.
4. Course schedule: `/config planning`, default about every 3 hours from 9:00 to 17:00 Paris time. `/cours` starts one as a scheduled one: preparation, then the class starts five minutes later. One course at a time.
5. T-10 min: script written from Exa web sources, slides drawn locally, voices synthesized with Piper.
6. T-5 min: class channel announcement, teacher joins the course voice channel and sets status `Cours : <sujet>`. Some students arrive early.
7. Course: thread `Session du <date> : <sujet>`, 8 turns with slides and voice. Late students, staff visits or alerts can occur in 70% of courses. A visitor joins the room for the scene (entrance, student answer, spoken closing), then leaves.
8. End: voice status cleared, bots leave voice. `/interro` quizzes students.

## Speech and memory

- Class channel (`1585266254061633608`): courses, spontaneous student remarks, notebook and reputation updates.
- Other AGENTS channels: answers in character, stores nothing, never speaks spontaneously.
- Rate limit per person and bot: 1 answer per 20 seconds, max 10 per hour. Daily AI budgets apply too.

| Character | Messages reread |
| --- | --- |
| Teacher | 30 |
| CPE | 30 |
| Mia, Librarian | 25 |
| Léo | 20 |
| Nurse | 15 |
| Zoé | 12 |
| Cook | 10 |
| Caretaker | 8 |
| Tom, Max | 5 |
| Optional staff | 10 |

Value: `memory` in each NPC file under `src/bots/school/npcs/`.

## Characters

One file per NPC. Personas and prompts are English; prepared lines and statuses are French. AI output is French by default.

### Teacher

Methodical, ironic, strict but kind. Gives courses and grades notebooks. Tools: `recentLessons`, `searchWeb` (max 3 searches per answer). Handles school commands and `/stats`.

### Students

Notebook tool: `recallNotebook`. More credulous students retain more falsehoods.

| Student | Conduct | Character |
| --- | --- | --- |
| Léo | model | Polite, analytical, doubts before concluding |
| Mia | model | Competitive, impeccable with adults |
| Tom | rowdy | Jokes, slang, greasy food |
| Zoé | model | Suspicious, asks questions |
| Max | rowdy | Dreamy, lame excuses |

Model students arrive early more often; rowdy students arrive late more often.

### Staff

| Character | Tools / role |
| --- | --- |
| CPE | `schoolClock`, `ruleReminder`; lateness and discipline visits |
| Nurse | `healthTip`; offers “Tu veux un petit sucre ?” |
| Librarian | `searchWeb`; unreturned books |
| Cook | `findRecipe`, `todaysMenu` |
| Caretaker | `weather`, `sortingGuide` |
| Technician | `searchWeb` |
| Optional: Principal, Secretary, Prefect, PE Coach, Psychologist | Personality only; active when token is set |

## Commands

| Command | Access | Effect |
| --- | --- | --- |
| `/cours [sujet] [salon]` | Manage Server | Start a course now: named or random subject, random audio-category channel or a chosen voice channel |
| `/pause` | Manage Server | Pause or reopen school |
| `/config comportement\|ia\|planning` | Everyone, owner confirms | Limits, visits, alerts, AI budgets, schedule, time zone |
| `/interro` | Everyone | Grade notebooks |
| `/sources` | Everyone | Sources of last course |
| `/notes`, `/bulletin` | Everyone | Grades, report, liars board |
| `/principe` | Everyone | Styled explanation card |
| `/classe` | Everyone | Character cards |
| `/reset` | Owner | Clear school data |
| `/oublie-moi` | Everyone | Delete caller reputation and contacts |
| `/stats` | Everyone | School AI usage |

Discord command names and responses stay in French.

## AI

- Cloudflare Workers AI first, daily cap `/config ia` (7000 default): `llama-3.1-8b-instruct-fp8-fast`, then `glm-4.7-flash`.
- Vercel AI Gateway fallback: `SCHOOL_GATEWAY_API_KEY`, model `SCHOOL_AI_MODEL` (default `deepseek/deepseek-v4.1-flash-1214`).
- NPC replies and short JSON calls use `reasoning: "none"` so the model answers without exposing its reasoning.
- Course script: reasoning enabled, structured JSON through the gateway, max 16000 output tokens, timeout 180 seconds. Other calls: 60 seconds.
- Normal call budget: 4 tool steps max; 600 output tokens default, 400 for replies, 1200 for teacher replies.
- Prompts and tool descriptions are English. Output language is controlled by `outputLanguage` and `respondIn()`; French by default.
- About 150 neurons per course, 750–1500 per day at default pace. Slides are local.

## Voice

- Piper models in `/opt/voices` in the Docker image; WAV clips cached.
- Player decodes to 48 kHz PCM; no ffmpeg.
- Synthesis failure falls back to text only.
- Alert WAV files in `SCHOOL_SOUNDS_DIR`: `bell.wav`, `fire-alarm.wav`, `intrusion-alert.wav`, `siren.wav`, `earthquake.wav`.

## Data

- `SCHOOL_DB_PATH`: topics, courses, notebooks, grades, reputation, contacts, counters, AI budgets.
- `SCHOOL_STATS_DB_PATH`: AI usage statistics.
- `/reset` clears data tables; `/config` settings and pause flag are kept.
- Startup migrates old French NPC IDs to English IDs, preserving data. See [development.md](development.md).

## Discord setup

- Message Content intent on every bot.
- Permissions: view channel, send messages, read history.
- Teacher also: create public threads, send messages in threads, set voice channel status.
- Voice: connect and speak.

## Statuses

Each NPC with a `statuses` list shows a random custom status at startup and every 30 minutes. Teacher, optional staff and technician have none.
