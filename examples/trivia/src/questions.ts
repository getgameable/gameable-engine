/** Five fixed questions; the third uses pointer drag and drop. */
export const questions = [
  {
    text: 'Which planet is known as the Red Planet?',
    answers: ['Mars', 'Venus', 'Earth', 'Jupiter'],
    correct: 0,
  },
  {
    text: 'How many sides does a triangle have?',
    answers: ['Four', 'Three', 'Five', 'Six'],
    correct: 1,
  },
  {
    text: 'Drag the largest ocean into the answer slot.',
    answers: ['Atlantic', 'Indian', 'Pacific', 'Arctic'],
    correct: 2,
  },
  {
    text: 'Which animal is a mammal?',
    answers: ['Shark', 'Trout', 'Octopus', 'Dolphin'],
    correct: 3,
  },
  { text: 'What is 6 × 7?', answers: ['36', '42', '48', '56'], correct: 1 },
] as const;
