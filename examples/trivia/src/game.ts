import { defineGame, prefab, type GameContext, type UiNode } from 'gameable';
import { questions } from './questions';

const quizmaster = prefab({ asset: 'cube-mint', name: 'Quizmaster' });
const eye = { x: 0, y: 2, z: 8 };
const origin = { x: 0, y: 0, z: 0 };
const rotation = { x: 0, y: 0, z: 0, w: 1 };
const answerIds = ['answer-0', 'answer-1', 'answer-2', 'answer-3'] as const;
let phase: 'start' | 'question' | 'feedback' | 'results' = 'start';
let question = 0;
let score = 0;
let selected = -1;
let remaining = 10;
let feedback = 0;
let timerStep = 100;
let master = 0;
let saved = false;
let name = '';
let dirty = true;
let model: readonly UiNode[] = [];

/** Rebuild retained UI only after a state or displayed timer change. */
function rebuild(): void {
  const nodes: UiNode[] = [
    {
      type: 'text',
      id: 'quizmaster',
      text: 'Quizmaster',
      anchor: { entity: master, offset: [0, 3, 0] },
    },
    { type: 'text', id: 'score', text: `Score ${String(score)}`, anchor: 'top-right', size: 'xl' },
  ];
  if (phase === 'start') {
    nodes.push({
      type: 'panel',
      id: 'start',
      title: 'Trivia round',
      modal: true,
      width: 440,
      children: [
        { type: 'text', text: 'Five questions. Ten seconds each. Ready?' },
        { type: 'button', id: 'play', text: 'Play', variant: 'primary' },
      ],
    });
  } else if (phase === 'results') {
    nodes.push({
      type: 'panel',
      id: 'results',
      title: 'Round complete',
      width: 440,
      children: [
        { type: 'text', text: `${String(score)} / 5 correct`, size: 'xl' },
        { type: 'input', id: 'name', placeholder: 'Your name', maxLength: 40 },
        { type: 'button', id: 'save', text: 'Save', variant: 'primary' },
        { type: 'text', id: 'thanks', text: saved ? `Thanks, ${name}!` : '', tone: 'accent' },
      ],
    });
  } else {
    const current = questions[question];
    const drag = question === 2;
    const answers: UiNode[] = [];
    for (let i = 0; i < answerIds.length; i += 1) {
      const correct = phase === 'feedback' && i === current.correct;
      const wrong = phase === 'feedback' && i === selected && !correct;
      answers.push(
        drag
          ? {
              type: 'card',
              id: answerIds[i],
              title: current.answers[i],
              draggable: phase === 'question',
              selected: i === selected,
              disabled: phase === 'feedback',
              tone: correct ? 'accent' : wrong ? 'danger' : 'default',
            }
          : {
              type: 'button',
              id: answerIds[i],
              text: current.answers[i],
              selected: i === selected,
              disabled: phase === 'feedback',
              variant: correct ? 'primary' : wrong ? 'danger' : 'secondary',
            },
      );
    }
    const children: UiNode[] = [
      { type: 'text', text: `Question ${String(question + 1)} / 5`, tone: 'muted' },
      { type: 'text', id: 'question', text: current.text, size: 'xl' },
      { type: 'grid', columns: 2, children: answers },
    ];
    if (drag)
      children.push({
        type: 'card',
        id: 'answer-slot',
        dropTarget: true,
        title: 'Drop answer here',
      });
    children.push({
      type: 'bar',
      id: 'timer',
      value: timerStep,
      max: 100,
      width: 440,
      label: 'Time remaining',
    });
    if (phase === 'feedback')
      children.push({
        type: 'text',
        text: selected === current.correct ? 'Correct!' : 'Try the next one.',
        tone: selected === current.correct ? 'accent' : 'danger',
      });
    nodes.push({ type: 'panel', id: 'round', anchor: 'center', width: 500, children });
  }
  model = nodes;
  dirty = false;
}

/** Lock an answer until the next question. */
function answer(index: number): void {
  selected = index;
  if (index === questions[question].correct) score += 1;
  phase = 'feedback';
  feedback = 1;
  dirty = true;
}

/** The fixed-step round; unchanged frames reuse the cached model. */
function update(ctx: GameContext): void {
  if (phase === 'start') {
    if (ctx.ui.clicked('play')) {
      phase = 'question';
      dirty = true;
    }
  } else if (phase === 'question') {
    for (let i = 0; i < answerIds.length; i += 1) {
      const picked =
        question === 2
          ? ctx.ui.dropped(answerIds[i])?.target === 'answer-slot'
          : ctx.ui.clicked(answerIds[i]);
      if (picked) {
        answer(i);
        break;
      }
    }
    if (phase === 'question') {
      remaining = Math.max(0, remaining - ctx.dt);
      const next = Math.ceil(remaining * 10);
      if (timerStep !== next) {
        timerStep = next;
        dirty = true;
      }
      if (remaining === 0) answer(-1);
    }
  } else if (phase === 'feedback') {
    feedback -= ctx.dt;
    if (feedback <= 0) {
      question += 1;
      phase = question === questions.length ? 'results' : 'question';
      remaining = 10;
      timerStep = 100;
      selected = -1;
      dirty = true;
    }
  } else if (ctx.ui.clicked('save') || ctx.ui.submitted('name')) {
    name = ctx.ui.value('name') ?? '';
    saved = true;
    dirty = true;
  }
  if (dirty) rebuild();
  ctx.ui.set(model);
}

export default defineGame({
  init(ctx) {
    phase = 'start';
    question = 0;
    score = 0;
    selected = -1;
    remaining = 10;
    feedback = 0;
    timerStep = 100;
    saved = false;
    name = '';
    dirty = true;
    model = [];
    master = ctx.spawn(quizmaster, origin);
    ctx.camera.set(eye, rotation);
    ctx.camera.lookAt(origin);
  },
  systems: [update],
});
