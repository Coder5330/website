// Shared profanity censor — replaces bad words with asterisks before display.
const _PROFANITY_LIST = ["anal","arse","arsehole","ass","asshole","bastard","bitch","bollock","bollocks","boner","boob","boobs","bullshit","buttplug","clit","cock","crap","cum","cunt","damn","dick","dildo","dipshit","douche","douchebag","fag","faggot","fuck","fucked","fucker","fucking","goddamn","hell","jackass","jerkoff","motherfucker","nigga","nigger","penis","piss","pissed","prick","pussy","shit","shithead","slut","sonofabitch","tit","tits","twat","vagina","wank","whore"];

// Common letter swaps used to dodge filters (sh1t, @ss, f4ck).
const _LEET = {
  a: 'a@4', b: 'b8', c: 'c(', e: 'e3', g: 'g9', i: 'i1!|',
  l: 'l1', o: 'o0', s: 's5$', t: 't7', u: 'uv'
};

// Only the listed inflections are allowed after a match, so "hello", "analysis",
// "assign" and "title" don't get flagged by hell/anal/ass/tit.
const _SUFFIX = '(?:s|es|ed|ing|er|ers|ies|y|ty)?';

// Letters may repeat (fuuuck) and, for words long enough that it won't cause
// false positives, be split by a single non-word char (f.u.c.k).
function _wordPattern(word) {
  const letters = word.split('').map(ch => `[${_LEET[ch] || ch}]+`);
  return letters.join(word.length > 3 ? '[\\W_]?' : '');
}

// \b can't be used at the edges: it doesn't fire next to leet chars like the @
// in "@sshole", so match on "not preceded/followed by a word or leet char".
const _EDGE = '[\\w@$!|]';

const _PROFANITY_RE = new RegExp(
  // Longest first so "fucker" wins over "fuck" when both could match.
  `(?<!${_EDGE})(` + [..._PROFANITY_LIST].sort((a, b) => b.length - a.length).map(_wordPattern).join('|') + ')' + _SUFFIX + `(?!${_EDGE})`,
  'gi'
);

function censorText(text) {
  // NFKC folds styled lookalikes (ｆｕｃｋ) to plain ASCII; zero-width chars are
  // stripped since they're otherwise invisible separators inside a word.
  const normalized = String(text ?? '').normalize('NFKC').replace(/[​-‍﻿]/g, '');
  return normalized.replace(_PROFANITY_RE, m => m[0] + '*'.repeat(m.length - 1));
}

function isCensorEnabled(user) {
  return user?.user_metadata?.censor_enabled !== false;
}
