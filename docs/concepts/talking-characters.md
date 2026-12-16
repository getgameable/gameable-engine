# Talking characters

A talking character is an NPC the player talks to in their own words, typed or spoken, and who answers in their own
voice, with a face that moves as they speak. It is an AI character with a persona: what they are like, what they know,
what they hide, what they want from the conversation. Gameable runs it on **Convorcher**, the hosted conversation
service at `talk.gameable.com`, which writes the replies, speaks them and judges how the conversation is going.

For scripted lines with fixed choices, use the third-person template's dialogue system (recipe
[Add NPC dialogue](../recipes/add-npc-dialogue.md)). It is simpler and never surprises you.

## The pieces

| Piece          | Where                                                               | What it does                                                                                         |
| -------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| The story file | `src/<id>.story.yaml` in the game                                   | The character: personality, voice, knowledge, phases and objectives                                  |
| The relay      | `gameable({ talk: true })` in `vite.config.ts`                      | Holds the API key on the server, uploads the story files, relays the conversation and the microphone |
| The page       | `talkingCharacters()` from `gameable/conversation` in `src/main.ts` | Voice, face, subtitles, a talk box, events for the game                                              |
| The game       | `conversation.command` and `conversation-event`s in `src/game.ts`   | Starts and ends the conversation, asks, and decides every outcome                                    |

The API key is the one from your Gameable account (Account → Developers), in `.env.local` as `GAMEABLE_API_KEY`. It
stays on the dev server; the page never sees it.

## The story file

Convorcher's story YAML. One file per character.

```yaml
spec_version: '1.0'
story:
  id: gate-guard # what the relay names the story; unique in your account
  title: 'The gate guard'
  version: '1.0'
  start_phase: questioning
  character:
    name: gate-guard # the character's slug: its voice and face are looked up by it
    voice_id: onwK4e9ZLuTAKqWW03F9
    personality: |
      You are Brannoc, the night guard at the city's north gate. Gruff, tired, not unkind.
      Speak one or two short sentences per turn. Never decide whether the player may pass:
      ask questions, react, and say what you think. The game decides.
  global_facts:
    public: ['The gate is closed at night by order of the council.']
    private: ['A courier with a sealed letter may pass at any hour.']
phases:
  questioning:
    description: 'The player wants to pass. Find out who they are and why.'
    tone: 'wary, curt'
    max_turns: 0 # 0: no limit. The game counts attempts, never the service.
    objectives:
      - id: claims-courier
        description: 'The player says they carry an urgent sealed letter.'
        completion:
          {
            type: player_state,
            condition: 'The player has said plainly that they carry a sealed letter for someone in the city.',
          }
        urgency: normal
        tactics: ['Ask who the letter is for.']
      - id: story-contradicted
        description: 'The player contradicts what they said earlier.'
        completion:
          {
            type: player_state,
            condition: 'The player has said something that contradicts an earlier answer.',
          }
        urgency: normal
```

Convorcher requires `story.character.voice_id`. Use `onwK4e9ZLuTAKqWW03F9` as a default or copy your character’s
voice ID from **Voice** in the studio.

Every phase needs at least one objective. For an open chat with no game goal, give the phase an automatic objective.

```yaml
objectives:
  - id: chat
    description: 'Have a casual conversation with the player.'
    completion: { type: automatic }
    urgency: normal
```

- **Objectives are signals, not verdicts.** A second model (the storyteller) reads each turn and marks objectives
  complete. It is a judgement, one turn behind, and it can be wrong: the game decides what a completed objective means.
- **`max_turns: 0`.** A phase that fails after N turns would let a slow or failed service turn cost the player an
  attempt. The game counts attempts itself.
- `phases.<id>.triggers` (`condition`, `goto`) move the story between phases; `facts` add knowledge per phase.

## Faces

The service animates a face with the voice when it has a lip-sync model for the character. A character without one of
its own gets the `myra` model if its story says `gender: female`, the `isaac` one if `gender: male` (both ARKit-52 weights, which
every studio head plays); with neither, it speaks with a still face, and the dev server's log says so. Another model
for a character: `gameable({ talk: { characters: { elora: { story: 'src/elora.story.yaml', a2f: '…' } } } })`; other
defaults: `talk: { faces: { female: '…', male: '…' } }`.

## What the game hears

The page sends the game `conversation-event`s on the entity the conversation was started on:

| `kind`     | `text`                                                                                                 |
| ---------- | ------------------------------------------------------------------------------------------------------ |
| `input`    | what the player typed or said: the game decides whether to `ask` it                                    |
| `subtitle` | each sentence the character says, as it is spoken                                                      |
| `story`    | the story snapshot after a turn: read it with `conversation.story(text)`                               |
| `status`   | `connecting`, `ready` (a reply finished), `thinking`, `speaking`, `closed`                             |
| `error`    | `retry: …` (ask again; the session is open, and it must not cost the player an attempt) or `closed: …` |

`conversation.story(text)` returns `{ revision, currentPhase, completedObjectives, playerState, transitionCause }`.
Snapshots come after each turn and can lag a turn behind: act on a new `revision`, not on `ready`.

## Publishing

`gameable({ talk })` runs in `vite dev` and `vite preview`. A static build has no server: a published game needs a
relay of its own, `createConversationRelay` from `gameable/conversation/relay`, with the key on that server.
