(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KpiNameMatcher = api;
})(globalThis, function () {
  'use strict';

  const SURNAME_PARTICLES = new Set([
    'al', 'bin', 'da', 'das', 'de', 'del', 'della', 'der', 'di', 'do', 'dos',
    'du', 'el', 'ibn', 'la', 'le', 'saint', 'st', 'ten', 'ter', 'van', 'von',
  ]);
  const SUFFIXES = new Map([
    ['jr', 'jr'], ['junior', 'jr'], ['sr', 'sr'], ['senior', 'sr'],
    ['ii', 'ii'], ['iii', 'iii'], ['iv', 'iv'], ['2nd', 'ii'],
    ['3rd', 'iii'], ['4th', 'iv'],
  ]);
  const AUTO_MATCH_SCORE = 96;
  const ID_CONFLICT_SCORE = AUTO_MATCH_SCORE - 1;
  const PLAUSIBLE_ALTERNATE_SCORE = 92;
  const MAX_CANDIDATES = 5;

  function normalizedWords(value) {
    return value.normalize('NFKD').toLowerCase()
      .replace(/(?<=\p{Script=Latin})\p{M}+/gu, '')
      .normalize('NFC')
      .replace(/['‘’ʼʻ]/gu, '')
      .replace(/[‐‑‒–—]/gu, '-')
      .match(/[\p{L}\p{M}\p{N}]+(?:-[\p{L}\p{M}\p{N}]+)*/gu) || [];
  }

  function nameShape(given, family) {
    if (!given.length || !family.length) return null;
    return {
      key: [...given, ...family].join(' ').replace(/-/g, ' '),
      first: given[0].replace(/-/g, ''),
      last: family.join('').replace(/-/g, ''),
      middle: given.slice(1).join('-').split('-').filter(Boolean),
    };
  }

  function parseName(value) {
    const name = String(value ?? '');
    if (!/\p{L}/u.test(name)) return { suffix: '', single: '', shapes: [] };
    const parts = name.split(/[,，،]/u).map(normalizedWords).filter(part => part.length);
    const wordCount = parts.reduce((count, part) => count + part.length, 0);
    let suffix = '';
    if (wordCount >= 3) {
      const lastPart = parts[parts.length - 1];
      suffix = SUFFIXES.get(lastPart[lastPart.length - 1]) || '';
      if (suffix) {
        lastPart.pop();
        if (!lastPart.length) parts.pop();
      }
    }

    if (parts.length >= 2) {
      const family = parts[0];
      const familySuffix = family.length > 1 && SUFFIXES.get(family[family.length - 1]);
      if (!suffix && familySuffix) {
        suffix = familySuffix;
        family.pop();
      }
      return { suffix, single: '', shapes: [nameShape(parts.slice(1).flat(), family)] };
    }

    const words = parts[0] || [];
    if (words.length < 2) {
      const word = words[0] || '';
      return { suffix, single: /\p{L}/u.test(word) ? word : '', shapes: [] };
    }

    let familyStart = words.length - 1;
    while (familyStart > 1 && SURNAME_PARTICLES.has(words[familyStart - 1])) familyStart--;
    const forward = nameShape(words.slice(0, familyStart), words.slice(familyStart));

    let familyEnd = 1;
    while (familyEnd < words.length - 1 && SURNAME_PARTICLES.has(words[familyEnd - 1])) familyEnd++;
    const reversed = nameShape(words.slice(familyEnd), words.slice(0, familyEnd));
    return { suffix, single: '', shapes: forward.key === reversed.key ? [forward] : [forward, reversed] };
  }

  function isInitial(word) {
    return /^[a-z]$/.test(word);
  }

  function isMatchingInitial(a, b) {
    return a !== b && ((isInitial(a) && b.startsWith(a)) || (isInitial(b) && a.startsWith(b)));
  }

  function compareMiddle(a, b) {
    if (a.join(' ') === b.join(' ')) return 'same';
    if (!a.length || !b.length) return 'omitted';
    if (a.length === b.length && a.every((word, index) => word === b[index] || isMatchingInitial(word, b[index]))) {
      return 'initial';
    }
    return 'different';
  }

  function differsByOneEdit(a, b) {
    if (Math.abs(a.length - b.length) > 1 || a === b) return false;
    const shorter = a.length <= b.length ? a : b;
    const longer = a.length <= b.length ? b : a;
    let offset = 0;
    while (offset < shorter.length && shorter[offset] === longer[offset]) offset++;
    if (shorter.length !== longer.length) return shorter.slice(offset) === longer.slice(offset + 1);
    if (shorter.slice(offset + 1) === longer.slice(offset + 1)) return true;
    return shorter[offset] === longer[offset + 1] && shorter[offset + 1] === longer[offset]
      && shorter.slice(offset + 2) === longer.slice(offset + 2);
  }

  function spellingVariation(a, b, exactOtherName) {
    if (Math.min(a.length, b.length) < (exactOtherName ? 3 : 4)) return false;
    return differsByOneEdit(a, b);
  }

  function compareShape(a, b, suffixOmitted, allowReview) {
    if (a.key === b.key) {
      if (isInitial(a.first) || isInitial(a.last) || isInitial(b.first) || isInitial(b.last)) {
        return { score: 92, reason: 'Matching initial' };
      }
      return suffixOmitted ? { score: 98, reason: 'Suffix omitted' } : { score: 100, reason: 'Same name' };
    }

    const sameFirst = a.first === b.first;
    const sameLast = a.last === b.last;
    if (sameFirst && sameLast) {
      const middle = compareMiddle(a.middle, b.middle);
      if (middle === 'different') return null;
      if (middle === 'initial' || isInitial(a.first) || isInitial(a.last)) {
        return { score: 92, reason: 'Matching initial' };
      }
      return {
        score: suffixOmitted ? 94 : 96,
        reason: middle === 'omitted' ? 'Middle name omitted' : 'Name punctuation differs',
      };
    }

    if (!allowReview) return null;
    const firstInitial = isMatchingInitial(a.first, b.first);
    const lastInitial = isMatchingInitial(a.last, b.last);
    const firstTypo = !sameFirst && spellingVariation(a.first, b.first, sameLast);
    const lastTypo = !sameLast && spellingVariation(a.last, b.last, sameFirst);
    let hint = null;
    if ((firstTypo && sameLast) || (sameFirst && lastTypo)) hint = { score: 88, reason: 'Possible spelling variation' };
    else if ((firstInitial && sameLast) || (sameFirst && lastInitial)) hint = { score: 86, reason: 'Matching initial' };
    else if (firstTypo && lastTypo) hint = { score: 76, reason: 'Possible spelling variations' };
    else if (firstInitial && lastInitial) hint = { score: 72, reason: 'Matching initials' };
    return hint && compareMiddle(a.middle, b.middle) !== 'different' ? hint : null;
  }

  function compareName(a, b, allowReview) {
    if (a.suffix && b.suffix && a.suffix !== b.suffix) return null;
    if (a.single && a.single === b.single) return { score: 85, reason: 'Single name' };
    if (a.single || b.single) {
      const word = a.single || b.single;
      const fullName = a.single ? b : a;
      if (allowReview && word.length > 1 && fullName.shapes.some(shape => shape.first === word || shape.last === word)) {
        return { score: 65, reason: 'Partial name' };
      }
      return null;
    }

    let best = null;
    for (const left of a.shapes) {
      for (const right of b.shapes) {
        const result = compareShape(left, right, a.suffix !== b.suffix, allowReview);
        if (result && (!best || result.score > best.score)) best = result;
      }
    }
    return best;
  }

  function lookupKeys(parsed) {
    if (parsed.single) return [`single:${parsed.single}`];
    return parsed.shapes.flatMap(shape => [`full:${shape.key}`, `parts:${shape.first}|${shape.last}`]);
  }

  function indexEntry(lookup, key, entry) {
    if (!lookup.has(key)) lookup.set(key, []);
    lookup.get(key).push(entry);
  }

  function employeeId(value) {
    return String(value ?? '').trim().toLowerCase();
  }

  function candidateFor(entry, score, reason) {
    return { person: entry.person, index: entry.index, score, reason };
  }

  function resultFor(candidates, forceReview = false) {
    const [first, second] = candidates;
    const match = !forceReview && first && first.score >= AUTO_MATCH_SCORE && (!second || second.score < PLAUSIBLE_ALTERNATE_SCORE)
      ? first : null;
    return { status: match ? 'matched' : first ? 'review' : 'unmatched', match, candidates };
  }

  function bestNameHint(name, entry, allowReview) {
    let best = null;
    for (const variant of entry.names) {
      const hint = compareName(name, variant, allowReview);
      if (hint && (!best || hint.score > best.score)) best = hint;
    }
    return best;
  }

  function hasFullName(name) {
    return name.shapes.some(shape => !isInitial(shape.first) && !isInitial(shape.last));
  }

  function sortCandidates(a, b) {
    return b.score - a.score || a.index - b.index;
  }

  function rank(entries, name, id, allowReview, limit) {
    const candidates = [];
    for (const entry of entries) {
      const hint = bestNameHint(name, entry, allowReview);
      if (!hint) continue;
      const idDiffers = id && entry.id && id !== entry.id;
      candidates.push(idDiffers
        ? candidateFor(entry, Math.min(hint.score, ID_CONFLICT_SCORE), 'Employee ID differs')
        : candidateFor(entry, hint.score, hint.reason));
    }
    candidates.sort(sortCandidates);
    return candidates.slice(0, limit);
  }

  function createMatcher(people, { suggestSpelling = true, candidateLimit = MAX_CANDIDATES } = {}) {
    const byName = new Map();
    const byId = new Map();
    const roster = people.map((person, index) => {
      const id = employeeId(person.id);
      const aliases = Array.isArray(person.aliases) ? person.aliases.filter(alias => typeof alias === 'string') : [];
      const names = [...new Set([person.name, ...aliases])].map(parseName);
      const entry = { person, index, id, names };
      if (id) indexEntry(byId, id, entry);
      for (const key of new Set(names.flatMap(lookupKeys))) indexEntry(byName, key, entry);
      return entry;
    });

    function match(input) {
      const query = typeof input === 'object' && input !== null ? input : { name: input };
      const id = employeeId(query.id);
      const name = parseName(query.name);
      const keys = lookupKeys(name);
      const direct = new Set(keys.flatMap(key => byName.get(key) || []));
      const idMatches = byId.get(id);
      if (idMatches?.length > 1) {
        const duplicates = idMatches.map(entry => {
          const hint = bestNameHint(name, entry, true);
          return candidateFor(entry, hint?.score ?? 65, 'Employee ID appears more than once');
        });
        duplicates.sort(sortCandidates);
        return resultFor(duplicates.slice(0, candidateLimit), true);
      }
      if (idMatches) {
        const [entry] = idMatches;
        const nameConflicts = hasFullName(name) && entry.names.some(hasFullName) && !bestNameHint(name, entry, false);
        if (!nameConflicts) return resultFor([candidateFor(entry, 100, 'Employee ID')]);

        direct.delete(entry);
        const namedAlternatives = rank(direct, name, id, false, candidateLimit);
        const idCandidate = candidateFor(entry, ID_CONFLICT_SCORE, 'Employee ID matches, name differs');
        return resultFor([idCandidate, ...namedAlternatives].slice(0, candidateLimit), true);
      }

      if (!keys.length) return resultFor([]);
      const candidates = rank(direct, name, id, false, candidateLimit);
      if (!suggestSpelling || candidates[0]?.score >= AUTO_MATCH_SCORE) return resultFor(candidates);
      return resultFor(rank(roster, name, id, true, candidateLimit));
    }

    return { match };
  }

  return { createMatcher };
});
