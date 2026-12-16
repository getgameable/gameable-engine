# Write a character's story

## Goal

A talking character's persona for Convorcher: who they are, how they speak, their voice, what they know and hide, and
the objectives the service judges as the conversation goes (evidence the game reads, never verdicts). The dev server
uploads it when it starts and again whenever the file is saved. Needs
[Set up talking characters](./set-up-talking-characters.md).

## Files you will edit

- `src/guard.story.yaml`

## Steps

1. **The story file.** `src/guard.story.yaml` (`src/<id>.story.yaml`), one file per character, in Convorcher's story format
   ([Talking characters](../concepts/talking-characters.md#the-story-file)):

   ```yaml
   spec_version: '1.0'
   story:
     id: north-gate-guard # unique in your account
     title: 'The north gate guard'
     version: '1.0'
     start_phase: questioning
     character:
       name: north-gate-guard
       gender: male # female or male: the face that moves with the voice (the `myra` or `isaac` lip-sync model)
       voice_id: onwK4e9ZLuTAKqWW03F9
       personality: |
         You are Brannoc, the night guard at the north gate: gruff, tired, not unkind.
         One or two short sentences per turn. Ask who the player is and why they want out.
         Never say whether they may pass: the game decides that.
     global_facts:
       public: ['The gate is shut at night by order of the council.']
       private: ['A courier with a sealed letter may pass at any hour.']
   phases:
     questioning:
       description: 'Find out who the player is and why they want to pass.'
       tone: 'wary, curt'
       max_turns: 0 # never let the service end the talk: the game counts attempts
       objectives:
         - id: gave-reason
           description: 'The player has given a reason to pass.'
           completion:
             {
               type: player_state,
               condition: 'The player has said why they need to pass the gate.',
             }
           urgency: normal
   ```

   Convorcher requires `story.character.voice_id`. Use `onwK4e9ZLuTAKqWW03F9` as a default or copy your character's
   voice ID from **Voice** in the studio (the studio's MCP `gameable_state` shows it as `voice.voiceId`).

   Every phase needs at least one objective. For an open chat with no game goal, give the phase an automatic objective.

   ```yaml
   objectives:
     - id: chat
       description: 'Have a casual conversation with the player.'
       completion: { type: automatic }
       urgency: normal
   ```

2. **That is all.** The file's name is the character's id (`guard`): the dev server finds `src/<id>.story.yaml` by
   itself, uploads it, and uploads it again every time you save. The talk box shows the id with a capital; give it a
   proper name with `names: { guard: 'Brannoc' }` in `talkingCharacters` (`src/main.ts`).

## Verify

- The dev server logs `gameable: talk: guard is ready (story north-gate-guard, character north-gate-guard)`.
- A mistake in the file logs `guard's story (…) was not taken:` with the service's reason; fix it and save.
- When conversation services are configured, publishing a site game fails with the service's reason if it refuses a
  story. Fix the story and publish again.

## See also

- [Talking characters](../concepts/talking-characters.md#the-story-file) — the story file's fields
- [Talk to a character](./talk-to-a-character.md) — the next step: the character in the game
- [Let the game decide a conversation](./let-the-game-decide-a-conversation.md) — objectives the game decides on
