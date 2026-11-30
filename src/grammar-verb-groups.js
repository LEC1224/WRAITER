// “The tools [I have] have served me well” contains a possessive verb in a
// relative clause followed by the main verb. Both occurrences are significant.
const modifiers = /(?:\s+(?:still|already|currently|now|actually|personally|ever|even|also|really|usually|presently|only|longer|no longer))*$/iu;
const relativeSubject = /\b(?:i|you|we|they|he|she)\s*$/iu;
const nominal = /\b(?:(?:what|whatever|all|everything|anything|something|nothing|ones|those|these|both|people|children)|(?:[\p{L}][\p{L}'’-]*s)|(?:the|a|an|my|your|his|her|our|their|every|any|some|one|that|this)\s+(?:[\p{L}'’-]+\s+){0,3}[\p{L}'’-]+)$/iu;
const boundary = /[.!?,;:—–…\r\n\ufffc"“”]/u;
const reportingVerb = /\b(?:say|says|know|knows|think|thinks|hope|hopes|suspect|suspects|believe|believes|guess|guesses|tell|tells|said|knew|thought|hoped|suspected|believed|guessed|told)$/iu;

function nominalHead(text) {
  return nominal.test(text) && !reportingVerb.test(text) &&
    !/\b(?:and|or|of|in|under|near|on|beside|for|at|to|from|with|above|behind|by)$/iu.test(text);
}

function endsRelativeSubject(text, first) {
  const clause = text.slice(Math.max(0, first - 180), first).split(boundary).at(-1).trimEnd().replace(modifiers, '');
  // Explicit object relatives can also have a name or short noun subject.
  const named = /\b(?:that|which|whom)\s+(?:(?:the|my|our|their)\s+[\p{L}'’-]+|[A-Z][\p{L}'’-]*)$/u.exec(clause);
  if (named && nominalHead(clause.slice(0, named.index).trimEnd())) return true;
  // Also allow an omitted relative pronoun and a noun subject: “the maps
  // [my friends have] have survived”. The last determiner starts that subject.
  const determiner = [...clause.matchAll(/\b(?:the|my|your|our|their|his|her)\s+/giu)].at(-1);
  if (determiner && /^(?:[\p{L}'’-]+\s+){0,2}[\p{L}'’-]+$/u.test(clause.slice(determiner.index + determiner[0].length)) &&
      nominalHead(clause.slice(0, determiner.index).trimEnd().replace(/\s+(?:that|which|whom)$/iu, ''))) return true;
  const subject = relativeSubject.exec(clause);
  if (!subject) return false;
  const head = clause.slice(0, subject.index).trimEnd()
    .replace(/\s+(?:[A-Z][\p{L}'’-]+|he|she|they|you)\s+and$/u, '');
  return nominalHead(head.replace(/\s+(?:that|which|whom)$/iu, ''));
}

export function protectedHaveEdit(text, hint) {
  if (typeof hint.replacement !== 'string' || !/\bhave\b/iu.test(hint.original)) return false;
  const normalize = value => value.trim().replace(/[ \t]+/gu, ' ').toLowerCase();
  const target = normalize(hint.replacement);
  const removesHave = [...hint.original.matchAll(/\bhave\b/giu)].some(m =>
    normalize(hint.original.slice(0, m.index) + hint.original.slice(m.index + 4)) === target);
  if (!removesHave) return false;
  const start = Math.max(0, hint.from - 16), end = Math.min(text.length, hint.to + 16);
  for (const pair of text.slice(start, end).matchAll(/\bhave[ \t]+have\b/giu)) {
    const first = start + pair.index;
    if (first < hint.to && first + pair[0].length > hint.from && endsRelativeSubject(text, first)) return true;
  }
  return false;
}

// Only these unambiguously singular readings can be bare subjects here.
// Determined noun phrases with intervening modifiers are handled by the
// tagged LanguageTool rules and the existing contextual agreement scorer.
const massSubjects = new Set('dread unease anxiety fear grief anger relief panic despair sorrow excitement confusion tension fatigue exhaustion courage hunger thirst shame guilt dismay concern silence darkness sunlight mist frost smoke dust rain snow water traffic information evidence furniture equipment luggage advice'.split(' '));
const personal = new Set('i we they you he she it'.split(' '));
const verbModifier = /^(?:not|never|ever|just|still|yet|already|also|almost|often|sometimes|[a-z]+ly)$/u;
const repeatedAuxiliaries = new Set(['have', 'has', 'am', 'is', 'are', 'was', 'were']);

function explicitSubject(text, token, auxiliary) {
  if (!token) return false;
  if (personal.has(token.word) || massSubjects.has(token.word)) return true;
  const clause = text.slice(Math.max(0, token.from - 120), token.to).split(boundary).at(-1).trim();
  return /^(?:the|my|your|his|her|our|their|these|those|a|an)\s+(?:[\p{L}'’-]+\s+){0,2}[\p{L}'’-]+$/iu.test(clause) ||
    clause === token.text && (/(?:s|children|people)$/iu.test(token.word) || auxiliary === 'has' && /^[A-Z][a-z]+$/u.test(token.text));
}

export function verbGroupHints(text, tokens, participles, infinitives) {
  const hints = [];
  const adjacent = (a, b) => a && b && /^[ \t]+$/u.test(text.slice(a.to, b.from));
  for (let i = 1; i + 1 < tokens.length; i++) {
    const aux = tokens[i], prior = tokens[i - 1];
    if (!repeatedAuxiliaries.has(aux.word) || !adjacent(prior, aux)) continue;
    const to = tokens[i + 1], base = tokens[i + 2];
    if (aux.word === 'have' && ['started', 'began', 'begun', 'continued'].includes(prior.word) &&
        adjacent(aux, to) && to.word === 'to' && adjacent(to, base) && (infinitives.has(base.word) || ['cloud', 'fade', 'wonder', 'worry', 'question', 'understand'].includes(base.word))) {
      let finite = i - 1;
      if (adjacent(tokens[finite - 1], prior) && ['have', 'has', 'had'].includes(tokens[finite - 1].word)) finite--;
      const subject = tokens[finite - 1];
      if (adjacent(subject, tokens[finite]) && (personal.has(subject.word) || massSubjects.has(subject.word)) &&
          !endsRelativeSubject(text, tokens[finite].from)) {
        hints.push({ from: aux.from, to: to.from, original: text.slice(aux.from, to.from), replacement: '', alternatives: [''],
          reason: 'Here “' + prior.text + '” takes the infinitive “to ' + base.text + '”. Remove the intervening “have”.',
          category: 'grammar', rule: 'wraiter:interrupted-infinitive', pattern: 'interrupted-infinitive/' + prior.word,
          evidence: { from: subject.from, to: base.to } });
      }
      continue;
    }
    let right = i + 1;
    while (right < i + 4 && adjacent(tokens[right - 1], tokens[right]) && verbModifier.test(tokens[right].word)) right++;
    const verb = tokens[right];
    if (!adjacent(tokens[right - 1], verb)) continue;
    const regular = /^[a-z]{2,}ed$/u.test(verb.word);
    const perfect = aux.word === 'have' || aux.word === 'has';
    if (!regular && !participles.has(verb.word) && !(perfect ? verb.word === 'to' : /ing$/u.test(verb.word))) continue;

    const subject = tokens[i - 2];
    if (prior.word === aux.word && adjacent(subject, prior) && explicitSubject(text, subject, aux.word)) {
      if (endsRelativeSubject(text, prior.from)) continue;
      const to = aux.to + (text.slice(aux.to).match(/^[ \t]+/u)?.[0].length || 0);
      hints.push({ from: aux.from, to, original: text.slice(aux.from, to), replacement: '', alternatives: [''],
        reason: 'The subject already has this helping verb before the following verb.',
        category: 'grammar', rule: 'wraiter:repeated-auxiliary', pattern: 'repeated-auxiliary/' + aux.word,
        evidence: { from: subject.from, to: verb.to } });
      continue;
    }
    if (aux.word !== 'have' || !massSubjects.has(prior.word) || verb.word === 'to') continue;
    // A preceding noun, preposition, modal, or coordinator can give the verb
    // another subject (“fear and dread have grown”, “signs of dread have…”).
    if (subject && adjacent(subject, prior) && !['the', 'my', 'his', 'her', 'their', 'our'].includes(subject.word)) continue;
    if (subject && adjacent(subject, prior) && adjacent(tokens[i - 3], subject)) continue;
    if (subject && /[,]/u.test(text.slice(subject.to, prior.from)) &&
        !/\b(?:morning|afternoon|evening|night|dawn|dusk|then|now|yesterday|today|tomorrow|later|before|afterward|eventually|finally)\s*,\s*$/iu.test(text.slice(Math.max(0, prior.from - 60), prior.from))) continue;
    if (/\b(?:insist|insisted|demand|demanded|ask|asked|require|required|suggest|suggested|essential|important)\s+(?:that\s+)?(?:the\s+)?$/iu.test(text.slice(Math.max(0, prior.from - 50), prior.from))) continue;
    const tail = text.slice(aux.to, verb.to), upper = aux.text === aux.text.toUpperCase();
    const choices = [(upper ? 'HAS' : 'has') + tail, (upper ? 'HAD' : 'had') + tail];
    const labels = ['Present perfect', 'Past perfect'];
    if (!/\bnot\b/iu.test(tail) && (regular || ['left', 'found', 'felt', 'kept', 'met', 'heard', 'made', 'lost', 'stood', 'set', 'cut', 'hit', 'put', 'read'].includes(verb.word))) {
      choices.push(tail.trimStart());
      labels.push('Simple past');
    }
    hints.push({ from: aux.from, to: verb.to, original: text.slice(aux.from, verb.to), replacement: null, alternatives: choices,
      choiceLabels: labels, requiresChoice: true, reason: 'The subject “' + prior.text + '” is singular. Choose the tense that fits the narration.',
      category: 'grammar', rule: 'wraiter:perfect-agreement', pattern: 'perfect-agreement/bare-singular',
      evidence: { from: prior.from, to: verb.to } });
  }
  return hints;
}
