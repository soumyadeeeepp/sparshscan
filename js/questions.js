// Questionnaire. Based on the WHO cardinal signs of leprosy and common
// symptoms, plus questions that can cause false alarms (confounders).

const YN = ['yes', 'no'];
const YNU = ['yes', 'no', 'unsure'];

export const QUESTIONS = [
  { id: 'patch', options: YNU },
  {
    id: 'patchSensation',
    options: ['normal', 'reduced', 'none', 'untested'],
    optionKey: (o) => `opt_sens_${o}`,
    showIf: (a) => a.patch === 'yes' || a.patch === 'unsure',
  },
  { id: 'numbness', options: YN },
  { id: 'weakness', options: YN },
  { id: 'painlessWounds', options: YN },
  { id: 'nerveThick', options: ['yes', 'no', 'untested'], optionKey: (o) => (o === 'untested' ? 'opt_nerve_untested' : `opt_${o}`) },
  { id: 'nodules', options: YN },
  { id: 'nasal', options: YN },
  { id: 'eyeSymptoms', options: YN },
  { id: 'contact', options: YNU },
  { id: 'eyebrowShaping', options: YN },
  { id: 'priorFacialPalsy', options: YN },
  { id: 'previouslyTreated', options: YN },
];

export function visibleQuestions(answers) {
  return QUESTIONS.filter((q) => !q.showIf || q.showIf(answers));
}

export function optionKey(q, o) {
  return q.optionKey ? q.optionKey(o) : `opt_${o}`;
}

/** Remove answers to questions that are no longer shown (e.g. patch changed to "no"). */
export function cleanAnswers(answers) {
  const visible = new Set(visibleQuestions(answers).map((q) => q.id));
  return Object.fromEntries(Object.entries(answers).filter(([k]) => visible.has(k)));
}
